import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'

export type ArtifactPlatform = 'android' | 'linux-bin' | 'linux-appimage' | 'windows' | 'other'

export interface DetectedArtifact {
  fileName: string
  platform: ArtifactPlatform
  label: string
  sizeBytes: number
  mtimeIso: string
  compatibleWithUpdater: boolean
  note: string
}

export interface VersionInfo {
  version: string
  synced: boolean
  sources: {
    packageJson: string
    tauriConf: string
    cargoToml: string
  }
}

export interface GitChangeItem {
  code: string
  path: string
}

export interface PublishStatus {
  version: VersionInfo
  branch: string
  lastTag: string
  recentCommits: string[]
  changes: GitChangeItem[]
  artifacts: DetectedArtifact[]
  ghInstalled: boolean
  ghAuthenticated: boolean
  ghAccount: string
  repoSlug: string
}

export interface PublishInput {
  commitMessage?: string
  push?: boolean
  createTag?: boolean
  tagName?: string
  createGithubRelease?: boolean
  releaseTitle?: string
  releaseNotes?: string
  attachFiles?: string[]
}

export interface PublishResult {
  committed: boolean
  pushed: boolean
  tagged: string | null
  releaseUrl: string | null
  output: string[]
}

export interface BuildRunnerState {
  running: boolean
  currentStep: 'idle' | 'android' | 'linux' | 'windows' | 'done' | 'error' | 'canceled'
  exitCode: number | null
  startedAt: string | null
  finishedAt: string | null
  logs: string[]
}

function runCmd(cmd: string, args: string[], cwd: string): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, stdout: stdout.trimEnd(), stderr: '' }
  } catch (err) {
    const e = err as Error & { stdout?: Buffer | string; stderr?: Buffer | string }
    const out = typeof e.stdout === 'string' ? e.stdout : e.stdout?.toString('utf8') || ''
    const errOut = typeof e.stderr === 'string' ? e.stderr : e.stderr?.toString('utf8') || e.message
    return { ok: false, stdout: out.trimEnd(), stderr: errOut.trim() }
  }
}

export function getAppVersion(projectDir: string): VersionInfo {
  let packageJson = ''
  let tauriConf = ''
  let cargoToml = ''

  const pkgPath = path.join(projectDir, 'package.json')
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string }
      packageJson = String(parsed.version || '')
    } catch {
      // ignore
    }
  }

  const tauriPath = path.join(projectDir, 'rust', 'tauri.conf.json')
  if (fs.existsSync(tauriPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(tauriPath, 'utf8')) as { version?: string }
      tauriConf = String(parsed.version || '')
    } catch {
      // ignore
    }
  }

  const cargoPath = path.join(projectDir, 'rust', 'Cargo.toml')
  if (fs.existsSync(cargoPath)) {
    const raw = fs.readFileSync(cargoPath, 'utf8')
    const m = raw.match(/\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)
    cargoToml = m ? m[1] : ''
  }

  const nonEmpty = [tauriConf, packageJson, cargoToml].filter(Boolean)
  const version = nonEmpty[0] || '1.0.0'
  const synced = nonEmpty.length > 0 && nonEmpty.every((v) => v === version)

  return {
    version,
    synced,
    sources: { packageJson, tauriConf, cargoToml },
  }
}

export function bumpAppVersion(projectDir: string, nextVersion: string): VersionInfo {
  const clean = nextVersion.trim().replace(/^v/i, '')
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(clean)) {
    throw new Error('Versión inválida. Usa formato semántico (ejemplo: 1.2.1)')
  }

  const pkgPath = path.join(projectDir, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>
    raw.version = clean
    fs.writeFileSync(pkgPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  }

  const tauriPath = path.join(projectDir, 'rust', 'tauri.conf.json')
  if (fs.existsSync(tauriPath)) {
    const raw = JSON.parse(fs.readFileSync(tauriPath, 'utf8')) as Record<string, unknown>
    raw.version = clean
    fs.writeFileSync(tauriPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  }

  const cargoPath = path.join(projectDir, 'rust', 'Cargo.toml')
  if (fs.existsSync(cargoPath)) {
    const raw = fs.readFileSync(cargoPath, 'utf8')
    const updated = raw.replace(
      /(\[package\][\s\S]*?^version\s*=\s*)"[^"]+"/m,
      `$1"${clean}"`,
    )
    fs.writeFileSync(cargoPath, updated, 'utf8')
  }

  return getAppVersion(projectDir)
}

export function detectBuildArtifacts(projectDir: string): DetectedArtifact[] {
  if (!fs.existsSync(projectDir)) return []
  const entries = fs.readdirSync(projectDir).sort()
  const out: DetectedArtifact[] = []

  const priorityOrder = [
    'GreatBook-Library-Android.apk',
    'GreatBook-Library-Linux.AppImage',
    'GreatBook-Library-Linux',
    'GreatBook-Library-Windows-Portable.exe',
  ]

  const candidates = entries.filter((name) => {
    if (name.startsWith('.')) return false
    if (name === 'GreatBook-Library-Linux') return true
    return /\.(apk|appimage|exe)$/i.test(name)
  })

  candidates.sort((a, b) => {
    const ia = priorityOrder.indexOf(a)
    const ib = priorityOrder.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b)
  })

  for (const name of candidates) {
    const full = path.join(projectDir, name)
    let stat: fs.Stats
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    if (!stat.isFile()) continue

    let platform: ArtifactPlatform = 'other'
    let label = 'Artefacto'
    let compatibleWithUpdater = true
    let note = 'Listo para adjuntar al Release'

    if (name.endsWith('.apk')) {
      platform = 'android'
      label = 'Android (.apk)'
      note = 'Detectado automáticamente por descargas y actualizador APK'
    } else if (name.includes('AppImage')) {
      platform = 'linux-appimage'
      label = 'Linux (.AppImage)'
      note = 'Detectado automáticamente por descargas.html'
    } else if (name === 'GreatBook-Library-Linux') {
      platform = 'linux-bin'
      label = 'Linux (Binario)'
      compatibleWithUpdater = false
      note = 'Binario directo para adjuntar como extra en el Release'
    } else if (name.endsWith('.exe')) {
      platform = 'windows'
      label = 'Windows (.exe)'
      if (name.includes('Portable')) {
        note = 'Detectado automáticamente por descargas.html (Portable)'
      } else {
        compatibleWithUpdater = false
        note = 'Aviso: descargas.html requiere la palabra "Portable" en el .exe'
      }
    }

    out.push({
      fileName: name,
      platform,
      label,
      sizeBytes: stat.size,
      mtimeIso: stat.mtime.toISOString(),
      compatibleWithUpdater,
      note,
    })
  }

  return out
}

function parseRepoSlug(remoteUrl: string): string {
  const m = remoteUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i)
  return m ? m[1] : ''
}

export function getPublishStatus(projectDir: string): PublishStatus {
  const version = getAppVersion(projectDir)
  const branchRes = runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], projectDir)
  const tagRes = runCmd('git', ['describe', '--tags', '--abbrev=0'], projectDir)
  const logRes = runCmd('git', ['log', '-n', '5', '--oneline'], projectDir)
  const statusRes = runCmd('git', ['status', '--porcelain'], projectDir)
  const remoteRes = runCmd('git', ['remote', 'get-url', 'origin'], projectDir)

  const changes: GitChangeItem[] = statusRes.ok && statusRes.stdout
    ? statusRes.stdout.split('\n').filter(Boolean).map((line) => ({
        code: line.slice(0, 2).trim() || 'M',
        path: line.slice(3).trim(),
      }))
    : []

  const ghWhich = runCmd('which', ['gh'], projectDir)
  const ghInstalled = ghWhich.ok
  let ghAuthenticated = false
  let ghAccount = ''
  if (ghInstalled) {
    const authRes = runCmd('gh', ['auth', 'status'], projectDir)
    ghAuthenticated = authRes.ok
    const combined = `${authRes.stdout}\n${authRes.stderr}`
    const accMatch = combined.match(/account\s+([^\s(]+)/i)
    ghAccount = accMatch ? accMatch[1] : ''
  }

  return {
    version,
    branch: branchRes.ok ? branchRes.stdout : 'desconocida',
    lastTag: tagRes.ok ? tagRes.stdout : '',
    recentCommits: logRes.ok && logRes.stdout ? logRes.stdout.split('\n') : [],
    changes,
    artifacts: detectBuildArtifacts(projectDir),
    ghInstalled,
    ghAuthenticated,
    ghAccount,
    repoSlug: remoteRes.ok ? parseRepoSlug(remoteRes.stdout) : '',
  }
}

function validateSafeTag(rawTag: string): string {
  const clean = rawTag.trim()
  if (!/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(clean)) {
    throw new Error('El tag debe seguir formato semántico, por ejemplo v1.2.1')
  }
  return clean.startsWith('v') ? clean : `v${clean}`
}

export function runGitPublish(projectDir: string, input: PublishInput): PublishResult {
  const output: string[] = []
  let committed = false
  let pushed = false
  let tagged: string | null = null
  let releaseUrl: string | null = null

  const statusCheck = runCmd('git', ['status', '--porcelain'], projectDir)
  const hasChanges = Boolean(statusCheck.ok && statusCheck.stdout.trim())

  if (hasChanges) {
    const msg = String(input.commitMessage || '').trim()
    if (!msg) {
      throw new Error('Escribe un mensaje de commit para los cambios pendientes.')
    }
    const addRes = runCmd('git', ['add', '-A'], projectDir)
    if (!addRes.ok) throw new Error(addRes.stderr || 'Error en git add')
    const commitRes = runCmd('git', ['commit', '-m', msg], projectDir)
    if (!commitRes.ok) throw new Error(commitRes.stderr || commitRes.stdout || 'Error al hacer commit')
    committed = true
    output.push(`Commit creado: ${msg}`)
  }

  if (input.push || input.createTag || input.createGithubRelease) {
    const pushRes = runCmd('git', ['push', 'origin', 'HEAD'], projectDir)
    if (!pushRes.ok) throw new Error(pushRes.stderr || pushRes.stdout || 'Error al subir cambios a origin')
    pushed = true
    output.push('Rama subida a origin.')
  }

  let finalTag = ''
  if (input.createTag || input.createGithubRelease) {
    finalTag = validateSafeTag(input.tagName || getAppVersion(projectDir).version)
    const existsLocal = runCmd('git', ['rev-parse', '-q', '--verify', `refs/tags/${finalTag}`], projectDir)
    if (!existsLocal.ok) {
      const tagRes = runCmd('git', ['tag', '-a', finalTag, '-m', finalTag], projectDir)
      if (!tagRes.ok) throw new Error(tagRes.stderr || `No se pudo crear el tag ${finalTag}`)
      output.push(`Tag creado: ${finalTag}`)
    } else {
      output.push(`Tag ya existente localmente: ${finalTag}`)
    }
    const pushTag = runCmd('git', ['push', 'origin', finalTag], projectDir)
    if (!pushTag.ok) throw new Error(pushTag.stderr || `No se pudo subir el tag ${finalTag}`)
    tagged = finalTag
    output.push(`Tag sincronizado en origin: ${finalTag}`)
  }

  if (input.createGithubRelease) {
    const authRes = runCmd('gh', ['auth', 'status'], projectDir)
    if (!authRes.ok) {
      throw new Error('GitHub CLI (gh) no tiene sesión iniciada. Ejecuta "gh auth login" en terminal.')
    }

    const validFiles: string[] = []
    for (const rel of input.attachFiles || []) {
      const base = path.basename(String(rel))
      const full = path.resolve(projectDir, base)
      if (!full.startsWith(projectDir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        throw new Error(`Artefacto no encontrado en la raíz: ${base}`)
      }
      validFiles.push(full)
    }

    const title = String(input.releaseTitle || `GreatBook Library ${finalTag}`).trim()
    const notes = String(input.releaseNotes || `Lanzamiento ${finalTag}`).trim()

    const releaseExists = runCmd('gh', ['release', 'view', finalTag], projectDir)
    if (releaseExists.ok) {
      if (validFiles.length === 0) {
        throw new Error(`El Release ${finalTag} ya existe en GitHub. Usa una versión/tag nuevo.`)
      }
      const upRes = runCmd('gh', ['release', 'upload', finalTag, ...validFiles, '--clobber'], projectDir)
      if (!upRes.ok) throw new Error(upRes.stderr || 'Error subiendo artefactos al Release existente')
      const viewAgain = runCmd('gh', ['release', 'view', finalTag, '--json', 'url', '-q', '.url'], projectDir)
      releaseUrl = viewAgain.ok ? viewAgain.stdout : null
      output.push(`Artefactos actualizados en el Release ${finalTag}.`)
    } else {
      const args = ['release', 'create', finalTag, ...validFiles, '--title', title, '--notes', notes]
      const relRes = runCmd('gh', args, projectDir)
      if (!relRes.ok) throw new Error(relRes.stderr || relRes.stdout || 'Error al crear el Release en GitHub')
      releaseUrl = relRes.stdout.split('\n').find((l) => l.startsWith('https://')) || relRes.stdout || null
      output.push(`Release publicado en GitHub: ${finalTag} (${validFiles.length} archivo(s) adjunto(s)).`)
    }
  }

  if (!committed && !pushed && !tagged && !releaseUrl) {
    output.push('No había cambios pendientes ni acciones seleccionadas.')
  }

  return { committed, pushed, tagged, releaseUrl, output }
}

export class GlobalBuildRunner {
  private proc: ChildProcess | null = null
  private state: BuildRunnerState = {
    running: false,
    currentStep: 'idle',
    exitCode: null,
    startedAt: null,
    finishedAt: null,
    logs: [],
  }

  getState(): BuildRunnerState {
    return { ...this.state, logs: [...this.state.logs] }
  }

  start(projectDir: string, options: { skipAndroid?: boolean; skipLinux?: boolean; skipWindows?: boolean } = {}): BuildRunnerState {
    if (this.state.running) {
      throw new Error('Ya hay una compilación en ejecución.')
    }

    const script = path.join(projectDir, 'tools', 'build-all.sh')
    if (!fs.existsSync(script)) {
      throw new Error('No se encontró tools/build-all.sh')
    }

    const args = [script]
    if (options.skipAndroid) args.push('--skip-android')
    if (options.skipLinux) args.push('--skip-linux')
    if (options.skipWindows) args.push('--skip-windows')

    this.state = {
      running: true,
      currentStep: options.skipAndroid ? (options.skipLinux ? 'windows' : 'linux') : 'android',
      exitCode: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      logs: [`Iniciando compilación global en ${projectDir}...`],
    }

    const child = spawn('bash', args, {
      cwd: projectDir,
      env: { ...process.env, GREATBOOK_BUILD_IN_KONSOLE: '1' },
    })
    this.proc = child

    const appendLines = (chunk: Buffer) => {
      const lines = chunk.toString('utf8').split(/\r?\n/).filter((l) => l.length > 0)
      for (const line of lines) {
        if (line.includes('Iniciando etapa: 1/3')) this.state.currentStep = 'android'
        else if (line.includes('Iniciando etapa: 2/3')) this.state.currentStep = 'linux'
        else if (line.includes('Iniciando etapa: 3/3')) this.state.currentStep = 'windows'
        this.state.logs.push(line)
      }
      if (this.state.logs.length > 350) {
        this.state.logs = this.state.logs.slice(-350)
      }
    }

    child.stdout.on('data', appendLines)
    child.stderr.on('data', appendLines)

    child.on('close', (code) => {
      this.proc = null
      this.state.running = false
      this.state.exitCode = code ?? 1
      this.state.finishedAt = new Date().toISOString()
      if (this.state.currentStep !== 'canceled') {
        this.state.currentStep = code === 0 ? 'done' : 'error'
      }
    })

    return this.getState()
  }

  cancel(): BuildRunnerState {
    if (this.proc && this.state.running) {
      this.state.currentStep = 'canceled'
      this.proc.kill('SIGTERM')
      this.state.logs.push('Compilación cancelada por el usuario.')
    }
    return this.getState()
  }
}

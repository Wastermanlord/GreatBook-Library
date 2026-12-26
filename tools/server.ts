import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { scanLibrary } from './library.ts'
import {
  saveBook,
  saveChapter,
  reorderBookChapters,
  deleteChapter,
  deleteBook,
  deleteOrphanAsset,
  repairBookLinks,
  syncManifests,
  textToChapterHtml,
} from './writer.ts'
import {
  GlobalBuildRunner,
  bumpAppVersion,
  getPublishStatus,
  runGitPublish,
} from './release.ts'

const MAX_BODY_BYTES = 20 * 1024 * 1024

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendFile(res: http.ServerResponse, filePath: string): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('No encontrado')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  })
  fs.createReadStream(filePath).pipe(res)
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0

    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('El archivo excede el limite de 20 MB'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (total === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {})
      } catch {
        reject(Object.assign(new Error('JSON inválido en la solicitud'), { statusCode: 400 }))
      }
    })

    req.on('error', (err) => reject(err))
  })
}

function safeResolveWithin(baseDir: string, relPath: string): string | null {
  const cleanRel = decodeURIComponent(relPath).replace(/^\/+/, '')
  const resolved = path.resolve(baseDir, cleanRel)
  const baseWithSep = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`
  if (resolved !== baseDir && !resolved.startsWith(baseWithSep)) return null
  return resolved
}

export function createStudioServer(projectDir: string): http.Server {
  const toolsDir = path.dirname(fileURLToPath(import.meta.url))
  const uiDir = path.join(toolsDir, 'ui')
  const appDir = path.join(projectDir, 'app')
  const posterDir = path.join(appDir, 'poster')
  const buildRunner = new GlobalBuildRunner()
  const backendSignature = ['server.ts', 'library.ts', 'writer.ts', 'release.ts']
    .map((f) => {
      try {
        return String(Math.floor(fs.statSync(path.join(toolsDir, f)).mtimeMs))
      } catch {
        return '0'
      }
    })
    .join(':')

  return http.createServer(async (req, res) => {
    const method = req.method || 'GET'
    const urlPath = (req.url || '/').split('?')[0]

    try {
      if (method === 'GET' && urlPath === '/api/health') {
        sendJson(res, 200, { ok: true, pid: process.pid, signature: backendSignature })
        return
      }

      if (method === 'GET' && urlPath === '/api/library') {
        sendJson(res, 200, scanLibrary(projectDir))
        return
      }

      if (method === 'GET' && urlPath === '/api/release/status') {
        sendJson(res, 200, getPublishStatus(projectDir))
        return
      }

      if (method === 'POST' && urlPath === '/api/release/version') {
        const body = await readJsonBody(req)
        const version = bumpAppVersion(projectDir, String(body.version || ''))
        sendJson(res, 200, { version, status: getPublishStatus(projectDir) })
        return
      }

      if (method === 'POST' && urlPath === '/api/release/publish') {
        const body = await readJsonBody(req)
        const result = runGitPublish(projectDir, body as unknown as Parameters<typeof runGitPublish>[1])
        sendJson(res, 200, { ...result, status: getPublishStatus(projectDir) })
        return
      }

      if (method === 'GET' && urlPath === '/api/release/build-status') {
        sendJson(res, 200, buildRunner.getState())
        return
      }

      if (method === 'POST' && urlPath === '/api/release/build') {
        const body = await readJsonBody(req)
        const build = buildRunner.start(projectDir, {
          skipAndroid: Boolean(body.skipAndroid),
          skipLinux: Boolean(body.skipLinux),
          skipWindows: Boolean(body.skipWindows),
        })
        sendJson(res, 200, build)
        return
      }

      if (method === 'POST' && urlPath === '/api/release/build/cancel') {
        sendJson(res, 200, buildRunner.cancel())
        return
      }

      if (method === 'POST' && urlPath === '/api/books') {
        const body = await readJsonBody(req)
        const result = saveBook(projectDir, body as unknown as Parameters<typeof saveBook>[1])
        sendJson(res, 200, { ...result, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'POST' && urlPath === '/api/books/relink') {
        const body = await readJsonBody(req)
        const version = repairBookLinks(projectDir, String(body.bookFile || ''))
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'DELETE' && urlPath === '/api/books') {
        const body = await readJsonBody(req)
        const version = deleteBook(projectDir, String(body.bookFile || ''), Boolean(body.deleteCover))
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'POST' && urlPath === '/api/chapters') {
        const body = await readJsonBody(req)
        const result = saveChapter(projectDir, body as unknown as Parameters<typeof saveChapter>[1])
        sendJson(res, 200, { ...result, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'POST' && urlPath === '/api/chapters/preview') {
        const body = await readJsonBody(req)
        const html = textToChapterHtml(String(body.title || ''), String(body.text || ''))
        sendJson(res, 200, { html })
        return
      }

      if (method === 'POST' && urlPath === '/api/chapters/reorder') {
        const body = await readJsonBody(req)
        const items = Array.isArray(body.items) ? body.items : []
        const version = reorderBookChapters(
          projectDir,
          String(body.bookFile || ''),
          items as Parameters<typeof reorderBookChapters>[2],
        )
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'DELETE' && urlPath === '/api/chapters') {
        const body = await readJsonBody(req)
        const idx = typeof body.comingSoonIndex === 'number' ? body.comingSoonIndex : undefined
        const version = deleteChapter(projectDir, String(body.bookFile || ''), String(body.chapterId || ''), idx)
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'DELETE' && urlPath === '/api/orphan') {
        const body = await readJsonBody(req)
        const version = deleteOrphanAsset(projectDir, String(body.relPath || ''))
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'POST' && urlPath === '/api/sync') {
        const version = syncManifests(projectDir)
        sendJson(res, 200, { version, library: scanLibrary(projectDir) })
        return
      }

      if (method === 'GET' && urlPath === '/') {
        sendFile(res, path.join(uiDir, 'index.html'))
        return
      }

      if (method === 'GET' && ['/studio.css', '/icons.js', '/app.js'].includes(urlPath)) {
        const target = safeResolveWithin(uiDir, urlPath)
        if (target) sendFile(res, target)
        else {
          res.writeHead(403)
          res.end('Prohibido')
        }
        return
      }

      if (method === 'GET' && urlPath === '/logo.png') {
        sendFile(res, path.join(appDir, 'logo.png'))
        return
      }

      if (method === 'GET' && urlPath.startsWith('/poster/')) {
        const target = safeResolveWithin(posterDir, urlPath.slice('/poster/'.length))
        if (target) sendFile(res, target)
        else {
          res.writeHead(403)
          res.end('Prohibido')
        }
        return
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Ruta no encontrada')
    } catch (err) {
      const error = err as Error & { statusCode?: number }
      const status = error.statusCode || 400
      sendJson(res, status, { error: error.message || 'Error inesperado' })
    }
  })
}

function openBrowser(url: string): void {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  execFile(cmd, args, () => {
    // Ignore errors when running in headless environments
  })
}

const isEntrypoint = path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  const projectDir = process.env.GREATBOOK_DIR
    ? path.resolve(process.env.GREATBOOK_DIR)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const port = Number(process.env.PORT || 4321)
  const server = createStudioServer(projectDir)

  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}`
    console.log(`GreatBook Estudio de Autor activo en ${url}`)
    console.log(`Directorio del proyecto: ${projectDir}`)
    console.log('Pulsa Ctrl+C para detener el servidor.')
    if (!process.argv.includes('--no-open')) {
      openBrowser(url)
    }
  })
}

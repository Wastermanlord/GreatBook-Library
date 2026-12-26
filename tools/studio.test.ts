import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import { execFileSync } from 'node:child_process'
import { scanLibrary } from './library.ts'
import {
  saveBook,
  saveChapter,
  reorderBookChapters,
  deleteChapter,
  deleteBook,
  deleteOrphanAsset,
  textToChapterHtml,
} from './writer.ts'
import { createStudioServer } from './server.ts'
import {
  bumpAppVersion,
  detectBuildArtifacts,
  getAppVersion,
  getPublishStatus,
  runGitPublish,
} from './release.ts'

const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function makeSandbox(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'greatbook-studio-'))
  fs.cpSync(path.join(REPO_DIR, 'app'), path.join(tmpDir, 'app'), { recursive: true })
  const cvSrc = path.join(REPO_DIR, 'content-version.json')
  if (fs.existsSync(cvSrc)) {
    fs.copyFileSync(cvSrc, path.join(tmpDir, 'content-version.json'))
  }
  return tmpDir
}

test('full book and chapter lifecycle with auto-relink and safe deletion', () => {
  const sandbox = makeSandbox()
  try {
    const initial = scanLibrary(sandbox)
    assert.ok(initial.books.length >= 4, 'Should scan existing GreatBook catalog')

    // 1. Create a new book with cover upload
    const created = saveBook(sandbox, {
      category: 'originales',
      title: 'Prueba Editorial',
      status: 'Finalizado',
      genre: 'Misterio',
      year: '2026',
      author: 'Javier',
      publisher: 'GreatBook',
      synopsis: 'Primera línea de sinopsis.\nSegunda línea de sinopsis.',
      coverDataUrl: TINY_PNG_DATA_URL,
      coverFileName: 'portada_test.png',
    })
    assert.match(created.fileName, /^original_\d+\.html$/)

    let snap = scanLibrary(sandbox)
    const createdBook = snap.books.find((b) => b.fileName === created.fileName)
    assert.ok(createdBook, 'Created book should appear in scanLibrary')
    assert.equal(createdBook.status, 'Finalizado')
    assert.equal(createdBook.synopsis, 'Primera línea de sinopsis.\nSegunda línea de sinopsis.')
    assert.ok(createdBook.coverSrc.startsWith('poster/'))
    assert.ok(fs.existsSync(path.join(sandbox, 'app', createdBook.coverSrc)))

    const catHtml = fs.readFileSync(path.join(sandbox, 'app', 'catalogo.html'), 'utf8')
    assert.ok(catHtml.includes('badge-finished'))
    assert.ok(catHtml.includes(created.fileName))

    // 2. Edit the same book without duplicating its catalog card
    saveBook(sandbox, {
      fileName: created.fileName,
      category: 'originales',
      title: 'Prueba Editorial Editada',
      status: 'Pausado',
      genre: 'Suspense',
      year: '2026',
      author: 'Javier',
      publisher: 'GreatBook',
      synopsis: 'Sinopsis actualizada.',
      coverSrc: createdBook.coverSrc,
    })
    const catAfterEdit = fs.readFileSync(path.join(sandbox, 'app', 'catalogo.html'), 'utf8')
    const cardMatches = catAfterEdit.match(new RegExp(`href="${created.fileName}"`, 'g')) || []
    assert.equal(cardMatches.length, 1, 'Editing a book must update its card without duplicating it')

    // 3. Add Proximamente slot + 3 real chapters and verify automatic prev/next linking
    saveChapter(sandbox, {
      bookFile: created.fileName,
      title: 'Próximamente',
      text: '',
      comingSoon: true,
    })
    const c1 = saveChapter(sandbox, {
      bookFile: created.fileName,
      title: 'Capítulo 1',
      text: 'Texto uno con **negrita** y *cursiva*.\n\n***\n\nSegundo párrafo.',
    })
    const c2 = saveChapter(sandbox, {
      bookFile: created.fileName,
      title: 'Capítulo 2',
      text: 'Contenido del dos.',
    })
    const c3 = saveChapter(sandbox, {
      bookFile: created.fileName,
      title: 'Capítulo 3',
      text: 'Contenido del tres.',
    })

    const htmlCheck = textToChapterHtml('Capítulo 1', 'Hola **mundo**.\n\n***\n\nAdiós.')
    assert.ok(htmlCheck.includes('<strong>mundo</strong>'))
    assert.ok(htmlCheck.includes('<hr class="scene-break">'))

    const readJson = (id: string) =>
      JSON.parse(fs.readFileSync(path.join(sandbox, 'app', 'content', `${id}.json`), 'utf8'))

    assert.equal(readJson(c1.chapterId).prev, null)
    assert.equal(readJson(c1.chapterId).next, `${c2.chapterId}.html`)
    assert.equal(readJson(c2.chapterId).prev, `${c1.chapterId}.html`)
    assert.equal(readJson(c2.chapterId).next, `${c3.chapterId}.html`)
    assert.equal(readJson(c3.chapterId).prev, `${c2.chapterId}.html`)
    assert.equal(readJson(c3.chapterId).next, null)

    // 4. Reorder c2 before c1 and verify prev/next relink automatically
    snap = scanLibrary(sandbox)
    const beforeReorder = snap.books.find((b) => b.fileName === created.fileName)!
    assert.equal(beforeReorder.brokenLinksCount, 0)
    const reordered = [
      beforeReorder.chapters.find((c) => c.id === c2.chapterId)!,
      beforeReorder.chapters.find((c) => c.id === c1.chapterId)!,
      beforeReorder.chapters.find((c) => c.id === c3.chapterId)!,
      ...beforeReorder.chapters.filter((c) => c.comingSoon),
    ]
    reorderBookChapters(
      sandbox,
      created.fileName,
      reordered.map((c) => ({ id: c.id, title: c.title, comingSoon: c.comingSoon })),
    )

    assert.equal(readJson(c2.chapterId).prev, null)
    assert.equal(readJson(c2.chapterId).next, `${c1.chapterId}.html`)
    assert.equal(readJson(c1.chapterId).prev, `${c2.chapterId}.html`)
    assert.equal(readJson(c1.chapterId).next, `${c3.chapterId}.html`)

    // 5. Delete middle chapter (c1) and verify c2 <-> c3 bridge cleanly
    deleteChapter(sandbox, created.fileName, c1.chapterId)
    assert.equal(fs.existsSync(path.join(sandbox, 'app', 'content', `${c1.chapterId}.json`)), false)
    assert.equal(readJson(c2.chapterId).next, `${c3.chapterId}.html`)
    assert.equal(readJson(c3.chapterId).prev, `${c2.chapterId}.html`)

    // 6. Test orphan detection & deletion
    const orphanRel = 'content/orphan_test_999.json'
    fs.writeFileSync(
      path.join(sandbox, 'app', orphanRel),
      JSON.stringify({ title: 'Huérfano', book: 'none.html', prev: null, next: null, content: '<p>x</p>' }),
    )
    snap = scanLibrary(sandbox)
    assert.ok(snap.orphanChapters.some((o) => o.path === orphanRel))
    deleteOrphanAsset(sandbox, orphanRel)
    assert.equal(fs.existsSync(path.join(sandbox, 'app', orphanRel)), false)

    // 7. Delete full book + unused cover
    const coverFullPath = path.join(sandbox, 'app', createdBook.coverSrc)
    deleteBook(sandbox, created.fileName, true)
    assert.equal(fs.existsSync(path.join(sandbox, 'app', created.fileName)), false)
    assert.equal(fs.existsSync(path.join(sandbox, 'app', 'content', `${c2.chapterId}.json`)), false)
    assert.equal(fs.existsSync(coverFullPath), false)
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
})

test('studio HTTP server endpoints and static security checks', async () => {
  const sandbox = makeSandbox()
  const server = createStudioServer(sandbox)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    const htmlRes = await fetch(`${baseUrl}/`)
    assert.equal(htmlRes.status, 200)
    const htmlText = await htmlRes.text()
    assert.ok(htmlText.includes('GreatBook'))
    assert.equal(/<select\b/i.test(htmlText), false, 'UI must use custom pickers instead of native <select>')

    for (const asset of ['/studio.css', '/icons.js', '/app.js']) {
      const r = await fetch(`${baseUrl}${asset}`)
      assert.equal(r.status, 200, `${asset} should load`)
    }

    const libRes = await fetch(`${baseUrl}/api/library`)
    assert.equal(libRes.status, 200)
    const libJson = (await libRes.json()) as { books: Array<{ fileName: string; brokenLinksCount: number }> }
    assert.ok(Array.isArray(libJson.books) && libJson.books.length >= 4)

    const relinkRes = await fetch(`${baseUrl}/api/books/relink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookFile: 'fanfic_0001.html' }),
    })
    assert.equal(relinkRes.status, 200)
    const relinkJson = (await relinkRes.json()) as { library: { books: Array<{ fileName: string; brokenLinksCount: number }> } }
    const fanfic = relinkJson.library.books.find((b) => b.fileName === 'fanfic_0001.html')
    assert.equal(fanfic?.brokenLinksCount, 0)

    const travRes = await fetch(`${baseUrl}/poster/%2e%2e/catalogo.html`)
    assert.ok(travRes.status === 403 || travRes.status === 404, 'Path traversal must be blocked')

    // Execute real frontend app.js in a minimal DOM harness against the live HTTP server
    const appSource = await (await fetch(`${baseUrl}/app.js`)).text()
    const { ICONS } = await import('./ui/icons.js')
    const ids = [...htmlText.matchAll(/id="([^"]+)"/g)].map((m) => m[1])
    const els: Record<string, Record<string, unknown>> = {}
    for (const id of ids) {
      els[id] = {
        id,
        value: '',
        hidden: false,
        disabled: false,
        checked: false,
        innerHTML: '',
        textContent: '',
        style: {},
        dataset: {},
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        addEventListener() {},
        removeEventListener() {},
        setAttribute() {},
        removeAttribute() {},
        insertAdjacentHTML() {},
        querySelectorAll: () => [],
        contains: () => false,
      }
    }
    const g = globalThis as Record<string, unknown>
    const prevDoc = g.document
    const prevFetch = g.fetch
    const prevLs = g.localStorage
    const tmpAppFile = path.join(sandbox, 'app_boot_check.mjs')
    try {
      g.document = {
        getElementById: (id: string) => els[id] || null,
        querySelectorAll: () => [],
        addEventListener() {},
        activeElement: null,
      }
      g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
      g.fetch = (u: string, opts?: RequestInit) => prevFetch instanceof Function ? prevFetch(`${baseUrl}${u}`, opts) : fetch(`${baseUrl}${u}`, opts)
      g.__TEST_ICONS = ICONS
      fs.writeFileSync(
        tmpAppFile,
        appSource.replace("import { ICONS } from '/icons.js'", 'const ICONS = globalThis.__TEST_ICONS'),
      )
      await import(tmpAppFile)
      await new Promise((r) => setTimeout(r, 80))
      assert.match(String(els.versionPill.textContent), /^v/, 'versionPill must update after library fetch')
      assert.ok(String(els.booksSidebarList.innerHTML).includes('data-book-select='), 'booksSidebarList must render books')
      assert.ok(String(els.libraryCards.innerHTML).includes('lib-book-card'), 'libraryCards must render catalog')
    } finally {
      g.document = prevDoc
      g.fetch = prevFetch
      g.localStorage = prevLs
      delete g.__TEST_ICONS
    }
    const relStatusRes = await fetch(`${baseUrl}/api/release/status`)
    assert.equal(relStatusRes.status, 200)
    const relJson = (await relStatusRes.json()) as { version: { version: string } }
    assert.ok(relJson.version && typeof relJson.version.version === 'string')

    const buildStatusRes = await fetch(`${baseUrl}/api/release/build-status`)
    assert.equal(buildStatusRes.status, 200)
    const buildJson = (await buildStatusRes.json()) as { running: boolean; currentStep: string }
    assert.equal(buildJson.running, false)
    assert.equal(buildJson.currentStep, 'idle')
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
})

test('global build-all.sh executes Android -> Linux -> Windows sequentially and aborts on failure', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'greatbook-build-seq-'))
  try {
    fs.mkdirSync(path.join(sandbox, 'tools'), { recursive: true })
    fs.copyFileSync(path.join(REPO_DIR, 'tools', 'build-all.sh'), path.join(sandbox, 'tools', 'build-all.sh'))
    fs.chmodSync(path.join(sandbox, 'tools', 'build-all.sh'), 0o755)

    // Stub 3 scripts that record execution order and create expected artifacts
    fs.writeFileSync(
      path.join(sandbox, 'build.android.sh'),
      '#!/usr/bin/env bash\nset -e\necho "android" >> order.log\necho "apkdata" > GreatBook-Library-Android.apk\n',
    )
    fs.writeFileSync(
      path.join(sandbox, 'build-linux.sh'),
      '#!/usr/bin/env bash\nset -e\ntest -f GreatBook-Library-Android.apk\necho "linux" >> order.log\necho "bin" > GreatBook-Library-Linux\necho "appimage" > GreatBook-Library-Linux.AppImage\n',
    )
    fs.writeFileSync(
      path.join(sandbox, 'build-windows.sh'),
      '#!/usr/bin/env bash\nset -e\ntest -f GreatBook-Library-Linux.AppImage\necho "windows" >> order.log\necho "exe" > GreatBook-Library-Windows-Portable.exe\n',
    )

    const out = execFileSync('bash', [path.join(sandbox, 'tools', 'build-all.sh')], {
      cwd: sandbox,
      env: { ...process.env, GREATBOOK_BUILD_IN_KONSOLE: '1' },
      encoding: 'utf8',
    })
    assert.ok(out.includes('Build global finalizado correctamente'))
    assert.equal(fs.readFileSync(path.join(sandbox, 'order.log'), 'utf8').trim(), 'android\nlinux\nwindows')

    // Now test abort-on-failure: if Android fails, Linux and Windows must NOT run
    fs.writeFileSync(path.join(sandbox, 'order.log'), '')
    fs.writeFileSync(path.join(sandbox, 'build.android.sh'), '#!/usr/bin/env bash\necho "android-fail" >> order.log\nexit 1\n')
    assert.throws(() => {
      execFileSync('bash', [path.join(sandbox, 'tools', 'build-all.sh')], {
        cwd: sandbox,
        env: { ...process.env, GREATBOOK_BUILD_IN_KONSOLE: '1' },
        stdio: 'pipe',
      })
    })
    assert.equal(fs.readFileSync(path.join(sandbox, 'order.log'), 'utf8').trim(), 'android-fail')
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
})

test('release helpers sync versions, detect build artifacts, and commit+tag respecting .gitignore', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'greatbook-release-'))
  const bareRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'greatbook-remote-'))
  try {
    fs.mkdirSync(path.join(sandbox, 'rust'), { recursive: true })
    fs.copyFileSync(path.join(REPO_DIR, '.gitignore'), path.join(sandbox, '.gitignore'))
    fs.copyFileSync(path.join(REPO_DIR, 'package.json'), path.join(sandbox, 'package.json'))
    fs.copyFileSync(path.join(REPO_DIR, 'rust', 'tauri.conf.json'), path.join(sandbox, 'rust', 'tauri.conf.json'))
    fs.copyFileSync(path.join(REPO_DIR, 'rust', 'Cargo.toml'), path.join(sandbox, 'rust', 'Cargo.toml'))

    execFileSync('git', ['init', '--bare'], { cwd: bareRemote })
    execFileSync('git', ['init'], { cwd: sandbox })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: sandbox })
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: sandbox })
    execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: sandbox })
    execFileSync('git', ['add', '-A'], { cwd: sandbox })
    execFileSync('git', ['commit', '-m', 'init'], { cwd: sandbox })

    const beforeVer = getAppVersion(sandbox)
    assert.equal(beforeVer.synced, true)

    const bumped = bumpAppVersion(sandbox, '1.2.5')
    assert.equal(bumped.version, '1.2.5')
    assert.equal(bumped.synced, true)
    assert.equal(bumped.sources.packageJson, '1.2.5')
    assert.equal(bumped.sources.tauriConf, '1.2.5')
    assert.equal(bumped.sources.cargoToml, '1.2.5')

    const dirtyStatus = getPublishStatus(sandbox)
    assert.ok(dirtyStatus.changes.some((c) => c.path === 'package.json'), 'Modified paths must keep full filename')

    // Drop build artifacts in root and verify auto-detection + gitignore isolation
    fs.writeFileSync(path.join(sandbox, 'GreatBook-Library-Android.apk'), 'apk')
    fs.writeFileSync(path.join(sandbox, 'GreatBook-Library-Linux'), 'bin')
    fs.writeFileSync(path.join(sandbox, 'GreatBook-Library-Linux.AppImage'), 'appimage')
    fs.writeFileSync(path.join(sandbox, 'GreatBook-Library-Windows-Portable.exe'), 'exe')
    fs.writeFileSync(path.join(sandbox, 'Custom.exe'), 'exe')

    const artifacts = detectBuildArtifacts(sandbox)
    assert.equal(artifacts.length, 5)
    assert.equal(artifacts[0].fileName, 'GreatBook-Library-Android.apk')
    assert.equal(artifacts[3].compatibleWithUpdater, true)
    assert.equal(artifacts[4].compatibleWithUpdater, false)

    const pub = runGitPublish(sandbox, {
      commitMessage: 'chore: bump 1.2.5',
      push: true,
      createTag: true,
      tagName: 'v1.2.5',
      createGithubRelease: false,
    })
    assert.equal(pub.committed, true)
    assert.equal(pub.pushed, true)
    assert.equal(pub.tagged, 'v1.2.5')

    // Verify .apk/.AppImage/.exe were NOT committed
    const committedFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', 'HEAD'], {
      cwd: sandbox,
      encoding: 'utf8',
    })
    assert.equal(committedFiles.includes('.apk'), false)
    assert.equal(committedFiles.includes('.exe'), false)
    assert.equal(committedFiles.includes('.AppImage'), false)

    const status = getPublishStatus(sandbox)
    assert.equal(status.lastTag, 'v1.2.5')
    assert.equal(status.changes.length, 0)
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
    fs.rmSync(bareRemote, { recursive: true, force: true })
  }
})

test('author tools contain zero emojis', () => {
  const emojiRx = /\p{Extended_Pictographic}/u
  const files = [
    'tools/library.ts',
    'tools/writer.ts',
    'tools/release.ts',
    'tools/server.ts',
    'tools/build-all.sh',
    'tools/iniciar.sh',
    'tools/ui/index.html',
    'tools/ui/studio.css',
    'tools/ui/icons.js',
    'tools/ui/app.js',
  ]
  for (const rel of files) {
    const text = fs.readFileSync(path.join(REPO_DIR, rel), 'utf8').replaceAll('©', '')
    assert.equal(emojiRx.test(text), false, `${rel} must not contain emojis`)
  }
})

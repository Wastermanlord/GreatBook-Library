import fs from 'node:fs'
import path from 'node:path'
import { decodeHtml, inferChapterPrefix, scanLibrary, type BookCategory, type ChapterItem } from './library.ts'

export interface SaveBookInput {
  fileName?: string
  category: BookCategory
  title: string
  status: string
  genre: string
  year: string
  author: string
  publisher: string
  synopsis: string
  coverSrc?: string
  coverDataUrl?: string
  coverFileName?: string
}

export interface SaveChapterInput {
  bookFile: string
  chapterId?: string
  title: string
  text: string
  comingSoon?: boolean
  insertIndex?: number
  replaceComingSoonIndex?: number
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeFileSegment(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_.-]/g, '').replace(/\.\./g, '')
  if (!clean || clean.includes('/') || clean.includes('\\')) {
    throw new Error('Nombre de archivo inválido')
  }
  return clean
}

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'obra'
}

export function textToChapterHtml(title: string, bodyText: string): string {
  const trimmed = bodyText.trim()
  if (/^<(p|div|blockquote|h[1-6])\b/i.test(trimmed)) {
    const cleanBody = trimmed.replace(/^\s*<h2[^>]*>[\s\S]*?<\/h2>\s*/i, '').trim()
    return `<h2>${escapeHtml(title.trim())}</h2>\n\n${cleanBody}`
  }

  const blocks = trimmed
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)

  const htmlBlocks = blocks.map((block) => {
    if (/^(?:\*{3,}|-{3,}|—{2,})$/.test(block)) {
      return '<hr class="scene-break">'
    }
    const inline = escapeHtml(block)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br>')
    return `<p>${inline}</p>`
  })

  return `<h2>${escapeHtml(title.trim())}</h2>\n\n${htmlBlocks.join('\n\n')}`
}

function statusBadgeClass(status: string): string {
  const norm = status.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  if (norm === 'en progreso' || norm === 'en emision' || norm === 'activo') return 'badge badge-progress'
  if (norm === 'finalizado' || norm === 'completado') return 'badge badge-finished'
  return 'badge badge-paused'
}

function renderCatalogCard(book: {
  fileName: string
  coverSrc: string
  title: string
  status: string
  genre: string
  year: string
}): string {
  return [
    `                    <a href="${escapeHtml(book.fileName)}">`,
    `                        <div class="libro">`,
    `                            <img src="${escapeHtml(book.coverSrc)}" alt="Portada de ${escapeHtml(book.title)}" loading="lazy">`,
    `                        <div class="libro-info">`,
    `                            <div class="nombre">${escapeHtml(book.title)}</div>`,
    `                            <div class="${statusBadgeClass(book.status)}">${escapeHtml(book.status)}</div>`,
    `                            <div class="dato">${escapeHtml(book.genre)}</div>`,
    `                            <div class="dato">${escapeHtml(book.year)}</div>`,
    `                        </div>`,
    `                        </div>`,
    `                    </a>`,
  ].join('\n')
}

function renderChapterListItems(chapters: ChapterItem[]): string {
  if (!chapters.length) {
    return '                    <li><a href="#" class="coming-soon">Capítulo 1 - Próximamente</a></li>'
  }
  return chapters
    .map((c) => {
      if (c.comingSoon || !c.id) {
        return `                    <li><a href="#" class="coming-soon">${escapeHtml(c.title)}</a></li>`
      }
      return `                    <li><a href="chapter.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.title)}</a></li>`
    })
    .join('\n')
}

function renderBookHtml(
  book: {
    fileName: string
    title: string
    status: string
    genre: string
    year: string
    author: string
    publisher: string
    synopsis: string
    coverSrc: string
  },
  chaptersHtml: string,
): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>GreatBook Library - ${escapeHtml(book.title)}</title>
    <script>try{if(localStorage.getItem("theme")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}</script>
    <link rel="stylesheet" href="style.css">
    <link rel="icon" type="image/png" href="logo.png" />
    <link rel="manifest" href="manifest.json">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <meta name="description" content="GreatBook Library - Lectura offline. Grandes Libros y Grandes promesas.">
</head>
<body>
    <header>
        <div class="container">
            <h1>GreatBook Library</h1>
        </div>
    </header>

    <nav class="nav-desktop">
        <ul class="desktop-menu">
            <li><a href="index.html">Inicio</a></li>
            <li><a href="catalogo.html">Catálogo</a></li>
            <li><a href="noticias.html">Noticias</a></li>
            <li><a href="terminos.html">Términos</a></li>
            <li><a href="descargas.html">Descargar</a></li>
        </ul>
    </nav>

    <nav class="nav-mobile">
        <div class="circle"></div>
        <div class="menu-mobile-container">
            <ul class="mobile-menu-list">
                <li><a href="index.html">Inicio</a></li>
                <li><a href="catalogo.html">Catálogo</a></li>
                <li><a href="noticias.html">Noticias</a></li>
                <li><a href="terminos.html">Términos</a></li>
                <li><a href="descargas.html">Descargar</a></li>
            </ul>
        </div>
        <button class="menu-toggle" aria-label="Toggle menu" aria-expanded="false">
            <div class="burger-lines">
                <div class="x"></div>
                <div class="y"></div>
                <div class="z"></div>
            </div>
        </button>
    </nav>

    <main>
        <div class="container book-details-container">
            <section class="book-cover">
                <img src="${escapeHtml(book.coverSrc)}" alt="Portada de ${escapeHtml(book.title)}" loading="lazy">
            </section>

            <section class="book-info">
                <h1>${escapeHtml(book.title)}</h1>
                <p class="synopsis">${book.synopsis.split(/\r?\n/).map((line) => escapeHtml(line.trim())).filter(Boolean).join('<br>\n')}</p>

                <ul class="book-details">
                    <li><strong>Estado</strong> ${escapeHtml(book.status)}</li>
                    <li><strong>Autor</strong> ${escapeHtml(book.author)}</li>
                    <li><strong>Editorial</strong> ${escapeHtml(book.publisher)}</li>
                    <li><strong>Año</strong> ${escapeHtml(book.year)}</li>
                    <li><strong>Género</strong> ${escapeHtml(book.genre)}</li>
                </ul>
            </section>
        </div>

        <div class="container chapter-menu-container">
            <section class="chapter-menu">
                <h2>Capítulos</h2>
                <ul class="chapter-list">
${chaptersHtml}
                </ul>
            </section>
        </div>
    </main>

    <footer>
        <div class="container">
            <p>© 2026 GreatBook Library. Todos los derechos reservados.</p>
        </div>
    </footer>

    <script type="module" src="responsivo.ts"></script>
</body>
</html>
`
}

function writeBookChapterList(appDir: string, bookFile: string, chapters: ChapterItem[]): void {
  const bookPath = path.join(appDir, safeFileSegment(bookFile))
  if (!fs.existsSync(bookPath)) throw new Error(`No existe ${bookFile}`)
  const html = fs.readFileSync(bookPath, 'utf8')
  const listHtml = renderChapterListItems(chapters)
  const updated = html.replace(
    /(<ul\s+class="chapter-list">)[\s\S]*?(<\/ul>)/i,
    `$1\n${listHtml}\n                $2`,
  )
  fs.writeFileSync(bookPath, updated, 'utf8')
}

export function relinkBookChapters(projectDir: string, bookFile: string): void {
  const snap = scanLibrary(projectDir)
  const book = snap.books.find((b) => b.fileName === bookFile)
  if (!book) return
  const contentDir = path.join(projectDir, 'app', 'content')
  const published = book.chapters.filter((c) => !c.comingSoon && c.id && c.fileExists)

  for (let i = 0; i < published.length; i++) {
    const ch = published[i]
    const prev = i > 0 ? `${published[i - 1].id}.html` : null
    const next = i < published.length - 1 ? `${published[i + 1].id}.html` : null
    const jsonPath = path.join(contentDir, `${ch.id}.json`)
    try {
      const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, unknown>
      data.book = bookFile
      data.prev = prev
      data.next = next
      fs.writeFileSync(jsonPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    } catch {
      // Skip unreadable file
    }
  }
}

export function repairBookLinks(projectDir: string, bookFile: string): string {
  const cleanBook = safeFileSegment(bookFile)
  relinkBookChapters(projectDir, cleanBook)
  return syncManifests(projectDir)
}

export function syncManifests(projectDir: string): string {
  const appDir = path.join(projectDir, 'app')
  const files: string[] = []

  const corePages = ['index.html', 'catalogo.html', 'noticias.html', 'descargas.html', 'terminos.html', 'privacidad.html', '404.html', 'offline.html', 'chapter.html']
  for (const p of corePages) {
    if (fs.existsSync(path.join(appDir, p))) files.push(p)
  }

  const rootHtml = fs.readdirSync(appDir)
    .filter((f) => f.endsWith('.html') && !corePages.includes(f))
    .sort()
  files.push(...rootHtml)

  const contentDir = path.join(appDir, 'content')
  if (fs.existsSync(contentDir)) {
    for (const f of fs.readdirSync(contentDir).filter((x) => x.endsWith('.json')).sort()) {
      files.push(`content/${f}`)
    }
  }

  for (const f of ['style.css', 'responsivo.ts', 'updater.ts', 'manifest.json', 'sw.js', 'logo.png']) {
    if (fs.existsSync(path.join(appDir, f))) files.push(f)
  }

  const posterDir = path.join(appDir, 'poster')
  if (fs.existsSync(posterDir)) {
    const walk = (dir: string, relBase: string): void => {
      for (const entry of fs.readdirSync(dir).sort()) {
        const full = path.join(dir, entry)
        const rel = relBase ? `${relBase}/${entry}` : entry
        if (fs.statSync(full).isDirectory()) walk(full, rel)
        else files.push(`poster/${rel}`)
      }
    }
    walk(posterDir, '')
  }

  const today = new Date().toISOString().slice(0, 10)
  let seq = 1
  const verPath = path.join(projectDir, 'content-version.json')
  if (fs.existsSync(verPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(verPath, 'utf8')) as { version?: string }
      const m = prev.version?.match(/^(\d{4}-\d{2}-\d{2})-(\d+)$/)
      if (m && m[1] === today) seq = Number(m[2]) + 1
    } catch {
      // ignore
    }
  }
  const version = `${today}-${seq}`
  fs.writeFileSync(verPath, `${JSON.stringify({ version, files }, null, 2)}\n`, 'utf8')

  const baseUrl = 'https://greatbooklibrary.netlify.app'
  const urls: Array<{ loc: string; prio: string }> = [
    { loc: `${baseUrl}/`, prio: '1.0' },
    { loc: `${baseUrl}/catalogo.html`, prio: '0.9' },
    { loc: `${baseUrl}/noticias.html`, prio: '0.8' },
    { loc: `${baseUrl}/descargas.html`, prio: '0.8' },
    { loc: `${baseUrl}/terminos.html`, prio: '0.5' },
    { loc: `${baseUrl}/privacidad.html`, prio: '0.5' },
    ...rootHtml.map((h) => ({ loc: `${baseUrl}/${h}`, prio: '0.7' })),
  ]
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u.loc}</loc><priority>${u.prio}</priority></url>`)
    .join('\n')}\n</urlset>\n`
  fs.writeFileSync(path.join(appDir, 'sitemap.xml'), sitemapXml, 'utf8')
  return version
}

function saveCoverFromDataUrl(appDir: string, title: string, dataUrl: string, origName = 'portada.png'): string {
  const m = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/)
  if (!m) throw new Error('Formato de imagen no válido')
  let ext = path.extname(origName).toLowerCase().replace('.', '') || m[1].toLowerCase()
  if (ext === 'jpeg') ext = 'jpg'
  if (!['png', 'jpg', 'webp', 'gif', 'avif'].includes(ext)) ext = 'png'

  const posterDir = path.join(appDir, 'poster')
  if (!fs.existsSync(posterDir)) fs.mkdirSync(posterDir, { recursive: true })
  const destName = `${slugify(title)}_${Date.now().toString(36).slice(-4)}.${ext}`
  fs.writeFileSync(path.join(posterDir, destName), Buffer.from(m[2], 'base64'))
  return `poster/${destName}`
}

function nextBookFileName(appDir: string, category: BookCategory): string {
  const prefix = category === 'originales' ? 'original' : category === 'fanfic' ? 'fanfic' : 'poesia'
  const existing = fs.readdirSync(appDir)
  let maxNum = 0
  const rx = new RegExp(`^${prefix}_0*(\\d+)\\.html$`, 'i')
  for (const f of existing) {
    const m = f.match(rx)
    if (m) maxNum = Math.max(maxNum, Number(m[1]))
  }
  return `${prefix}_${String(maxNum + 1).padStart(4, '0')}.html`
}

function upsertCatalogCard(
  appDir: string,
  book: { fileName: string; category: BookCategory; title: string; status: string; genre: string; year: string; coverSrc: string },
): void {
  const catPath = path.join(appDir, 'catalogo.html')
  let html = fs.readFileSync(catPath, 'utf8')
  const cardRx = new RegExp(`\\s*<a\\s+href="${book.fileName.replace(/\./g, '\\.')}"[^>]*>[\\s\\S]*?<\\/a>`, 'gi')
  html = html.replace(cardRx, '')

  const card = renderCatalogCard(book)
  const secRx = new RegExp(`(<section\\s+class="catalog"\\s+data-category="${book.category}"[^>]*>[\\s\\S]*?<div\\s+class="menu">)([\\s\\S]*?)(<\\/div>\\s*<\\/section>)`, 'i')
  const match = html.match(secRx)
  if (!match) throw new Error(`Categoría no encontrada en catalogo.html: ${book.category}`)

  const cleanInner = match[2].replace(/\s+$/, '')
  const newSection = `${match[1]}${cleanInner}\n${card}\n                ${match[3]}`
  html = html.replace(secRx, newSection)
  fs.writeFileSync(catPath, html, 'utf8')
}

export function saveBook(projectDir: string, input: SaveBookInput): { fileName: string; version: string } {
  const appDir = path.join(projectDir, 'app')
  const title = input.title.trim()
  if (!title) throw new Error('El título del libro es obligatorio')

  const isEdit = Boolean(input.fileName?.trim())
  const fileName = isEdit ? safeFileSegment(input.fileName!.trim()) : nextBookFileName(appDir, input.category)
  const existingSnap = isEdit ? scanLibrary(projectDir).books.find((b) => b.fileName === fileName) : undefined

  let coverSrc = input.coverSrc?.trim() || existingSnap?.coverSrc || 'logo.png'
  if (input.coverDataUrl) {
    coverSrc = saveCoverFromDataUrl(appDir, title, input.coverDataUrl, input.coverFileName)
  }

  const bookData = {
    fileName,
    category: input.category,
    title,
    status: input.status.trim() || 'En progreso',
    genre: input.genre.trim() || 'Fantasía',
    year: input.year.trim() || String(new Date().getFullYear()),
    author: input.author.trim() || 'Javi Star',
    publisher: input.publisher.trim() || 'GreatBook-Editorial',
    synopsis: input.synopsis.trim() || 'Sin sinopsis por ahora.',
    coverSrc,
  }

  const chaptersHtml = existingSnap ? renderChapterListItems(existingSnap.chapters) : renderChapterListItems([])
  fs.writeFileSync(path.join(appDir, fileName), renderBookHtml(bookData, chaptersHtml), 'utf8')
  upsertCatalogCard(appDir, bookData)
  const version = syncManifests(projectDir)
  return { fileName, version }
}

function nextChapterId(bookFile: string, chapters: ChapterItem[]): string {
  const { prefix, pad } = inferChapterPrefix(bookFile, chapters)
  let maxNum = 0
  for (const c of chapters) {
    if (!c.id) continue
    const m = c.id.match(/(\d+)$/)
    if (m) maxNum = Math.max(maxNum, Number(m[1]))
  }
  return `${prefix}${String(maxNum + 1).padStart(pad, '0')}`
}

export function saveChapter(projectDir: string, input: SaveChapterInput): { chapterId: string; version: string } {
  const appDir = path.join(projectDir, 'app')
  const contentDir = path.join(appDir, 'content')
  if (!fs.existsSync(contentDir)) fs.mkdirSync(contentDir, { recursive: true })

  const bookFile = safeFileSegment(input.bookFile)
  const snap = scanLibrary(projectDir)
  const book = snap.books.find((b) => b.fileName === bookFile)
  if (!book) throw new Error(`Libro no encontrado: ${bookFile}`)

  const cleanTitle = input.title.trim()
  if (!cleanTitle) throw new Error('El título del capítulo es obligatorio')

  const list = [...book.chapters]

  if (input.comingSoon) {
    const item: ChapterItem = {
      id: '',
      title: cleanTitle,
      comingSoon: true,
      fileExists: false,
      book: bookFile,
      prev: null,
      next: null,
      words: 0,
      text: '',
      rawHtml: '',
    }
    if (typeof input.replaceComingSoonIndex === 'number' && list[input.replaceComingSoonIndex]?.comingSoon) {
      list[input.replaceComingSoonIndex] = item
    } else if (typeof input.insertIndex === 'number' && input.insertIndex >= 0 && input.insertIndex <= list.length) {
      list.splice(input.insertIndex, 0, item)
    } else {
      list.push(item)
    }
    writeBookChapterList(appDir, bookFile, list)
    const version = syncManifests(projectDir)
    return { chapterId: '', version }
  }

  const chapterId = input.chapterId?.trim() ? safeFileSegment(input.chapterId.trim()) : nextChapterId(bookFile, list)
  const htmlContent = textToChapterHtml(cleanTitle, input.text)
  const existingIdx = list.findIndex((c) => !c.comingSoon && c.id === chapterId)

  const newEntry: ChapterItem = {
    id: chapterId,
    title: cleanTitle,
    comingSoon: false,
    fileExists: true,
    book: bookFile,
    prev: null,
    next: null,
    words: 0,
    text: input.text,
    rawHtml: htmlContent,
  }

  if (existingIdx >= 0) {
    list[existingIdx] = newEntry
  } else if (typeof input.replaceComingSoonIndex === 'number' && list[input.replaceComingSoonIndex]?.comingSoon) {
    list[input.replaceComingSoonIndex] = newEntry
  } else if (typeof input.insertIndex === 'number' && input.insertIndex >= 0 && input.insertIndex <= list.length) {
    list.splice(input.insertIndex, 0, newEntry)
  } else {
    const firstSoon = list.findIndex((c) => c.comingSoon)
    if (firstSoon >= 0 && /pr[oó]ximamente/i.test(list[firstSoon].title)) {
      list.splice(firstSoon, 0, newEntry)
    } else {
      list.push(newEntry)
    }
  }

  fs.writeFileSync(
    path.join(contentDir, `${chapterId}.json`),
    `${JSON.stringify({ title: cleanTitle, book: bookFile, prev: null, next: null, content: htmlContent }, null, 2)}\n`,
    'utf8',
  )
  writeBookChapterList(appDir, bookFile, list)
  relinkBookChapters(projectDir, bookFile)
  const version = syncManifests(projectDir)
  return { chapterId, version }
}

export function reorderBookChapters(projectDir: string, bookFile: string, items: Array<{ id: string; title: string; comingSoon: boolean }>): string {
  const appDir = path.join(projectDir, 'app')
  const mapped: ChapterItem[] = items.map((i) => ({
    id: i.id,
    title: decodeHtml(i.title),
    comingSoon: Boolean(i.comingSoon || !i.id),
    fileExists: Boolean(i.id),
    book: bookFile,
    prev: null,
    next: null,
    words: 0,
    text: '',
    rawHtml: '',
  }))
  writeBookChapterList(appDir, safeFileSegment(bookFile), mapped)
  relinkBookChapters(projectDir, bookFile)
  return syncManifests(projectDir)
}

export function deleteChapter(projectDir: string, bookFile: string, chapterId: string, comingSoonIndex?: number): string {
  const appDir = path.join(projectDir, 'app')
  const contentDir = path.join(appDir, 'content')
  const cleanBook = safeFileSegment(bookFile)
  const book = scanLibrary(projectDir).books.find((b) => b.fileName === cleanBook)
  if (!book) throw new Error(`Libro no encontrado: ${cleanBook}`)

  let nextList = [...book.chapters]
  if (chapterId) {
    const cleanId = safeFileSegment(chapterId)
    nextList = nextList.filter((c) => c.id !== cleanId)
    const jsonPath = path.join(contentDir, `${cleanId}.json`)
    if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath)
  } else if (typeof comingSoonIndex === 'number' && nextList[comingSoonIndex]?.comingSoon) {
    nextList.splice(comingSoonIndex, 1)
  }

  writeBookChapterList(appDir, cleanBook, nextList)
  relinkBookChapters(projectDir, cleanBook)
  return syncManifests(projectDir)
}

export function deleteBook(projectDir: string, bookFile: string, deleteCover: boolean): string {
  const appDir = path.join(projectDir, 'app')
  const contentDir = path.join(appDir, 'content')
  const cleanBook = safeFileSegment(bookFile)
  const snap = scanLibrary(projectDir)
  const book = snap.books.find((b) => b.fileName === cleanBook)

  const bookPath = path.join(appDir, cleanBook)
  if (fs.existsSync(bookPath)) fs.unlinkSync(bookPath)

  if (book) {
    for (const ch of book.chapters) {
      if (!ch.id) continue
      const p = path.join(contentDir, `${safeFileSegment(ch.id)}.json`)
      if (fs.existsSync(p)) fs.unlinkSync(p)
    }
    if (deleteCover && book.coverSrc.startsWith('poster/')) {
      const usedElsewhere = snap.books.some((b) => b.fileName !== cleanBook && b.coverSrc === book.coverSrc)
      const coverPath = path.join(appDir, book.coverSrc)
      if (!usedElsewhere && fs.existsSync(coverPath)) fs.unlinkSync(coverPath)
    }
  }

  const catPath = path.join(appDir, 'catalogo.html')
  if (fs.existsSync(catPath)) {
    let catHtml = fs.readFileSync(catPath, 'utf8')
    const cardRx = new RegExp(`\\s*<a\\s+href="${cleanBook.replace(/\./g, '\\.')}"[^>]*>[\\s\\S]*?<\\/a>`, 'gi')
    catHtml = catHtml.replace(cardRx, '')
    fs.writeFileSync(catPath, catHtml, 'utf8')
  }

  return syncManifests(projectDir)
}

export function deleteOrphanAsset(projectDir: string, relPath: string): string {
  const clean = relPath.replace(/^\/+/, '').replace(/\\/g, '/')
  if (!clean.startsWith('content/') && !clean.startsWith('poster/')) {
    throw new Error('Solo se pueden borrar archivos dentro de content/ o poster/')
  }
  const normalized = path.posix.normalize(clean)
  if (normalized.startsWith('..')) throw new Error('Ruta fuera de ámbito permitido')
  const target = path.join(projectDir, 'app', normalized)
  if (fs.existsSync(target)) fs.unlinkSync(target)
  return syncManifests(projectDir)
}

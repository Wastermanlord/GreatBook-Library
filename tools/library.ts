import fs from 'node:fs'
import path from 'node:path'

export type BookCategory = 'originales' | 'fanfic' | 'poesia'

export interface ChapterItem {
  id: string
  title: string
  comingSoon: boolean
  fileExists: boolean
  book: string
  prev: string | null
  next: string | null
  words: number
  text: string
  rawHtml: string
  linksOk?: boolean
}

export interface BookItem {
  fileName: string
  category: BookCategory
  title: string
  status: string
  genre: string
  year: string
  author: string
  publisher: string
  synopsis: string
  coverSrc: string
  chapterPrefix: string
  brokenLinksCount: number
  chapters: ChapterItem[]
}

export interface LibrarySnapshot {
  books: BookItem[]
  orphanChapters: Array<{ id: string; path: string; title: string; words: number }>
  unusedCovers: string[]
  contentVersion: string
}

export function decodeHtml(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim()
}

export function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))
}

export function htmlToEditableText(html: string): string {
  let body = html.replace(/^\s*<h2[^>]*>[\s\S]*?<\/h2>\s*/i, '').trim()
  body = body
    .replace(/<hr[^>]*>/gi, '\n\n***\n\n')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n\n')
    .replace(/<p[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
  return decodeHtml(body).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function countWords(text: string): number {
  const clean = text.trim()
  return clean ? clean.split(/\s+/).length : 0
}

export function inferChapterPrefix(bookFile: string, chapters: ChapterItem[]): { prefix: string; pad: number } {
  const published = chapters.find((c) => !c.comingSoon && c.id)
  if (published) {
    const m = published.id.match(/^(.+_)(\d+|prologo)$/i)
    if (m) {
      const pad = /^\d+$/.test(m[2]) ? m[2].length : 3
      return { prefix: m[1], pad }
    }
  }
  const stem = bookFile.replace(/\.html$/i, '')
  const mBook = stem.match(/^(fanfic|original|poesia)_0*(\d+)$/i)
  if (mBook) {
    const baseType = mBook[1].toLowerCase()
    const num = Number(mBook[2])
    if (baseType === 'original') return { prefix: `original_${String(num).padStart(4, '0')}_`, pad: 4 }
    return { prefix: `${baseType}_${num}_`, pad: 3 }
  }
  return { prefix: `${stem}_`, pad: 3 }
}

function readDetail(html: string, label: string, fallback = ''): string {
  const rx = new RegExp(`<li>\\s*<strong>${label}:?\\s*<\\/strong>\\s*([^<]+)<\\/li>`, 'i')
  const m = html.match(rx)
  return m ? decodeHtml(m[1]) : fallback
}

export function parseCatalogBooks(appDir: string): Array<{
  fileName: string
  category: BookCategory
  title: string
  status: string
  genre: string
  year: string
  coverSrc: string
}> {
  const catPath = path.join(appDir, 'catalogo.html')
  if (!fs.existsSync(catPath)) return []
  const html = fs.readFileSync(catPath, 'utf8')
  const out: Array<{
    fileName: string
    category: BookCategory
    title: string
    status: string
    genre: string
    year: string
    coverSrc: string
  }> = []

  const sectionRx = /<section\s+class="catalog"\s+data-category="(originales|fanfic|poesia)"[^>]*>([\s\S]*?)<\/section>/gi
  let secMatch: RegExpExecArray | null
  while ((secMatch = sectionRx.exec(html)) !== null) {
    const category = secMatch[1] as BookCategory
    const body = secMatch[2]
    const cardRx = /<a\s+href="([^"]+\.html)"[^>]*>([\s\S]*?)<\/a>/gi
    let card: RegExpExecArray | null
    while ((card = cardRx.exec(body)) !== null) {
      const fileName = card[1].trim()
      const inner = card[2]
      const coverSrc = inner.match(/<img[^>]+src="([^"]+)"/i)?.[1] || ''
      const title = decodeHtml(inner.match(/class="nombre">([\s\S]*?)<\/div>/i)?.[1] || fileName)
      const status = decodeHtml(inner.match(/class="badge[^"]*">([\s\S]*?)<\/div>/i)?.[1] || 'Pausado')
      const datos = [...inner.matchAll(/class="dato">([\s\S]*?)<\/div>/gi)].map((d) => decodeHtml(d[1]))
      out.push({
        fileName,
        category,
        title,
        status,
        genre: datos[0] || '',
        year: datos[1] || '',
        coverSrc,
      })
    }
  }
  return out
}

export function scanLibrary(projectDir: string): LibrarySnapshot {
  const appDir = path.join(projectDir, 'app')
  const contentDir = path.join(appDir, 'content')
  const posterDir = path.join(appDir, 'poster')

  const catEntries = parseCatalogBooks(appDir)
  const usedChapterIds = new Set<string>()
  const usedCovers = new Set<string>()

  const books: BookItem[] = catEntries.map((entry) => {
    const bookPath = path.join(appDir, entry.fileName)
    const html = fs.existsSync(bookPath) ? fs.readFileSync(bookPath, 'utf8') : ''

    const title = decodeHtml(html.match(/<section class="book-info">[\s\S]*?<h1>([\s\S]*?)<\/h1>/i)?.[1] || '') || entry.title
    const rawSynopsis = html.match(/class="synopsis">([\s\S]*?)<\/p>/i)?.[1] || html.match(/class="book-info"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || ''
    const synopsis = decodeHtml(rawSynopsis.replace(/<br\s*\/?>\r?\n?/gi, '\n'))
    const coverSrc = html.match(/class="book-cover"[\s\S]*?<img[^>]+src="([^"]+)"/i)?.[1] || entry.coverSrc
    if (coverSrc.startsWith('poster/')) usedCovers.add(coverSrc)

    const status = readDetail(html, 'Estado', entry.status)
    const genre = readDetail(html, 'Género', entry.genre)
    const year = readDetail(html, 'Año', entry.year)
    const author = readDetail(html, 'Autor', 'Javi Star')
    const publisher = readDetail(html, 'Editorial', 'GreatBook-Editorial')

    const chapters: ChapterItem[] = []
    const listMatch = html.match(/<ul\s+class="chapter-list">([\s\S]*?)<\/ul>/i)?.[1] || ''
    const liRx = /<li[^>]*>\s*<a([^>]*)>([\s\S]*?)<\/a>\s*<\/li>/gi
    let li: RegExpExecArray | null
    while ((li = liRx.exec(listMatch)) !== null) {
      const attrs = li[1]
      const linkText = decodeHtml(li[2])
      const href = attrs.match(/href="([^"]+)"/i)?.[1] || ''
      const isComingSoon = /coming-soon/.test(attrs) || href === '#' || !href
      if (isComingSoon) {
        chapters.push({
          id: '',
          title: linkText,
          comingSoon: true,
          fileExists: false,
          book: entry.fileName,
          prev: null,
          next: null,
          words: 0,
          text: '',
          rawHtml: '',
        })
        continue
      }
      const idMatch = href.match(/chapter\.html\?id=([a-zA-Z0-9_.-]+)/)
      const chapId = idMatch ? idMatch[1] : href.replace(/\.html$/, '')
      usedChapterIds.add(chapId)
      const jsonPath = path.join(contentDir, `${chapId}.json`)
      let fileExists = false
      let rawBook = entry.fileName
      let prev: string | null = null
      let next: string | null = null
      let rawHtml = ''
      let chapTitle = linkText
      if (fs.existsSync(jsonPath)) {
        fileExists = true
        try {
          const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, unknown>
          if (typeof raw.title === 'string' && raw.title.trim()) chapTitle = raw.title.trim()
          if (typeof raw.book === 'string' && raw.book.trim()) rawBook = raw.book.trim()
          prev = typeof raw.prev === 'string' ? raw.prev : null
          next = typeof raw.next === 'string' ? raw.next : null
          rawHtml = typeof raw.content === 'string' ? raw.content : ''
        } catch {
          // Ignore malformed JSON
        }
      }
      const editable = htmlToEditableText(rawHtml)
      chapters.push({
        id: chapId,
        title: chapTitle,
        comingSoon: false,
        fileExists,
        book: rawBook,
        prev,
        next,
        words: countWords(stripTags(rawHtml)),
        text: editable,
        rawHtml,
      })
    }

    const published = chapters.filter((c) => !c.comingSoon && c.id && c.fileExists)
    let brokenLinksCount = 0
    for (let i = 0; i < published.length; i++) {
      const ch = published[i]
      const expPrev = i > 0 ? `${published[i - 1].id}.html` : null
      const expNext = i < published.length - 1 ? `${published[i + 1].id}.html` : null
      ch.linksOk = ch.book === entry.fileName && ch.prev === expPrev && ch.next === expNext
      if (!ch.linksOk) brokenLinksCount++
    }

    const { prefix } = inferChapterPrefix(entry.fileName, chapters)
    return {
      fileName: entry.fileName,
      category: entry.category,
      title,
      status,
      genre,
      year,
      author,
      publisher,
      synopsis,
      coverSrc,
      chapterPrefix: prefix,
      brokenLinksCount,
      chapters,
    }
  })

  const orphanChapters: Array<{ id: string; path: string; title: string; words: number }> = []
  if (fs.existsSync(contentDir)) {
    for (const file of fs.readdirSync(contentDir).sort()) {
      if (!file.endsWith('.json')) continue
      const id = file.replace(/\.json$/, '')
      if (usedChapterIds.has(id)) continue
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(contentDir, file), 'utf8')) as Record<string, unknown>
        const rawHtml = typeof raw.content === 'string' ? raw.content : ''
        orphanChapters.push({
          id,
          path: `content/${file}`,
          title: typeof raw.title === 'string' ? raw.title : id,
          words: countWords(stripTags(rawHtml)),
        })
      } catch {
        orphanChapters.push({ id, path: `content/${file}`, title: id, words: 0 })
      }
    }
  }

  const unusedCovers: string[] = []
  if (fs.existsSync(posterDir)) {
    for (const file of fs.readdirSync(posterDir).sort()) {
      const full = path.join(posterDir, file)
      if (!fs.statSync(full).isFile()) continue
      const rel = `poster/${file}`
      if (!usedCovers.has(rel)) unusedCovers.push(rel)
    }
  }

  let contentVersion = ''
  const verPath = path.join(projectDir, 'content-version.json')
  if (fs.existsSync(verPath)) {
    try {
      const ver = JSON.parse(fs.readFileSync(verPath, 'utf8')) as { version?: string }
      contentVersion = ver.version || ''
    } catch {
      contentVersion = ''
    }
  }

  return { books, orphanChapters, unusedCovers, contentVersion }
}

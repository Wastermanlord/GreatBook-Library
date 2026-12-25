import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const currentFile = fileURLToPath(import.meta.url)
const projectDir = path.dirname(currentFile)
const appDir = path.join(projectDir, 'app')
const contentDir = path.join(appDir, 'content')

if (!fs.existsSync(contentDir)) fs.mkdirSync(contentDir, { recursive: true })

const chapters: string[] = [
  'fanfic_1_001', 'fanfic_1_002', 'fanfic_1_003', 'fanfic_1_004', 'fanfic_1_005',
  'fanfic_2_001', 'fanfic_2_002',
  'original_0001_prologo', 'original_0002_0001',
  'poesia_1_001',
]

for (const name of chapters) {
  const html = fs.readFileSync(path.join(appDir, `${name}.html`), 'utf8')
  const titleMatch = html.match(/<title>([^|<]+)/)
  const title = titleMatch?.[1]?.trim() || name
  const sectionMatch = html.match(/<main[^>]*>[\s\S]*<section>([\s\S]*?)<\/section>/)
  const content = sectionMatch?.[1]?.trim() || ''

  const navLinks = [...html.matchAll(/href="([a-z_0-9]+\.html)"/g)].map((match) => match[1])
  const bookLink = navLinks.find((link) => /^(fanfic|original|poesia)_\d{4}\.html$/.test(link)) || null
  const chapterLinks = navLinks.filter((link) => /_(?:prologo|\d{3})\.html$/.test(link))

  let prev: string | null = null
  let next: string | null = null
  const currentIndex = chapterLinks.indexOf(`${name}.html`)
  if (currentIndex > 0) prev = chapterLinks[currentIndex - 1]
  if (currentIndex >= 0 && currentIndex < chapterLinks.length - 1) next = chapterLinks[currentIndex + 1]

  if (!prev && !next) {
    const allLinks = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])
    const chapterNavLinks = allLinks.filter(
      (link) => /_(?:prologo|\d{3})\.html$/.test(link) && link !== `${name}.html`
    )
    if (chapterNavLinks.length === 1) {
      const navPosition = html.indexOf('chapter-nav')
      const linkPosition = html.indexOf(chapterNavLinks[0])
      if (linkPosition > navPosition) next = chapterNavLinks[0]
      else prev = chapterNavLinks[0]
    } else if (chapterNavLinks.length >= 2) {
      prev = chapterNavLinks[0]
      next = chapterNavLinks[1]
    }
  }

  const data = { title, book: bookLink, prev, next, content }
  fs.writeFileSync(path.join(contentDir, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`)
  console.log(`✓ ${name}.json (${content.length} chars)`)
}

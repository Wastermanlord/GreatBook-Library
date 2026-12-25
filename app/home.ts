interface ReadingEntry {
  chapter: string
  title: string
  time?: number
}

function setupHome(): void {
  const list = document.getElementById('continueList')
  const section = document.getElementById('continueSection')
  if (!list || !section) return

  const entries: Array<ReadingEntry & { bookId: string; bookTitle: string }> = []
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index)
    if (!key?.startsWith('last_cap_')) continue
    const bookId = key.replace('last_cap_', '')
    try {
      const data = JSON.parse(localStorage.getItem(key) || 'null') as ReadingEntry | null
      if (data?.chapter) entries.push({ bookId, bookTitle: localStorage.getItem(`book_${bookId}`) || bookId, ...data })
    } catch { /* Datos locales dañados: se omiten. */ }
  }
  if (!entries.length) return
  entries.sort((a, b) => (b.time || 0) - (a.time || 0))
  section.style.display = ''
  list.textContent = ''
  for (const entry of entries) {
    if (!/^[a-zA-Z0-9_.-]+(\?id=[a-zA-Z0-9_.-]+)?$/.test(entry.chapter)) continue
    const link = document.createElement('a')
    link.href = entry.chapter
    link.className = 'continue-card'
    const strong = document.createElement('strong')
    strong.textContent = entry.bookTitle
    const span = document.createElement('span')
    if (entry.title === 'chapter.html' && entry.chapter.includes('?id=')) {
      const chapId = new URLSearchParams(entry.chapter.split('?')[1]).get('id')
      span.textContent = 'Continuar capítulo'
      if (chapId) {
        void fetch(`content/${encodeURIComponent(chapId)}.json`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { title?: string } | null) => {
            if (!data?.title) return
            span.textContent = data.title
            const key = `last_cap_${entry.bookId}`
            localStorage.setItem(key, JSON.stringify({ chapter: entry.chapter, title: data.title, time: entry.time || Date.now() }))
          })
          .catch(() => {})
      }
    } else {
      span.textContent = entry.title
    }
    link.append(strong, span)
    list.appendChild(link)
  }
}

window.addEventListener('apk-update-available', (event) => {
  const detail = (event as CustomEvent<{ version: string; url: string }>).detail
  if (!detail?.version || !detail.url || !detail.url.startsWith('https://')) return
  const banner = document.createElement('div')
  banner.className = 'apk-update-banner'
  const text = document.createElement('span')
  text.textContent = `Nueva versión disponible: v${detail.version}`
  const link = document.createElement('a')
  link.href = detail.url
  link.target = '_blank'
  link.rel = 'noopener'
  link.textContent = 'Descargar APK'
  const close = document.createElement('button')
  close.type = 'button'
  close.setAttribute('aria-label', 'Cerrar')
  close.textContent = '×'
  close.addEventListener('click', () => banner.remove())
  banner.append(text, link, close)
  document.body.appendChild(banner)
})

window.addEventListener('content-updated', () => {
  const toast = document.createElement('div')
  toast.className = 'content-updated-toast'
  toast.textContent = 'Contenido actualizado'
  document.body.appendChild(toast)
  setTimeout(() => toast.remove(), 3000)
})

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupHome, { once: true })
else setupHome()

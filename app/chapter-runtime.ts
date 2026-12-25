import { greatbookNative } from './native/greatbookNative'

interface ChapterData {
  title: string
  content: string
  prev?: string
  next?: string
  book?: string
}

function isSafeRelativeHtml(path: string | undefined): path is string {
  return Boolean(path && /^[a-zA-Z0-9_.-]+\.html$/.test(path))
}

async function fetchChapter(id: string): Promise<ChapterData> {
  return await greatbookNative.content.readChapter(id) as ChapterData
}

async function setupChapter(): Promise<void> {
  const params = new URLSearchParams(window.location.search)
  const id = params.get('id')
  const main = document.getElementById('chapterMain')
  const loading = document.getElementById('chapterLoading')
  const error = document.getElementById('chapterError')
  const section = document.getElementById('chapterSection')
  const nav = document.getElementById('chapterNav')
  if (!main || !loading || !error || !section || !nav) return

  if (!id) {
    loading.style.display = 'none'
    error.style.display = 'block'
    return
  }

  try {
    const data = await fetchChapter(id)
    document.title = `${data.title} | GreatBook`
    section.innerHTML = data.content

    const normId = id.toLowerCase().replace(/_0+/g, '_').replace('.html', '')
    const parts = id.split('_')
    if (parts.length >= 2) {
      const bookBaseId = (parts[0] + '_' + parts[1]).toLowerCase().replace(/_0+/g, '_')
      const payload = JSON.stringify({
        chapter: `chapter.html?id=${id}`,
        title: data.title,
        time: Date.now(),
      })
      localStorage.setItem(`last_cap_${bookBaseId}`, payload)
      void greatbookNative.storage.set(`last_cap_${bookBaseId}`, payload)
      localStorage.setItem(`read_${normId}`, '1')
      void greatbookNative.storage.set(`read_${normId}`, '1')
    }
    nav.innerHTML = [
      data.prev ? `<a class="chapter-nav-link" href="chapter.html?id=${encodeURIComponent(data.prev.replace('.html', ''))}"><span class="gb-icon gb-icon-arrow-left"></span></a>` : '',
      isSafeRelativeHtml(data.book) ? `<a class="chapter-nav-link" href="${data.book}"><span class="gb-icon gb-icon-home"></span></a>` : '',
      data.next ? `<a class="chapter-nav-link" href="chapter.html?id=${encodeURIComponent(data.next.replace('.html', ''))}"><span class="gb-icon gb-icon-arrow-right"></span></a>` : '',
    ].join('')

    let touchStartX = 0
    let touchStartY = 0
    document.addEventListener('touchstart', (event) => {
      touchStartX = event.changedTouches[0]?.screenX || 0
      touchStartY = event.changedTouches[0]?.screenY || 0
    }, { passive: true })
    document.addEventListener('touchend', (event) => {
      const touch = event.changedTouches[0]
      if (!touch) return
      const dx = touch.screenX - touchStartX
      const dy = touch.screenY - touchStartY
      if (Math.abs(dx) <= Math.abs(dy) || Math.abs(dx) <= 80) return
      const target = dx < 0 ? data.next : data.prev
      if (target) window.location.href = `chapter.html?id=${encodeURIComponent(target.replace('.html', ''))}`
    }, { passive: true })

    loading.style.display = 'none'
    main.style.display = 'block'

    const shareButton = document.getElementById('shareBtn')
    if (shareButton) {
      shareButton.style.display = 'flex'
      shareButton.addEventListener('click', async () => {
        const title = `${data.title} | GreatBook`
        const shared = (await greatbookNative.share.text(title, title, window.location.href)) ||
          (await greatbookNative.clipboard.copy(window.location.href))
        if (!shared) return
        shareButton.innerHTML = '<span class="gb-icon gb-icon-check"></span>'
        window.setTimeout(() => { shareButton.innerHTML = '<span class="gb-icon gb-icon-share"></span>' }, 2000)
      })
    }
  } catch {
    loading.style.display = 'none'
    error.style.display = 'block'
  }
}

void setupChapter()

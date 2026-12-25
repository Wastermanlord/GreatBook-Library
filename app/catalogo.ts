type CatalogFilter = 'all' | 'progress' | 'paused'

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

function setupCatalogFilters(): void {
  const searchInput = document.querySelector<HTMLInputElement>('#searchInput')
  const sections = [...document.querySelectorAll<HTMLElement>('.catalog')]
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.filter-btn')]
  if (!searchInput || sections.length === 0) return

  let activeFilter: CatalogFilter = 'all'

  const applyFilter = (): void => {
    const term = normalize(searchInput.value)

    for (const section of sections) {
      const books = [...section.querySelectorAll<HTMLAnchorElement>('.menu > a')]
      let visible = 0

      for (const book of books) {
        const title = normalize(book.querySelector('.nombre')?.textContent || '')
        const status = normalize(book.querySelector('.badge')?.textContent || '')
        const matchesSearch = term.length === 0 || title.includes(term)
        const matchesStatus = activeFilter === 'all' ||
          (activeFilter === 'progress' && status === 'en progreso') ||
          (activeFilter === 'paused' && status === 'pausado')
        const show = matchesSearch && matchesStatus

        book.hidden = !show
        book.classList.toggle('hidden-book', !show)
        if (show) visible++
      }

      section.hidden = visible === 0
      section.classList.toggle('hidden-section', visible === 0)
    }
  }

  const selectFilter = (button: HTMLButtonElement): void => {
    const value = button.dataset.filter
    if (value !== 'all' && value !== 'progress' && value !== 'paused') return
    activeFilter = value
    buttons.forEach((item) => {
      const selected = item === button
      item.classList.toggle('active', selected)
      item.setAttribute('aria-pressed', String(selected))
    })
    applyFilter()
  }

  searchInput.addEventListener('input', applyFilter)
  searchInput.addEventListener('search', applyFilter)
  // Delegación en captura: evita que otro listener de la interfaz bloquee el clic.
  document.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest<HTMLButtonElement>('.filter-btn')
    if (button) selectFilter(button)
  }, true)
  applyFilter()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupCatalogFilters, { once: true })
} else {
  setupCatalogFilters()
}

import { ICONS } from '/icons.js'

const DRAFT_STORAGE_PREFIX = 'greatbook_studio_draft:'

const state = {
  library: null,
  activeTab: 'books',
  bookSearch: '',

  selectedBookFile: null,
  bookCategory: 'originales',
  bookStatus: 'En progreso',
  coverDataUrl: '',
  coverFileName: '',
  coverChanged: false,
  bookDirty: false,

  chapterBookFile: null,
  selectedChapterId: null,
  selectedComingSoonIndex: null,
  editorMode: 'write',
  chapterDirty: false,
  pendingLocalDraft: null,
  dragSourceIdx: null,

  librarySearch: '',
  libraryCategory: 'all',
  collapsedBooks: new Set(),

  releaseStatus: null,
  selectedArtifacts: new Set(),
  buildState: null,
  buildPollTimer: null,
}

const $ = (id) => document.getElementById(id)

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function statusMeta(status) {
  const norm = String(status || '').toLowerCase()
  if (norm.includes('paus')) return { cls: 'paused', label: status || 'Pausado' }
  if (norm.includes('final')) return { cls: 'finished', label: status || 'Finalizado' }
  return { cls: 'progress', label: status || 'En progreso' }
}

function categoryLabel(cat) {
  if (cat === 'fanfic') return 'Fanfic'
  if (cat === 'poesia') return 'Poesía'
  return 'Originales'
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length
}

function renderInlineFormatting(raw) {
  return escapeHtml(raw)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
}

function getLinkLabels() {
  const book = getCurrentChapterBook()
  if (!book) return { prev: 'Inicio', next: 'Fin' }
  const published = book.chapters.filter((c) => !c.comingSoon && c.id)
  let prev = 'Inicio de la obra'
  let next = 'Fin de la obra'

  if (state.selectedChapterId) {
    const idx = published.findIndex((c) => c.id === state.selectedChapterId)
    if (idx > 0) prev = published[idx - 1].title
    if (idx >= 0 && idx < published.length - 1) next = published[idx + 1].title
  } else if (typeof state.selectedComingSoonIndex === 'number') {
    const before = book.chapters.slice(0, state.selectedComingSoonIndex).filter((c) => !c.comingSoon && c.id)
    const after = book.chapters.slice(state.selectedComingSoonIndex + 1).filter((c) => !c.comingSoon && c.id)
    if (before.length > 0) prev = before[before.length - 1].title
    if (after.length > 0) next = after[0].title
  } else if (published.length > 0) {
    prev = published[published.length - 1].title
  }
  return { prev, next }
}

function buildPreviewHtml(title, bodyText) {
  const blocks = String(bodyText || '')
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)

  const parts = [`<h2>${escapeHtml(title || 'Sin título')}</h2>`]
  for (const block of blocks) {
    if (/^(?:\*\s*\*\s*\*|\*{3,}|-{3,}|_{3,}|—{2,})$/.test(block)) {
      parts.push('<hr class="scene-break">')
      continue
    }
    const lines = block.split('\n').map((l) => renderInlineFormatting(l.trim())).filter(Boolean)
    if (lines.length > 0) parts.push(`<p>${lines.join('<br>')}</p>`)
  }
  const links = getLinkLabels()
  parts.push(
    `<div class="preview-nav-mock"><span>Anterior: ${escapeHtml(links.prev)}</span><span>Siguiente: ${escapeHtml(links.next)}</span></div>`,
  )
  return parts.join('')
}

let toastTimer = null
function showToast(message, type = 'success') {
  const el = $('toast')
  el.textContent = message
  el.className = `toast visible ${type}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    el.classList.remove('visible')
  }, 3400)
}

async function api(url, method = 'GET', body) {
  const opts = { method, headers: {} }
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(url, opts)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`)
  return data
}

function openConfirmModal({ title, message, confirmLabel = 'Confirmar', danger = true, extraCheckLabel = '', extraChecked = true }) {
  return new Promise((resolve) => {
    const backdrop = $('confirmModal')
    const checkWrap = $('modalExtraCheckWrap')
    const checkbox = $('modalExtraCheckbox')
    const confirmBtn = $('modalConfirmBtn')
    $('modalTitle').textContent = title
    $('modalMessage').innerHTML = message
    confirmBtn.textContent = confirmLabel
    confirmBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`

    if (extraCheckLabel) {
      $('modalExtraCheckLabel').textContent = extraCheckLabel
      checkbox.checked = extraChecked
      checkWrap.hidden = false
    } else {
      checkWrap.hidden = true
    }

    backdrop.hidden = false

    const close = (confirmed) => {
      backdrop.hidden = true
      confirmBtn.removeEventListener('click', onConfirm)
      $('modalCancelBtn').removeEventListener('click', onCancel)
      $('modalCloseBtn').removeEventListener('click', onCancel)
      backdrop.removeEventListener('click', onBackdrop)
      resolve({ confirmed, extraChecked: checkbox.checked })
    }

    const onConfirm = () => close(true)
    const onCancel = () => close(false)
    const onBackdrop = (e) => {
      if (e.target === backdrop) close(false)
    }

    confirmBtn.addEventListener('click', onConfirm)
    $('modalCancelBtn').addEventListener('click', onCancel)
    $('modalCloseBtn').addEventListener('click', onCancel)
    backdrop.addEventListener('click', onBackdrop)
  })
}

function hydrateIcons() {
  $('tabBtnBooks').innerHTML = `${ICONS.book}<span>Obras</span>`
  $('tabBtnChapters').innerHTML = `${ICONS.feather}<span>Capítulos</span>`
  $('tabBtnLibrary').innerHTML = `${ICONS.layers}<span>Biblioteca</span>`
  $('tabBtnPublish').innerHTML = `${ICONS.uploadCloud}<span>Publicar</span>`
  $('syncAllBtn').innerHTML = `${ICONS.refresh}<span>Sincronizar</span>`
  $('newBookBtn').innerHTML = `${ICONS.plus}<span>Nueva obra</span>`
  $('saveBookBtn').innerHTML = `${ICONS.check}<span>Guardar obra</span>`
  $('deleteBookFromFormBtn').innerHTML = `${ICONS.trash}<span>Borrar obra</span>`
  $('goToBookChaptersBtn').innerHTML = `${ICONS.feather}<span>Capítulos</span>${ICONS.arrowRight}`
  $('newChapterBtn').innerHTML = `${ICONS.plus}<span>Nuevo capítulo</span>`
  $('saveChapterBtn').innerHTML = `${ICONS.check}<span>Guardar capítulo</span>`
  $('deleteChapterFromEditorBtn').innerHTML = `${ICONS.trash}<span>Borrar capítulo</span>`
  $('coverEmptyState').innerHTML = `${ICONS.upload}<div style="font-size:13px;font-weight:500;">Subir portada</div><div style="font-size:11px;color:var(--text-muted);">Clic, arrastra o pega</div>`
  $('coverOverlayText').innerHTML = `${ICONS.upload}<span>Cambiar portada</span>`
  $('chapterBookChevron').innerHTML = ICONS.chevronDown
  $('fmtBoldBtn').innerHTML = `${ICONS.bold}<span>Negrita</span>`
  $('fmtItalicBtn').innerHTML = `${ICONS.italic}<span>Cursiva</span>`
  $('fmtBreakBtn').innerHTML = `${ICONS.separator}<span>Separador</span>`
  $('fmtCleanBtn').innerHTML = `${ICONS.cleanText}<span>Limpiar formato</span>`
  $('importTxtLabel').insertAdjacentHTML('beforeend', `${ICONS.fileText}<span>Importar .txt</span>`)
  $('bumpVersionBtn').innerHTML = `${ICONS.tag}<span>Aplicar versión</span>`
  $('startGlobalBuildBtn').innerHTML = `${ICONS.terminal}<span>Compilar todo en cadena</span>`
  $('refreshReleaseBtn').innerHTML = `${ICONS.refresh}<span>Detectar</span>`
  $('runPublishBtn').innerHTML = `${ICONS.uploadCloud}<span>Ejecutar publicación</span>`
  $('modalCloseBtn').innerHTML = ICONS.close
  $('bookSidebarSearchWrap').insertAdjacentHTML('afterbegin', ICONS.search)
  $('explorerSearchWrap').insertAdjacentHTML('afterbegin', ICONS.search)
}

function setBookDirty(dirty) {
  state.bookDirty = dirty
  $('bookDirtyPill').hidden = !dirty
}

function setChapterDirty(dirty) {
  state.chapterDirty = dirty
  $('chapterDirtyPill').hidden = !dirty
}

async function confirmDiscardIfDirty(scope) {
  const isDirty = scope === 'book' ? state.bookDirty : state.chapterDirty
  if (!isDirty) return true
  const { confirmed } = await openConfirmModal({
    title: 'Cambios sin guardar',
    message: 'Tienes cambios pendientes en el formulario actual. ¿Quieres descartarlos y continuar?',
    confirmLabel: 'Descartar cambios',
    danger: false,
  })
  return confirmed
}

async function switchTab(tab) {
  if (tab === state.activeTab) return
  if (state.activeTab === 'chapters' && !(await confirmDiscardIfDirty('chapter'))) return
  if (state.activeTab === 'books' && !(await confirmDiscardIfDirty('book'))) return

  state.activeTab = tab
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab)
  })
  $('panelBooks').hidden = tab !== 'books'
  $('panelChapters').hidden = tab !== 'chapters'
  $('panelLibrary').hidden = tab !== 'library'
  $('panelPublish').hidden = tab !== 'publish'
  closeBookPicker()
  if (tab === 'publish') {
    void loadReleasePanel()
  }
}

// ==========================================
// TAB 1: OBRAS
// ==========================================
function getCatalogDefaults() {
  const books = state.library?.books || []
  const authorCounts = new Map()
  const pubCounts = new Map()
  for (const b of books) {
    if (b.author) authorCounts.set(b.author, (authorCounts.get(b.author) || 0) + 1)
    if (b.publisher) pubCounts.set(b.publisher, (pubCounts.get(b.publisher) || 0) + 1)
  }
  const top = (map, fallback) => [...map.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || fallback
  return {
    author: top(authorCounts, 'Javi Star'),
    publisher: top(pubCounts, 'GreatBook-Editorial'),
  }
}

function setCategoryPill(cat) {
  state.bookCategory = cat
  $('bookCategoryGroup').querySelectorAll('[data-category]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.category === cat)
  })
}

function setStatusPill(status) {
  state.bookStatus = status
  $('bookStatusGroup').querySelectorAll('[data-status]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === status)
  })
}

function renderBooksSidebar() {
  const list = $('booksSidebarList')
  const q = state.bookSearch.trim().toLowerCase()
  const books = (state.library?.books || []).filter(
    (b) => !q || b.title.toLowerCase().includes(q) || categoryLabel(b.category).toLowerCase().includes(q),
  )

  if (books.length === 0) {
    list.innerHTML = '<div class="mono-hint" style="padding:10px 6px;">Sin resultados.</div>'
    return
  }

  list.innerHTML = books
    .map((book) => {
      const active = state.selectedBookFile === book.fileName ? 'active' : ''
      const cover = book.coverSrc ? `/${escapeHtml(book.coverSrc)}` : '/logo.png'
      const pubCount = book.chapters.filter((c) => !c.comingSoon).length
      const st = statusMeta(book.status)
      return `
        <button type="button" class="list-item ${active}" data-book-select="${escapeHtml(book.fileName)}">
          <img class="list-thumb" src="${cover}" alt="">
          <div class="list-meta">
            <div class="list-title">${escapeHtml(book.title)}</div>
            <div class="list-sub">
              <span class="status-dot dot-${st.cls}"></span>
              <span>${escapeHtml(categoryLabel(book.category))}</span>
              <span>&middot;</span>
              <span>${pubCount} cap.</span>
            </div>
          </div>
        </button>
      `
    })
    .join('')

  list.querySelectorAll('[data-book-select]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.bookSelect === state.selectedBookFile) return
      if (!(await confirmDiscardIfDirty('book'))) return
      loadBookIntoForm(btn.dataset.bookSelect)
    })
  })
}

function setCoverPreview(src, label = '') {
  const img = $('coverPreviewImg')
  const empty = $('coverEmptyState')
  const metaHint = $('coverMetaHint')
  if (src) {
    img.onload = () => {
      if (img.naturalWidth && img.naturalHeight) {
        metaHint.textContent = `${img.naturalWidth} × ${img.naturalHeight} px${label ? ` · ${label}` : ''}`
      }
    }
    img.src = src
    img.hidden = false
    empty.hidden = true
  } else {
    img.hidden = true
    img.removeAttribute('src')
    empty.hidden = false
    metaHint.textContent = 'PNG, JPG o WebP · 2:3 recomendado'
  }
}

function resetBookForm() {
  const defaults = getCatalogDefaults()
  state.selectedBookFile = null
  state.coverDataUrl = ''
  state.coverFileName = ''
  state.coverChanged = false

  $('bookFormHeading').textContent = 'Nueva obra'
  $('bookFormTarget').textContent = 'Nueva ficha'
  $('bookFileHint').textContent = 'Se creará automáticamente en app/ según la categoría'
  $('goToBookChaptersBtn').hidden = true
  $('deleteBookFromFormBtn').hidden = true
  $('bookTitleInput').value = ''
  setCategoryPill('originales')
  setStatusPill('En progreso')
  $('bookGenreInput').value = ''
  $('bookYearInput').value = String(new Date().getFullYear())
  $('bookAuthorInput').value = defaults.author
  $('bookPublisherInput').value = defaults.publisher
  $('bookSynopsisInput').value = ''
  setCoverPreview('')
  setBookDirty(false)
  renderBooksSidebar()
}

function loadBookIntoForm(fileName) {
  const book = (state.library?.books || []).find((b) => b.fileName === fileName)
  if (!book) return

  state.selectedBookFile = book.fileName
  state.coverDataUrl = ''
  state.coverFileName = ''
  state.coverChanged = false

  $('bookFormHeading').textContent = book.title
  $('bookFormTarget').textContent = book.fileName
  $('bookFileHint').textContent = `Editando app/${book.fileName} (la portada actual se conserva si no subes otra)`
  $('goToBookChaptersBtn').hidden = false
  $('deleteBookFromFormBtn').hidden = false
  $('bookTitleInput').value = book.title
  setCategoryPill(book.category)
  setStatusPill(book.status)
  $('bookGenreInput').value = book.genre
  $('bookYearInput').value = book.year
  $('bookAuthorInput').value = book.author
  $('bookPublisherInput').value = book.publisher
  $('bookSynopsisInput').value = book.synopsis
  setCoverPreview(book.coverSrc ? `/${book.coverSrc}` : '', book.coverSrc)
  setBookDirty(false)
  renderBooksSidebar()
}

function handleCoverFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Selecciona un archivo de imagen válido', 'error')
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    state.coverDataUrl = String(reader.result || '')
    state.coverFileName = file.name || 'portada.png'
    state.coverChanged = true
    setCoverPreview(state.coverDataUrl, state.coverFileName)
    setBookDirty(true)
  }
  reader.readAsDataURL(file)
}

async function submitBookForm(e) {
  if (e) e.preventDefault()
  const existing = (state.library?.books || []).find((b) => b.fileName === state.selectedBookFile)
  if (!existing && !state.coverDataUrl) {
    showToast('Sube una portada antes de crear la obra', 'error')
    return
  }

  const btn = $('saveBookBtn')
  btn.disabled = true
  try {
    const payload = {
      fileName: state.selectedBookFile || undefined,
      category: state.bookCategory,
      title: $('bookTitleInput').value.trim(),
      status: state.bookStatus,
      genre: $('bookGenreInput').value.trim(),
      year: $('bookYearInput').value.trim(),
      author: $('bookAuthorInput').value.trim(),
      publisher: $('bookPublisherInput').value.trim(),
      synopsis: $('bookSynopsisInput').value.trim(),
      coverSrc: existing?.coverSrc || undefined,
      coverDataUrl: state.coverChanged ? state.coverDataUrl : undefined,
      coverFileName: state.coverChanged ? state.coverFileName : undefined,
    }
    const res = await api('/api/books', 'POST', payload)
    applyLibrary(res.library)
    loadBookIntoForm(res.fileName)
    showToast(existing ? 'Obra actualizada correctamente' : `Obra creada (${res.fileName})`)
  } catch (err) {
    showToast(err.message, 'error')
  } finally {
    btn.disabled = false
  }
}

async function promptDeleteBook(bookFile, title, coverSrc) {
  const { confirmed, extraChecked } = await openConfirmModal({
    title: 'Borrar obra completa',
    message: `¿Eliminar <strong>${escapeHtml(title)}</strong> (<code>${escapeHtml(bookFile)}</code>)? Se borrarán su página, su tarjeta en el catálogo y todos sus capítulos publicados.`,
    confirmLabel: 'Borrar obra',
    extraCheckLabel: coverSrc ? `Eliminar también la portada (${coverSrc}) si ninguna otra obra la usa` : '',
    extraChecked: true,
  })
  if (!confirmed) return

  try {
    const res = await api('/api/books', 'DELETE', {
      bookFile,
      deleteCover: Boolean(coverSrc && extraChecked),
    })
    applyLibrary(res.library)
    if (state.selectedBookFile === bookFile) resetBookForm()
    if (state.chapterBookFile === bookFile) {
      state.chapterBookFile = res.library.books[0]?.fileName || null
      renderChapterBookPicker()
      resetChapterForm()
    }
    showToast(`Obra "${title}" eliminada`)
  } catch (err) {
    showToast(err.message, 'error')
  }
}

// ==========================================
// TAB 2: CAPITULOS + CUSTOM BOOK PICKER
// ==========================================
function getCurrentChapterBook() {
  const books = state.library?.books || []
  return books.find((b) => b.fileName === state.chapterBookFile) || books[0] || null
}

function closeBookPicker() {
  $('chapterBookPicker').classList.remove('open')
  $('chapterBookMenu').hidden = true
  $('chapterBookTrigger').setAttribute('aria-expanded', 'false')
}

function toggleBookPicker() {
  const picker = $('chapterBookPicker')
  const isOpen = picker.classList.contains('open')
  if (isOpen) {
    closeBookPicker()
    return
  }
  picker.classList.add('open')
  $('chapterBookMenu').hidden = false
  $('chapterBookTrigger').setAttribute('aria-expanded', 'true')
}

function renderChapterBookPicker() {
  const books = state.library?.books || []
  if (!state.chapterBookFile && books.length > 0) {
    state.chapterBookFile = books[0].fileName
  }
  const current = getCurrentChapterBook()
  const triggerCurrent = $('chapterBookCurrent')
  const menu = $('chapterBookMenu')

  if (!current) {
    triggerCurrent.innerHTML = '<span class="mono-hint">Sin obras</span>'
    menu.innerHTML = ''
    return
  }

  const cover = current.coverSrc ? `/${escapeHtml(current.coverSrc)}` : '/logo.png'
  const pubCount = current.chapters.filter((c) => !c.comingSoon).length
  triggerCurrent.innerHTML = `
    <img class="book-picker-thumb" src="${cover}" alt="">
    <div class="list-meta">
      <div class="list-title">${escapeHtml(current.title)}</div>
      <div class="list-sub">${escapeHtml(categoryLabel(current.category))} &middot; ${pubCount} cap.</div>
    </div>
  `

  menu.innerHTML = books
    .map((book) => {
      const selected = book.fileName === current.fileName
      const thumb = book.coverSrc ? `/${escapeHtml(book.coverSrc)}` : '/logo.png'
      const count = book.chapters.filter((c) => !c.comingSoon).length
      return `
        <button type="button" class="book-picker-option ${selected ? 'selected' : ''}" data-pick-book="${escapeHtml(book.fileName)}">
          <img class="book-picker-thumb" src="${thumb}" alt="">
          <div class="list-meta">
            <div class="list-title">${escapeHtml(book.title)}</div>
            <div class="list-sub">${escapeHtml(categoryLabel(book.category))} &middot; ${count} cap.</div>
          </div>
          <span class="check-slot">${selected ? ICONS.check : ''}</span>
        </button>
      `
    })
    .join('')

  menu.querySelectorAll('[data-pick-book]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextBook = btn.dataset.pickBook
      closeBookPicker()
      if (nextBook === state.chapterBookFile) return
      if (!(await confirmDiscardIfDirty('chapter'))) return
      state.chapterBookFile = nextBook
      renderChapterBookPicker()
      resetChapterForm()
    })
  })
}

function cleanChapterDisplayTitle(title, comingSoon) {
  if (!comingSoon) return title
  return title.replace(/\s*[-–—]\s*Pr[oó]ximamente\s*$/i, '').trim() || 'Próximamente'
}

function renderChaptersSidebar() {
  const book = getCurrentChapterBook()
  const list = $('chaptersSidebarList')
  if (!book) {
    list.innerHTML = '<div class="mono-hint">No hay obras todavía. Crea una primero.</div>'
    return
  }

  list.innerHTML = book.chapters
    .map((ch, idx) => {
      const isSelected = ch.comingSoon
        ? state.selectedComingSoonIndex === idx
        : Boolean(ch.id) && state.selectedChapterId === ch.id
      const num = String(idx + 1).padStart(2, '0')
      const displayTitle = cleanChapterDisplayTitle(ch.title, ch.comingSoon)
      const subText = ch.comingSoon ? 'Espacio reservado' : `${ch.words.toLocaleString('es-ES')} pal.`

      return `
        <div class="chapter-row ${isSelected ? 'active' : ''}" draggable="true" data-row-idx="${idx}">
          <span class="drag-handle" title="Arrastrar para reordenar">${ICONS.grip}</span>
          <button type="button" class="chapter-select-btn" data-ch-idx="${idx}">
            <span class="chapter-num">${num}</span>
            <div class="list-meta">
              <div class="list-title">${escapeHtml(displayTitle)}</div>
              <div class="list-sub">${subText}</div>
            </div>
          </button>
          <div class="chapter-row-actions">
            <button type="button" class="btn-icon" data-move-up="${idx}" title="Subir" ${idx === 0 ? 'disabled' : ''}>${ICONS.arrowUp}</button>
            <button type="button" class="btn-icon" data-move-down="${idx}" title="Bajar" ${idx === book.chapters.length - 1 ? 'disabled' : ''}>${ICONS.arrowDown}</button>
            <button type="button" class="btn-icon danger" data-side-del="${idx}" title="Borrar">${ICONS.trash}</button>
          </div>
        </div>
      `
    })
    .join('')

  list.querySelectorAll('[data-ch-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.chIdx)
      if (!(await confirmDiscardIfDirty('chapter'))) return
      loadChapterIntoEditor(idx)
    })
  })
  list.querySelectorAll('[data-move-up]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = Number(btn.dataset.moveUp)
      reorderChapterIndices(idx, idx - 1)
    })
  })
  list.querySelectorAll('[data-move-down]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = Number(btn.dataset.moveDown)
      reorderChapterIndices(idx, idx + 1)
    })
  })
  list.querySelectorAll('[data-side-del]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = Number(btn.dataset.sideDel)
      const ch = book.chapters[idx]
      if (ch) promptDeleteChapter(book.fileName, ch, idx)
    })
  })

  list.querySelectorAll('.chapter-row').forEach((row) => {
    row.addEventListener('dragstart', () => {
      state.dragSourceIdx = Number(row.dataset.rowIdx)
    })
    row.addEventListener('dragover', (e) => {
      e.preventDefault()
      row.classList.add('drag-over')
    })
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'))
    row.addEventListener('drop', (e) => {
      e.preventDefault()
      row.classList.remove('drag-over')
      const targetIdx = Number(row.dataset.rowIdx)
      if (state.dragSourceIdx !== null && state.dragSourceIdx !== targetIdx) {
        reorderChapterIndices(state.dragSourceIdx, targetIdx)
      }
      state.dragSourceIdx = null
    })
  })
}

async function reorderChapterIndices(fromIdx, toIdx) {
  const book = getCurrentChapterBook()
  if (!book || toIdx < 0 || toIdx >= book.chapters.length || fromIdx === toIdx) return

  const reordered = [...book.chapters]
  const [moved] = reordered.splice(fromIdx, 1)
  reordered.splice(toIdx, 0, moved)

  if (moved.comingSoon && state.selectedComingSoonIndex === fromIdx) {
    state.selectedComingSoonIndex = toIdx
  }

  try {
    const res = await api('/api/chapters/reorder', 'POST', {
      bookFile: book.fileName,
      items: reordered.map((c) => ({ id: c.id, title: c.title, comingSoon: c.comingSoon })),
    })
    applyLibrary(res.library)
    updateAutoLinkRibbon()
    syncEditorPanes()
    showToast('Orden y enlaces actualizados')
  } catch (err) {
    showToast(err.message, 'error')
  }
}

function getDraftKey() {
  const book = getCurrentChapterBook()?.fileName || 'none'
  const ch = state.selectedChapterId || (typeof state.selectedComingSoonIndex === 'number' ? `soon_${state.selectedComingSoonIndex}` : 'new')
  return `${DRAFT_STORAGE_PREFIX}${book}:${ch}`
}

function saveLocalDraft() {
  try {
    localStorage.setItem(
      getDraftKey(),
      JSON.stringify({
        title: $('chapterTitleInput').value,
        text: $('chapterBodyInput').value,
        updatedAt: Date.now(),
      }),
    )
  } catch {
    // Ignore quota errors
  }
}

function clearLocalDraft() {
  try {
    localStorage.removeItem(getDraftKey())
  } catch {
    // Ignore
  }
  state.pendingLocalDraft = null
  $('draftRestoreBanner').hidden = true
}

function checkLocalDraft(savedTitle, savedText) {
  state.pendingLocalDraft = null
  $('draftRestoreBanner').hidden = true
  try {
    const raw = localStorage.getItem(getDraftKey())
    if (!raw) return
    const parsed = JSON.parse(raw)
    if ((parsed.text || '').trim() && (parsed.text !== savedText || parsed.title !== savedTitle)) {
      state.pendingLocalDraft = parsed
      $('draftRestoreBanner').hidden = false
    }
  } catch {
    // Ignore
  }
}

function resetChapterForm() {
  state.selectedChapterId = null
  state.selectedComingSoonIndex = null
  $('chapterFormHeading').textContent = 'Nuevo capítulo'
  $('chapterIdHint').textContent = 'ID automático al guardar'
  $('chapterTitleInput').value = ''
  $('chapterBodyInput').value = ''
  $('comingSoonCheckbox').checked = false
  $('comingSoonWrap').hidden = false
  $('deleteChapterFromEditorBtn').hidden = true
  $('saveChapterBtn').innerHTML = `${ICONS.check}<span>Publicar capítulo</span>`
  setEditorMode('write')
  syncComingSoonVisibility()
  updateChapterStats()
  updateAutoLinkRibbon()
  setChapterDirty(false)
  checkLocalDraft('', '')
  renderChaptersSidebar()
}

function loadChapterIntoEditor(idx) {
  const book = getCurrentChapterBook()
  const ch = book?.chapters[idx]
  if (!ch) return

  if (ch.comingSoon) {
    state.selectedChapterId = null
    state.selectedComingSoonIndex = idx
    const cleanTitle = cleanChapterDisplayTitle(ch.title, true)
    $('chapterFormHeading').textContent = `Completar: ${cleanTitle}`
    $('chapterIdHint').textContent = 'Espacio reservado'
    $('chapterTitleInput').value = cleanTitle === 'Próximamente' ? '' : cleanTitle
    $('chapterBodyInput').value = ''
    $('comingSoonCheckbox').checked = true
    $('comingSoonWrap').hidden = false
    $('deleteChapterFromEditorBtn').hidden = false
    $('saveChapterBtn').innerHTML = `${ICONS.check}<span>Guardar capítulo</span>`
    checkLocalDraft($('chapterTitleInput').value, '')
  } else {
    state.selectedChapterId = ch.id
    state.selectedComingSoonIndex = null
    $('chapterFormHeading').textContent = ch.title
    $('chapterIdHint').textContent = `${ch.id}.json`
    $('chapterTitleInput').value = ch.title
    $('chapterBodyInput').value = ch.text || ''
    $('comingSoonCheckbox').checked = false
    $('comingSoonWrap').hidden = true
    $('deleteChapterFromEditorBtn').hidden = false
    $('saveChapterBtn').innerHTML = `${ICONS.check}<span>Actualizar capítulo</span>`
    checkLocalDraft(ch.title, ch.text || '')
  }

  syncComingSoonVisibility()
  updateChapterStats()
  updateAutoLinkRibbon()
  setChapterDirty(false)
  renderChaptersSidebar()
}

function syncEditorPanes() {
  const soon = $('comingSoonCheckbox').checked
  const panes = $('chapterEditorPanes')
  const textarea = $('chapterBodyInput')
  const preview = $('chapterPreviewArea')

  $('comingSoonNotice').hidden = !soon
  $('chapterEditorShell').hidden = soon
  $('editorModeSwitch').style.display = soon ? 'none' : ''

  if (soon) return

  panes.classList.toggle('split', state.editorMode === 'split')
  textarea.hidden = state.editorMode === 'preview'
  preview.hidden = state.editorMode === 'write'

  if (state.editorMode !== 'write') {
    preview.innerHTML = buildPreviewHtml($('chapterTitleInput').value, textarea.value)
  }
}

function syncComingSoonVisibility() {
  syncEditorPanes()
}

function setEditorMode(mode) {
  state.editorMode = mode
  $('editorModeSwitch').querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode)
  })
  syncEditorPanes()
}

function updateChapterStats() {
  const words = countWords($('chapterBodyInput').value)
  const mins = Math.max(1, Math.ceil(words / 210))
  $('chapterStatsHint').textContent = words === 0 ? '0 palabras' : `${words.toLocaleString('es-ES')} palabras · ~${mins} min lectura`
}

function updateAutoLinkRibbon() {
  const ribbon = $('chapterLinkRibbon')
  const book = getCurrentChapterBook()
  if (!book) {
    ribbon.innerHTML = ''
    return
  }

  const links = getLinkLabels()
  const currentLabel = $('chapterTitleInput').value.trim() || 'Este capítulo'
  ribbon.innerHTML = `
    ${ICONS.link}
    <span>Relación automática:</span>
    <span class="link-chip">${escapeHtml(links.prev)}</span>
    ${ICONS.arrowRight}
    <span class="link-current">${escapeHtml(currentLabel)}</span>
    ${ICONS.arrowRight}
    <span class="link-chip">${escapeHtml(links.next)}</span>
  `
}

function wrapSelection(prefix, suffix, placeholder) {
  const ta = $('chapterBodyInput')
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const selected = ta.value.slice(start, end) || placeholder
  const next = `${ta.value.slice(0, start)}${prefix}${selected}${suffix}${ta.value.slice(end)}`
  ta.value = next
  ta.focus()
  ta.setSelectionRange(start + prefix.length, start + prefix.length + selected.length)
  setChapterDirty(true)
  saveLocalDraft()
  updateChapterStats()
  syncEditorPanes()
}

function insertSceneBreak() {
  const ta = $('chapterBodyInput')
  const start = ta.selectionStart
  const before = ta.value.slice(0, start).replace(/\s+$/, '')
  const after = ta.value.slice(ta.selectionEnd).replace(/^\s+/, '')
  ta.value = `${before ? `${before}\n\n` : ''}***\n\n${after}`
  ta.focus()
  setChapterDirty(true)
  saveLocalDraft()
  updateChapterStats()
  syncEditorPanes()
}

function normalizeChapterFormatting() {
  const ta = $('chapterBodyInput')
  const cleaned = ta.value
    .replace(/\r\n/g, '\n')
    .replace(/\t+/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, '').replace(/\s{2,}/g, ' ').trimStart())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  ta.value = cleaned
  setChapterDirty(true)
  saveLocalDraft()
  updateChapterStats()
  syncEditorPanes()
  showToast('Párrafos y espacios normalizados')
}

function loadTextFileIntoEditor(file) {
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    const content = String(reader.result || '').replace(/\r\n/g, '\n').trim()
    $('chapterBodyInput').value = content
    if (!$('chapterTitleInput').value.trim()) {
      $('chapterTitleInput').value = file.name.replace(/\.(txt|md)$/i, '').replace(/[_-]+/g, ' ')
    }
    if ($('comingSoonCheckbox').checked) {
      $('comingSoonCheckbox').checked = false
      syncEditorPanes()
    }
    setChapterDirty(true)
    saveLocalDraft()
    updateChapterStats()
    updateAutoLinkRibbon()
    syncEditorPanes()
    showToast(`Texto importado desde ${file.name}`)
  }
  reader.readAsText(file)
}

async function submitChapterForm(e) {
  if (e) e.preventDefault()
  const book = getCurrentChapterBook()
  if (!book) {
    showToast('Selecciona una obra primero', 'error')
    return
  }

  const title = $('chapterTitleInput').value.trim()
  const comingSoon = $('comingSoonCheckbox').checked
  const text = $('chapterBodyInput').value

  if (!comingSoon && !text.trim()) {
    showToast('Escribe o pega el texto del capítulo antes de publicarlo', 'error')
    return
  }

  const btn = $('saveChapterBtn')
  btn.disabled = true
  try {
    const res = await api('/api/chapters', 'POST', {
      bookFile: book.fileName,
      chapterId: state.selectedChapterId || undefined,
      replaceComingSoonIndex: state.selectedComingSoonIndex ?? undefined,
      title,
      text,
      comingSoon,
    })
    clearLocalDraft()
    applyLibrary(res.library)
    const refreshedBook = getCurrentChapterBook()
    if (res.chapterId) {
      const idx = refreshedBook?.chapters.findIndex((c) => c.id === res.chapterId) ?? -1
      if (idx >= 0) loadChapterIntoEditor(idx)
    } else {
      resetChapterForm()
    }
    showToast(comingSoon ? 'Espacio Próximamente guardado' : 'Capítulo guardado y enlaces actualizados')
  } catch (err) {
    showToast(err.message, 'error')
  } finally {
    btn.disabled = false
  }
}

async function promptDeleteChapter(bookFile, ch, idx) {
  const isSoon = Boolean(ch.comingSoon)
  const { confirmed } = await openConfirmModal({
    title: 'Borrar capítulo',
    message: `¿Eliminar <strong>${escapeHtml(ch.title)}</strong> de <code>${escapeHtml(bookFile)}</code>? Se quitará del índice${isSoon ? '' : ', se borrará su JSON y se actualizarán automáticamente los enlaces Anterior y Siguiente de los capítulos vecinos'}.`,
    confirmLabel: 'Borrar capítulo',
  })
  if (!confirmed) return

  try {
    const res = await api('/api/chapters', 'DELETE', {
      bookFile,
      chapterId: isSoon ? '' : ch.id,
      comingSoonIndex: isSoon ? idx : undefined,
    })
    clearLocalDraft()
    applyLibrary(res.library)
    if (state.selectedChapterId === ch.id || state.selectedComingSoonIndex === idx) {
      resetChapterForm()
    }
    showToast('Capítulo eliminado y enlaces actualizados')
  } catch (err) {
    showToast(err.message, 'error')
  }
}

// ==========================================
// TAB 3: BIBLIOTECA Y BORRADO SEGURO
// ==========================================
function renderLibraryExplorer() {
  const lib = state.library
  if (!lib) return

  const totalChapters = lib.books.reduce((sum, b) => sum + b.chapters.filter((c) => !c.comingSoon).length, 0)
  const totalWords = lib.books.reduce(
    (sum, b) => sum + b.chapters.reduce((cs, c) => cs + (c.words || 0), 0),
    0,
  )
  const brokenTotal = lib.books.reduce((sum, b) => sum + (b.brokenLinksCount || 0), 0)
  const orphanTotal = lib.orphanChapters.length + lib.unusedCovers.length

  $('libraryMetrics').innerHTML = `
    <div class="metric-box">
      <div class="metric-label">Obras</div>
      <div class="metric-value">${lib.books.length}</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Capítulos publicados</div>
      <div class="metric-value">${totalChapters}</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Palabras totales</div>
      <div class="metric-value">${totalWords.toLocaleString('es-ES')}</div>
    </div>
    <div class="metric-box">
      <div class="metric-label">Integridad de enlaces</div>
      <div class="metric-value" style="color:${brokenTotal > 0 ? 'var(--status-paused)' : 'var(--status-progress)'};font-size:17px;">
        ${brokenTotal > 0 ? `${brokenTotal} por reparar` : 'Todo enlazado'}
      </div>
    </div>
  `

  const q = state.librarySearch.trim().toLowerCase()
  const filteredBooks = lib.books.filter((book) => {
    if (state.libraryCategory !== 'all' && book.category !== state.libraryCategory) return false
    if (!q) return true
    if (book.title.toLowerCase().includes(q) || book.fileName.toLowerCase().includes(q)) return true
    return book.chapters.some((c) => c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))
  })

  $('libraryCards').innerHTML = filteredBooks
    .map((book) => {
      const st = statusMeta(book.status)
      const cover = book.coverSrc ? `/${escapeHtml(book.coverSrc)}` : '/logo.png'
      const pubCount = book.chapters.filter((c) => !c.comingSoon).length
      const words = book.chapters.reduce((sum, c) => sum + (c.words || 0), 0)
      const collapsed = state.collapsedBooks.has(book.fileName)
      const linkBadge =
        book.brokenLinksCount > 0
          ? `<button type="button" class="btn btn-secondary btn-sm" style="color:var(--status-paused);border-color:rgba(247,181,99,0.35);" data-relink-book="${escapeHtml(book.fileName)}">${ICONS.alert}<span>Reparar enlaces (${book.brokenLinksCount})</span></button>`
          : `<span class="status-pill ok">Enlaces OK</span>`

      const chaptersHtml = book.chapters.length
        ? book.chapters
            .map((ch, idx) => {
              const num = String(idx + 1).padStart(2, '0')
              const idCol = ch.comingSoon ? 'Próximamente' : `${ch.id}.json`
              const wordsCol = ch.comingSoon ? '-' : `${ch.words.toLocaleString('es-ES')} pal.`
              const warnIcon = !ch.comingSoon && ch.linksOk === false ? `<span style="color:var(--status-paused);margin-left:6px;" title="Enlace desincronizado">${ICONS.alert}</span>` : ''
              return `
                <div class="lib-chapter-row">
                  <span class="chapter-num">${num}</span>
                  <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:center;">
                    <span>${escapeHtml(cleanChapterDisplayTitle(ch.title, ch.comingSoon))}</span>
                    ${warnIcon}
                  </div>
                  <span class="mono-hint">${escapeHtml(idCol)}</span>
                  <span class="mono-hint words-col">${wordsCol}</span>
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="btn-icon" data-edit-ch-book="${escapeHtml(book.fileName)}" data-edit-ch-idx="${idx}" title="Abrir en editor">${ICONS.edit}</button>
                    <button type="button" class="btn-icon danger" data-del-ch-book="${escapeHtml(book.fileName)}" data-del-ch-idx="${idx}" title="Borrar capítulo">${ICONS.trash}</button>
                  </div>
                </div>
              `
            })
            .join('')
        : '<div style="padding:14px 18px;font-size:12px;color:var(--text-muted);">Sin capítulos registrados.</div>'

      return `
        <article class="lib-book-card">
          <div class="lib-book-head">
            <div class="lib-book-id">
              <img class="list-thumb" src="${cover}" alt="">
              <div style="min-width:0;">
                <h3 class="lib-book-title">${escapeHtml(book.title)}</h3>
                <div class="lib-book-meta">
                  <span class="status-pill ${st.cls}"><span class="status-dot"></span>${escapeHtml(st.label)}</span>
                  <span>${escapeHtml(categoryLabel(book.category))}</span>
                  <span>&middot;</span>
                  <span>${pubCount} cap.</span>
                  <span>&middot;</span>
                  <span>${words.toLocaleString('es-ES')} pal.</span>
                  <span class="mono-hint">(${escapeHtml(book.fileName)})</span>
                </div>
              </div>
            </div>
            <div class="lib-book-actions">
              ${linkBadge}
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-collapse="${escapeHtml(book.fileName)}">${collapsed ? 'Ver capítulos' : 'Ocultar'}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-book="${escapeHtml(book.fileName)}">${ICONS.edit}<span>Editar</span></button>
              <button type="button" class="btn btn-danger btn-sm" data-del-book="${escapeHtml(book.fileName)}" data-del-book-title="${escapeHtml(book.title)}" data-del-book-cover="${escapeHtml(book.coverSrc)}">${ICONS.trash}<span>Borrar</span></button>
            </div>
          </div>
          <div class="lib-chapters" ${collapsed ? 'hidden' : ''}>${chaptersHtml}</div>
        </article>
      `
    })
    .join('')

  const orphanSec = $('orphanSection')
  if (orphanTotal === 0) {
    orphanSec.hidden = true
    orphanSec.innerHTML = ''
  } else {
    orphanSec.hidden = false
    const rows = [
      ...lib.orphanChapters.map(
        (o) => `
          <div class="orphan-row">
            <div>
              <strong>${escapeHtml(o.title)}</strong>
              <span class="mono-hint" style="margin-left:8px;">${escapeHtml(o.path)} (${o.words} pal.)</span>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-del-orphan="${escapeHtml(o.path)}">${ICONS.trash}<span>Eliminar</span></button>
          </div>
        `,
      ),
      ...lib.unusedCovers.map(
        (c) => `
          <div class="orphan-row">
            <div>
              <strong>Portada sin uso</strong>
              <span class="mono-hint" style="margin-left:8px;">${escapeHtml(c)}</span>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-del-orphan="${escapeHtml(c)}">${ICONS.trash}<span>Eliminar</span></button>
          </div>
        `,
      ),
    ].join('')
    orphanSec.innerHTML = `
      <div>
        <h3 style="margin:0;font-size:15px;">Archivos huérfanos o sin uso</h3>
        <p class="panel-subtitle">Capítulos o portadas que no están referenciados en ninguna obra activa.</p>
      </div>
      <div class="orphan-list">${rows}</div>
    `
  }

  bindExplorerEvents()
}

function bindExplorerEvents() {
  document.querySelectorAll('[data-toggle-collapse]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = btn.dataset.toggleCollapse
      if (state.collapsedBooks.has(f)) state.collapsedBooks.delete(f)
      else state.collapsedBooks.add(f)
      renderLibraryExplorer()
    })
  })

  document.querySelectorAll('[data-relink-book]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api('/api/books/relink', 'POST', { bookFile: btn.dataset.relinkBook })
        applyLibrary(res.library)
        showToast('Enlaces Anterior / Siguiente reparados')
      } catch (err) {
        showToast(err.message, 'error')
      }
    })
  })

  document.querySelectorAll('[data-edit-book]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      loadBookIntoForm(btn.dataset.editBook)
      await switchTab('books')
    })
  })

  document.querySelectorAll('[data-edit-ch-book]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.chapterBookFile = btn.dataset.editChBook
      renderChapterBookPicker()
      loadChapterIntoEditor(Number(btn.dataset.editChIdx))
      await switchTab('chapters')
    })
  })

  document.querySelectorAll('[data-del-ch-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.library?.books.find((b) => b.fileName === btn.dataset.delChBook)
      const idx = Number(btn.dataset.delChIdx)
      const ch = book?.chapters[idx]
      if (book && ch) promptDeleteChapter(book.fileName, ch, idx)
    })
  })

  document.querySelectorAll('[data-del-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      promptDeleteBook(btn.dataset.delBook, btn.dataset.delBookTitle, btn.dataset.delBookCover)
    })
  })

  document.querySelectorAll('[data-del-orphan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const relPath = btn.dataset.delOrphan
      const { confirmed } = await openConfirmModal({
        title: 'Eliminar archivo sin uso',
        message: `¿Borrar permanentemente <code>app/${escapeHtml(relPath)}</code>?`,
        confirmLabel: 'Eliminar',
      })
      if (!confirmed) return

      try {
        const res = await api('/api/orphan', 'DELETE', { relPath })
        applyLibrary(res.library)
        showToast('Archivo eliminado')
      } catch (err) {
        showToast(err.message, 'error')
      }
    })
  })
}

// ==========================================
// TAB 4: PUBLICAR (BUILD GLOBAL + RELEASE)
// ==========================================
function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function updateReleaseAttachSummary() {
  const count = state.selectedArtifacts.size
  $('releaseAttachSummary').textContent =
    count === 0
      ? 'Ningún binario seleccionado (solo se creará el tag y notas).'
      : `${count} archivo(s) seleccionado(s) para adjuntar al Release.`
}

function renderReleaseStatus(st) {
  state.releaseStatus = st
  const vPill = $('appVersionSyncPill')
  vPill.className = `status-pill ${st.version.synced ? 'ok' : 'warn'}`
  vPill.textContent = st.version.synced ? `v${st.version.version} sincronizada` : `v${st.version.version} desfasada`

  if (!$('appVersionInput').matches(':focus')) {
    $('appVersionInput').value = st.version.version
  }

  const tagDefault = `v${st.version.version}`
  if (!$('releaseTagInput').value.trim()) $('releaseTagInput').value = tagDefault
  if (!$('releaseTitleInput').value.trim()) $('releaseTitleInput').value = `GreatBook Library ${tagDefault}`

  $('gitRepoMeta').textContent = `Rama: ${st.branch}${st.repoSlug ? ` · ${st.repoSlug}` : ''}`
  $('lastTagHint').textContent = st.lastTag ? `Último tag: ${st.lastTag}` : 'Sin tags previos'

  const ghPill = $('ghAuthPill')
  if (!st.ghInstalled) {
    ghPill.className = 'status-pill warn'
    ghPill.textContent = 'gh no instalado'
  } else if (st.ghAuthenticated) {
    ghPill.className = 'status-pill ok'
    ghPill.textContent = st.ghAccount ? `gh: ${st.ghAccount}` : 'gh conectado'
  } else {
    ghPill.className = 'status-pill warn'
    ghPill.textContent = 'gh sin sesión'
  }

  $('gitChangesCount').textContent = `${st.changes.length} pendiente(s)`
  $('gitChangesList').innerHTML = st.changes.length
    ? st.changes
        .map(
          (ch) => `
            <div class="git-change-item">
              <span class="git-code">${escapeHtml(ch.code)}</span>
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ch.path)}</span>
            </div>
          `,
        )
        .join('')
    : '<div class="mono-hint" style="padding:8px 4px;">Árbol de trabajo limpio. Puedes etiquetar o lanzar Release sobre el commit actual.</div>'

  const existingNames = new Set(st.artifacts.map((a) => a.fileName))
  for (const prev of [...state.selectedArtifacts]) {
    if (!existingNames.has(prev)) state.selectedArtifacts.delete(prev)
  }
  if (state.selectedArtifacts.size === 0 && st.artifacts.length > 0) {
    for (const a of st.artifacts) state.selectedArtifacts.add(a.fileName)
  }

  const artList = $('detectedArtifactsList')
  artList.innerHTML = st.artifacts.length
    ? st.artifacts
        .map((a) => {
          const checked = state.selectedArtifacts.has(a.fileName) ? 'checked' : ''
          const dateLabel = new Date(a.mtimeIso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
          const badge = a.compatibleWithUpdater
            ? '<span class="status-pill ok">Auto-detectable</span>'
            : '<span class="status-pill">Extra</span>'
          return `
            <label class="artifact-row" style="cursor:pointer;">
              <div class="artifact-left">
                <input type="checkbox" data-art-check="${escapeHtml(a.fileName)}" ${checked}>
                <div class="list-meta">
                  <div class="list-title">${escapeHtml(a.fileName)}</div>
                  <div class="list-sub">${escapeHtml(a.label)} &middot; ${formatBytes(a.sizeBytes)} &middot; ${escapeHtml(dateLabel)}</div>
                </div>
              </div>
              ${badge}
            </label>
          `
        })
        .join('')
    : '<div class="mono-hint" style="margin-top:10px;">No hay builds en la raíz todavía. Ejecuta el Build global o los scripts por plataforma.</div>'

  artList.querySelectorAll('[data-art-check]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const name = cb.dataset.artCheck
      if (cb.checked) state.selectedArtifacts.add(name)
      else state.selectedArtifacts.delete(name)
      updateReleaseAttachSummary()
    })
  })
  updateReleaseAttachSummary()
}

function renderBuildState(b) {
  state.buildState = b
  const pill = $('globalBuildStatePill')
  const mapLabel = {
    idle: ['Inactivo', ''],
    android: ['Compilando Android...', 'warn'],
    linux: ['Compilando Linux...', 'warn'],
    windows: ['Compilando Windows...', 'warn'],
    done: ['Completado', 'ok'],
    error: ['Error en build', 'warn'],
    canceled: ['Cancelado', 'warn'],
  }
  const [label, cls] = mapLabel[b.currentStep] || ['Inactivo', '']
  pill.className = `status-pill ${cls}`
  pill.textContent = label

  $('startGlobalBuildBtn').disabled = b.running
  $('cancelGlobalBuildBtn').hidden = !b.running

  const order = ['android', 'linux', 'windows']
  const stepIdx = order.indexOf(b.currentStep)
  const nodes = [
    ['android', $('stepNodeAndroid'), $('stepStatusAndroid')],
    ['linux', $('stepNodeLinux'), $('stepStatusLinux')],
    ['windows', $('stepNodeWindows'), $('stepStatusWindows')],
  ]
  nodes.forEach(([key, nodeEl, statusEl], idx) => {
    nodeEl.className = 'step-node'
    if (b.currentStep === 'done') {
      nodeEl.classList.add('done')
      statusEl.textContent = 'Listo'
    } else if (b.currentStep === key) {
      nodeEl.classList.add('active')
      statusEl.textContent = 'En curso'
    } else if (stepIdx > idx) {
      nodeEl.classList.add('done')
      statusEl.textContent = 'Listo'
    } else if (b.currentStep === 'error' && stepIdx === idx) {
      nodeEl.classList.add('error')
      statusEl.textContent = 'Error'
    } else {
      statusEl.textContent = '-'
    }
  })

  const logBox = $('buildLogBox')
  if (b.logs && b.logs.length > 0) {
    logBox.hidden = false
    logBox.textContent = b.logs.join('\n')
    logBox.scrollTop = logBox.scrollHeight
  } else {
    logBox.hidden = true
  }
}

async function pollBuildStatus() {
  try {
    const b = await api('/api/release/build-status')
    renderBuildState(b)
    if (b.running) {
      clearTimeout(state.buildPollTimer)
      state.buildPollTimer = setTimeout(pollBuildStatus, 1800)
    } else if (b.currentStep === 'done' || b.currentStep === 'error' || b.currentStep === 'canceled') {
      clearTimeout(state.buildPollTimer)
      state.buildPollTimer = null
      const st = await api('/api/release/status')
      renderReleaseStatus(st)
      if (b.currentStep === 'done') showToast('Compilación global completada')
      else if (b.currentStep === 'error') showToast('El build se detuvo por un error', 'error')
    }
  } catch {
    // ignore transient poll error
  }
}

async function loadReleasePanel() {
  try {
    const [st, b] = await Promise.all([api('/api/release/status'), api('/api/release/build-status')])
    renderReleaseStatus(st)
    renderBuildState(b)
    if (b.running) {
      clearTimeout(state.buildPollTimer)
      state.buildPollTimer = setTimeout(pollBuildStatus, 1500)
    }
  } catch (err) {
    showToast(`No se pudo consultar el estado de publicación: ${err.message}`, 'error')
  }
}

function applyLibrary(library) {
  state.library = library
  $('versionPill').textContent = `v${library.contentVersion || 'local'}`
  renderBooksSidebar()
  renderChapterBookPicker()
  renderChaptersSidebar()
  updateAutoLinkRibbon()
  renderLibraryExplorer()
}

async function init() {
  hydrateIcons()

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab))
  })

  // Book tab events
  $('newBookBtn').addEventListener('click', async () => {
    if (await confirmDiscardIfDirty('book')) resetBookForm()
  })
  $('resetBookBtn').addEventListener('click', resetBookForm)
  $('bookForm').addEventListener('submit', submitBookForm)
  $('bookSidebarSearch').addEventListener('input', (e) => {
    state.bookSearch = e.target.value
    renderBooksSidebar()
  })

  $('bookCategoryGroup').querySelectorAll('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setCategoryPill(btn.dataset.category)
      setBookDirty(true)
    })
  })
  $('bookStatusGroup').querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setStatusPill(btn.dataset.status)
      setBookDirty(true)
    })
  })
  const bookFieldIds = ['bookTitleInput', 'bookGenreInput', 'bookYearInput', 'bookAuthorInput', 'bookPublisherInput', 'bookSynopsisInput']
  bookFieldIds.forEach((id) => {
    $(id).addEventListener('input', () => setBookDirty(true))
  })

  $('goToBookChaptersBtn').addEventListener('click', async () => {
    if (!state.selectedBookFile) return
    if (!(await confirmDiscardIfDirty('book'))) return
    state.chapterBookFile = state.selectedBookFile
    renderChapterBookPicker()
    resetChapterForm()
    state.activeTab = 'chapters'
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'chapters'))
    $('panelBooks').hidden = true
    $('panelChapters').hidden = false
    $('panelLibrary').hidden = true
    $('panelPublish').hidden = true
  })

  $('deleteBookFromFormBtn').addEventListener('click', () => {
    const book = (state.library?.books || []).find((b) => b.fileName === state.selectedBookFile)
    if (book) promptDeleteBook(book.fileName, book.title, book.coverSrc)
  })

  const dropzone = $('coverDropzone')
  $('coverFileInput').addEventListener('change', (e) => handleCoverFile(e.target.files?.[0]))
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault()
    dropzone.classList.add('dragover')
  })
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'))
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault()
    dropzone.classList.remove('dragover')
    handleCoverFile(e.dataTransfer?.files?.[0])
  })

  document.addEventListener('paste', (e) => {
    if (state.activeTab !== 'books') return
    const items = [...(e.clipboardData?.items || [])]
    const imgItem = items.find((i) => i.type.startsWith('image/'))
    if (imgItem) handleCoverFile(imgItem.getAsFile())
  })

  // Chapter tab & custom picker events
  $('chapterBookTrigger').addEventListener('click', (e) => {
    e.stopPropagation()
    toggleBookPicker()
  })
  document.addEventListener('click', (e) => {
    if (!$('chapterBookPicker').contains(e.target)) closeBookPicker()
  })

  $('newChapterBtn').addEventListener('click', async () => {
    if (await confirmDiscardIfDirty('chapter')) resetChapterForm()
  })
  $('chapterForm').addEventListener('submit', submitChapterForm)
  $('comingSoonCheckbox').addEventListener('change', () => {
    setChapterDirty(true)
    syncComingSoonVisibility()
  })
  $('chapterTitleInput').addEventListener('input', () => {
    setChapterDirty(true)
    saveLocalDraft()
    updateAutoLinkRibbon()
    syncEditorPanes()
  })
  $('chapterBodyInput').addEventListener('input', () => {
    setChapterDirty(true)
    saveLocalDraft()
    updateChapterStats()
    syncEditorPanes()
  })

  $('editorModeSwitch').querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => setEditorMode(btn.dataset.mode))
  })

  $('fmtBoldBtn').addEventListener('click', () => wrapSelection('**', '**', 'texto en negrita'))
  $('fmtItalicBtn').addEventListener('click', () => wrapSelection('*', '*', 'texto en cursiva'))
  $('fmtBreakBtn').addEventListener('click', insertSceneBreak)
  $('fmtCleanBtn').addEventListener('click', normalizeChapterFormatting)
  $('importTxtInput').addEventListener('change', (e) => {
    loadTextFileIntoEditor(e.target.files?.[0])
    e.target.value = ''
  })

  const editorShell = $('chapterEditorShell')
  editorShell.addEventListener('dragover', (e) => {
    e.preventDefault()
    editorShell.classList.add('dragover')
  })
  editorShell.addEventListener('dragleave', () => editorShell.classList.remove('dragover'))
  editorShell.addEventListener('drop', (e) => {
    e.preventDefault()
    editorShell.classList.remove('dragover')
    const file = e.dataTransfer?.files?.[0]
    if (file && /\.(txt|md)$/i.test(file.name)) loadTextFileIntoEditor(file)
  })

  $('applyLocalDraftBtn').addEventListener('click', () => {
    if (!state.pendingLocalDraft) return
    $('chapterTitleInput').value = state.pendingLocalDraft.title || ''
    $('chapterBodyInput').value = state.pendingLocalDraft.text || ''
    $('draftRestoreBanner').hidden = true
    setChapterDirty(true)
    updateChapterStats()
    updateAutoLinkRibbon()
    syncEditorPanes()
    showToast('Borrador restaurado')
  })
  $('discardLocalDraftBtn').addEventListener('click', () => {
    clearLocalDraft()
    showToast('Borrador local descartado')
  })

  $('deleteChapterFromEditorBtn').addEventListener('click', () => {
    const book = getCurrentChapterBook()
    if (!book) return
    let idx = -1
    if (state.selectedChapterId) idx = book.chapters.findIndex((c) => c.id === state.selectedChapterId)
    else if (typeof state.selectedComingSoonIndex === 'number') idx = state.selectedComingSoonIndex
    if (idx >= 0) promptDeleteChapter(book.fileName, book.chapters[idx], idx)
  })

  // Library tab events
  $('librarySearchInput').addEventListener('input', (e) => {
    state.librarySearch = e.target.value
    renderLibraryExplorer()
  })
  $('libraryCategoryFilter').querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libraryCategory = btn.dataset.cat
      $('libraryCategoryFilter').querySelectorAll('[data-cat]').forEach((b) => {
        b.classList.toggle('active', b === btn)
      })
      renderLibraryExplorer()
    })
  })

  $('syncAllBtn').addEventListener('click', async () => {
    const btn = $('syncAllBtn')
    btn.disabled = true
    try {
      const res = await api('/api/sync', 'POST')
      applyLibrary(res.library)
      showToast(`Sincronizado (${res.version})`)
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      btn.disabled = false
    }
  })

  // Publicar tab events
  $('refreshReleaseBtn').addEventListener('click', () => loadReleasePanel())

  $('bumpVersionBtn').addEventListener('click', async () => {
    const next = $('appVersionInput').value.trim()
    if (!next) return
    const btn = $('bumpVersionBtn')
    btn.disabled = true
    try {
      const res = await api('/api/release/version', 'POST', { version: next })
      $('releaseTagInput').value = `v${res.version.version}`
      $('releaseTitleInput').value = `GreatBook Library v${res.version.version}`
      renderReleaseStatus(res.status)
      showToast(`Versión actualizada a v${res.version.version}`)
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      btn.disabled = false
    }
  })

  $('startGlobalBuildBtn').addEventListener('click', async () => {
    const skipAndroid = !$('buildOptAndroid').checked
    const skipLinux = !$('buildOptLinux').checked
    const skipWindows = !$('buildOptWindows').checked
    if (skipAndroid && skipLinux && skipWindows) {
      showToast('Selecciona al menos una plataforma para compilar', 'error')
      return
    }
    try {
      const b = await api('/api/release/build', 'POST', { skipAndroid, skipLinux, skipWindows })
      renderBuildState(b)
      clearTimeout(state.buildPollTimer)
      state.buildPollTimer = setTimeout(pollBuildStatus, 1200)
      showToast('Build global iniciado')
    } catch (err) {
      showToast(err.message, 'error')
    }
  })

  $('cancelGlobalBuildBtn').addEventListener('click', async () => {
    try {
      const b = await api('/api/release/build/cancel', 'POST')
      renderBuildState(b)
      showToast('Compilación detenida')
    } catch (err) {
      showToast(err.message, 'error')
    }
  })

  $('pubReleaseCheck').addEventListener('change', (e) => {
    $('githubReleaseOptions').hidden = !e.target.checked
  })

  $('publishForm').addEventListener('submit', async (e) => {
    e.preventDefault()
    const st = state.releaseStatus
    const hasChanges = Boolean(st?.changes?.length)
    const commitMessage = $('commitMessageInput').value.trim()
    const push = $('pubPushCheck').checked
    const createGithubRelease = $('pubReleaseCheck').checked
    const tagName = $('releaseTagInput').value.trim()
    const releaseTitle = $('releaseTitleInput').value.trim()
    const releaseNotes = $('releaseNotesInput').value.trim()
    const attachFiles = [...state.selectedArtifacts]

    if (hasChanges && !commitMessage) {
      showToast('Escribe un mensaje de commit antes de continuar', 'error')
      return
    }
    if (!hasChanges && !push && !createGithubRelease) {
      showToast('No hay cambios pendientes ni release seleccionado', 'error')
      return
    }

    const summaryParts = []
    if (hasChanges) summaryParts.push(`Commit: <strong>${escapeHtml(commitMessage)}</strong>`)
    if (push || createGithubRelease) summaryParts.push('Push a <code>origin</code>')
    if (createGithubRelease) {
      summaryParts.push(`Tag + Release <strong>${escapeHtml(tagName || 'automático')}</strong> con ${attachFiles.length} archivo(s)`)
    }

    const { confirmed } = await openConfirmModal({
      title: 'Confirmar publicación',
      message: `Se ejecutarán las siguientes acciones:<br><br>${summaryParts.join('<br>')}`,
      confirmLabel: createGithubRelease ? 'Publicar Release' : 'Confirmar y subir',
      danger: false,
    })
    if (!confirmed) return

    const btn = $('runPublishBtn')
    btn.disabled = true
    $('publishResultBox').hidden = true
    try {
      const res = await api('/api/release/publish', 'POST', {
        commitMessage,
        push,
        createTag: createGithubRelease,
        tagName,
        createGithubRelease,
        releaseTitle,
        releaseNotes,
        attachFiles,
      })
      renderReleaseStatus(res.status)
      if (res.committed) $('commitMessageInput').value = ''
      const box = $('publishResultBox')
      if (res.releaseUrl) {
        box.innerHTML = `<span>Release publicado correctamente.</span><a href="${escapeHtml(res.releaseUrl)}" target="_blank" rel="noopener">${escapeHtml(res.releaseUrl)}</a>`
        box.hidden = false
      } else if (res.output?.length) {
        box.innerHTML = `<span>${escapeHtml(res.output.join(' '))}</span>`
        box.hidden = false
      }
      showToast(res.releaseUrl ? 'Release publicado en GitHub' : 'Cambios publicados correctamente')
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      btn.disabled = false
    }
  })

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeBookPicker()

    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (state.activeTab === 'books') submitBookForm()
      else if (state.activeTab === 'chapters') submitChapterForm()
    }
    if (state.activeTab === 'chapters' && document.activeElement === $('chapterBodyInput')) {
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        wrapSelection('**', '**', 'texto en negrita')
      } else if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault()
        wrapSelection('*', '*', 'texto en cursiva')
      }
    }
  })

  try {
    const library = await api('/api/library')
    applyLibrary(library)
    resetBookForm()
    resetChapterForm()
  } catch (err) {
    showToast(`No se pudo cargar la biblioteca: ${err.message}`, 'error')
  }
}

init()

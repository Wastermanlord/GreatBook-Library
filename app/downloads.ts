import { greatbookNative } from './native/greatbookNative'
import type { GithubRelease, ReleaseAsset } from './native/types'

function detectBrowserPlatform(): string {
  const userAgent = navigator.userAgent
  if (/Android/i.test(userAgent)) return 'android'
  if (/Windows/i.test(userAgent)) return 'windows'
  if (/Linux/i.test(userAgent)) return 'linux'
  return ''
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatSizeMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'N/D'
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return 'Reciente'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Reciente'
  return d.toISOString().slice(0, 10)
}

function renderChangelogHtml(markdown?: string): string {
  const raw = (markdown || '').trim()
  if (!raw) return '<p>Correcciones y mejoras generales.</p>'
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let inList = false

  const formatInline = (line: string) =>
    escapeHtml(line)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      if (inList) {
        out.push('</ul>')
        inList = false
      }
      continue
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      if (inList) {
        out.push('</ul>')
        inList = false
      }
      out.push(`<h4>${formatInline(trimmed.replace(/^#{1,3}\s+/, ''))}</h4>`)
    } else if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul>')
        inList = true
      }
      out.push(`<li>${formatInline(trimmed.replace(/^[-*]\s+/, ''))}</li>`)
    } else {
      if (inList) {
        out.push('</ul>')
        inList = false
      }
      out.push(`<p>${formatInline(trimmed)}</p>`)
    }
  }
  if (inList) out.push('</ul>')
  return out.join('')
}

function highlightCard(platform: string, grid: HTMLElement): void {
  grid.querySelectorAll<HTMLElement>('.dl-card').forEach((card) => {
    const badge = card.querySelector<HTMLElement>('.current-badge')
    const selected = card.dataset.platform === platform
    card.classList.toggle('current', selected)
    if (badge) badge.style.display = selected ? 'inline-block' : 'none'
  })
}

async function loadLatestRelease(grid: HTMLElement, versionDisplay: HTMLElement): Promise<void> {
  const release = await greatbookNative.updates.latest()
  if (!release?.tag_name) return

  const version = release.tag_name.replace(/^v/i, '')
  versionDisplay.textContent = release.tag_name
  const linux = greatbookNative.updates.pickAsset(release, 'linux')
  const windows = greatbookNative.updates.pickAsset(release, 'windows')
  const android = greatbookNative.updates.pickAsset(release, 'android')

  grid.querySelectorAll<HTMLElement>('.dl-card').forEach((card) => {
    const button = card.querySelector<HTMLAnchorElement>('.dl-btn')
    if (!button) return
    const platform = card.dataset.platform
    const asset = platform === 'linux' ? linux : platform === 'windows' ? windows : android
    if (!asset) return
    button.href = asset.browser_download_url
    button.textContent = `${platform === 'android' ? 'APK' : platform === 'windows' ? '.exe' : 'AppImage'} • V${version}`
  })
}

function showApkUpdate(event: Event): void {
  const detail = (event as CustomEvent<{ version: string; url: string }>).detail
  if (!detail?.version || !detail.url || !detail.url.startsWith('https://')) return
  const banner = document.createElement('div')
  banner.className = 'apk-update-banner'
  const text = document.createElement('span')
  text.textContent = `Nueva versión v${detail.version} disponible`
  const link = document.createElement('a')
  link.href = 'descargas.html'
  link.textContent = 'Actualizar ahora'
  const close = document.createElement('button')
  close.type = 'button'
  close.setAttribute('aria-label', 'Cerrar')
  close.textContent = '×'
  close.addEventListener('click', () => banner.remove())
  banner.append(text, link, close)
  document.body.appendChild(banner)
}

function renderReleaseAvailableCard(
  container: HTMLElement,
  release: GithubRelease,
  asset: ReleaseAsset,
  targetPlatform: string,
  onResetCheck: () => void,
): void {
  const latestVersion = (release.tag_name || '').replace(/^v/i, '')
  const canInApp = greatbookNative.updates.canInstallInApp(targetPlatform)
  const platformHelp =
    targetPlatform === 'android'
      ? 'Se descargará el APK y se abrirá la confirmación del sistema.'
      : 'Se descargará la nueva versión y se reiniciará la aplicación automáticamente.'

  container.innerHTML = `
    <div class="update-release-card">
      <div class="update-version-box">
        <div class="update-version-label">Actualización disponible</div>
        <div class="update-version-num">GreatBook ${escapeHtml(latestVersion)}</div>
      </div>
      <div class="update-meta-grid">
        <div class="update-meta-tile">
          <span>Tamaño</span>
          <strong>${escapeHtml(formatSizeMb(asset.size))}</strong>
        </div>
        <div class="update-meta-tile">
          <span>Fecha</span>
          <strong>${escapeHtml(formatReleaseDate(release.published_at))}</strong>
        </div>
      </div>
      <div class="update-changelog">
        <h4>Registro de cambios</h4>
        ${renderChangelogHtml(release.body)}
      </div>
      <p class="status-sub">${escapeHtml(platformHelp)}</p>
      <div class="update-progress-wrap" data-progress-wrap style="display:none;">
        <div class="update-progress-track">
          <div class="update-progress-fill" data-progress-fill></div>
        </div>
        <div class="update-progress-meta">
          <span data-progress-msg>Preparando descarga...</span>
          <span data-progress-pct>0%</span>
        </div>
      </div>
      <div class="native-update-actions" style="margin-top:4px;">
        ${
          canInApp
            ? '<button class="btn update-action" type="button" data-install-now>Instalar actualización</button>'
            : `<a class="btn update-action" href="${escapeHtml(asset.browser_download_url)}" target="_blank" rel="noopener">Descargar v${escapeHtml(latestVersion)}</a>`
        }
        <button class="btn update-action" type="button" data-update-content style="background:rgba(128,128,128,0.18);color:var(--text-primary);">Actualizar capítulos</button>
      </div>
      <p class="status-text" data-content-status style="display:none;font-size:0.85rem;text-align:center;"></p>
    </div>
  `

  const installBtn = container.querySelector<HTMLButtonElement>('[data-install-now]')
  const progressWrap = container.querySelector<HTMLElement>('[data-progress-wrap]')
  const progressFill = container.querySelector<HTMLElement>('[data-progress-fill]')
  const progressMsg = container.querySelector<HTMLElement>('[data-progress-msg]')
  const progressPct = container.querySelector<HTMLElement>('[data-progress-pct]')
  const contentBtn = container.querySelector<HTMLButtonElement>('[data-update-content]')
  const contentStatus = container.querySelector<HTMLElement>('[data-content-status]')

  let cleanupListener: (() => void) | null = null

  installBtn?.addEventListener('click', async () => {
    if (!progressWrap || !progressFill || !progressMsg || !progressPct) return
    installBtn.disabled = true
    installBtn.textContent = 'Descargando...'
    progressWrap.style.display = 'flex'
    progressFill.style.width = '4%'
    progressMsg.textContent = 'Conectando con GitHub...'
    progressPct.textContent = '0%'

    try {
      cleanupListener?.()
      cleanupListener = await greatbookNative.updates.install(asset, targetPlatform, (ev) => {
        if (ev.stage === 'downloading') {
          const pct = Math.max(0, Math.min(99, ev.percent || 0))
          progressFill.style.width = `${pct}%`
          progressPct.textContent = `${pct}%`
          const loaded = formatSizeMb(ev.downloaded)
          const total = ev.total > 0 ? ` / ${formatSizeMb(ev.total)}` : ''
          progressMsg.textContent = `Descargando (${loaded}${total})`
        } else if (ev.stage === 'installing') {
          progressFill.style.width = '100%'
          progressPct.textContent = '100%'
          progressMsg.textContent = ev.message
          installBtn.textContent = targetPlatform === 'android' ? 'Instalador abierto' : 'Reiniciando...'
        } else if (ev.stage === 'permission') {
          progressFill.style.width = '100%'
          progressPct.textContent = '100%'
          progressMsg.textContent = ev.message
          installBtn.disabled = false
          installBtn.textContent = 'Reintentar instalación'
        } else if (ev.stage === 'error') {
          progressMsg.textContent = ev.message || 'Error al actualizar.'
          installBtn.disabled = false
          installBtn.textContent = 'Reintentar instalación'
        }
      })
    } catch (err) {
      progressMsg.textContent = err instanceof Error ? err.message : 'No se pudo iniciar la actualización.'
      installBtn.disabled = false
      installBtn.textContent = 'Reintentar instalación'
    }
  })

  contentBtn?.addEventListener('click', async () => {
    if (!contentBtn || !contentStatus) return
    contentBtn.disabled = true
    contentStatus.style.display = 'block'
    contentStatus.textContent = 'Comprobando capítulos nuevos...'
    try {
      const changed = await greatbookNative.content.update((done, total) => {
        contentStatus.textContent = total > 0 ? `Actualizando capítulos (${done}/${total})...` : 'Sincronizando...'
      })
      contentStatus.textContent = changed ? 'Contenido actualizado correctamente.' : 'Ya tienes los capítulos más recientes.'
      if (changed) window.dispatchEvent(new CustomEvent('content-updated'))
    } catch {
      contentStatus.textContent = 'No se pudo actualizar el contenido. Revisa tu conexión.'
    } finally {
      contentBtn.disabled = false
    }
  })

  if (!asset.browser_download_url) onResetCheck()
}

function renderNativePanel(updateBox: HTMLElement, statusArea: HTMLElement): void {
  updateBox.style.display = ''
  statusArea.innerHTML = `
    <div class="native-update-card">
      <p class="status-text" data-update-message>Buscando actualizaciones...</p>
      <p class="status-sub" data-update-sub>Comprobando la última versión y el catálogo en GitHub.</p>
      <div class="native-update-actions" data-native-actions>
        <button class="btn update-action" type="button" data-check-update>Buscar actualización</button>
        <button class="btn update-action" type="button" data-update-content>Actualizar capítulos</button>
      </div>
    </div>`

  const checkForUpdates = async (manual = false) => {
    const message = statusArea.querySelector<HTMLElement>('[data-update-message]')
    const checkButton = statusArea.querySelector<HTMLButtonElement>('[data-check-update]')
    if (message) message.textContent = 'Buscando actualización...'
    if (checkButton) checkButton.disabled = true

    try {
      const [info, release] = await Promise.all([
        greatbookNative.getAppInfo(),
        greatbookNative.updates.latest(),
      ])
      const current = info.version.replace(/^v/i, '')
      const latest = release?.tag_name?.replace(/^v/i, '')
      const asset = greatbookNative.updates.pickAsset(release, info.platform)

      if (latest && latest !== current && release && asset) {
        renderReleaseAvailableCard(statusArea, release, asset, info.platform, () => void checkForUpdates(false))
        return
      }

      if (message) {
        message.textContent = `Tienes la versión más reciente (v${current}).`
      }
    } catch {
      if (message && manual) {
        message.textContent = 'No se pudo comprobar la actualización. Revisa tu conexión.'
      } else if (message) {
        message.textContent = 'Comprueba si hay una versión nueva de GreatBook.'
      }
    } finally {
      if (checkButton?.isConnected) checkButton.disabled = false
    }
  }

  const bindBaseButtons = () => {
    const checkButton = statusArea.querySelector<HTMLButtonElement>('[data-check-update]')
    const contentButton = statusArea.querySelector<HTMLButtonElement>('[data-update-content]')
    const message = statusArea.querySelector<HTMLElement>('[data-update-message]')

    checkButton?.addEventListener('click', () => void checkForUpdates(true))

    contentButton?.addEventListener('click', async () => {
      if (!message || !contentButton) return
      contentButton.disabled = true
      message.textContent = 'Comprobando capítulos nuevos...'
      try {
        const changed = await greatbookNative.content.update((done, total) => {
          message.textContent = total > 0 ? `Actualizando capítulos (${done}/${total})...` : 'Sincronizando...'
        })
        message.textContent = changed ? 'Contenido actualizado correctamente.' : 'Ya tienes el contenido más reciente.'
        if (changed) window.dispatchEvent(new CustomEvent('content-updated'))
      } catch {
        message.textContent = 'No se pudo actualizar el contenido. Intenta de nuevo.'
      } finally {
        contentButton.disabled = false
      }
    })
  }

  bindBaseButtons()
  void checkForUpdates(false)
}

function setupDownloads(): void {
  const grid = document.getElementById('downloadsGrid')
  const versionDisplay = document.getElementById('versionDisplay')
  const platformDisplay = document.getElementById('platformDisplay')
  const versionChip = document.getElementById('versionChip')
  const updateBox = document.getElementById('updateBox')
  if (!grid || !versionDisplay || !platformDisplay || !versionChip || !updateBox) return

  if (greatbookNative.isTauri) {
    document.title = 'GreatBook Library - Actualizaciones'
    const title = document.querySelector<HTMLElement>('.page-section h2')
    const subtitle = document.querySelector<HTMLElement>('.page-section .sub')
    title && (title.textContent = 'Actualizaciones')
    subtitle && (subtitle.textContent = 'Gestiona la aplicación y los capítulos desde aquí')
    grid.style.display = 'none'
    platformDisplay.textContent = ''
    renderNativePanel(updateBox, document.getElementById('statusArea') || updateBox)
    void greatbookNative.getAppInfo().then((info) => {
      versionDisplay.textContent = `v${info.version}`
    }).catch(() => {})
    return
  }

  const detected = detectBrowserPlatform()
  const names: Record<string, string> = { linux: 'Linux', windows: 'Windows', android: 'Android' }
  platformDisplay.textContent = detected ? `Detectamos ${names[detected] || detected}` : ''
  highlightCard(detected, grid)
  void loadLatestRelease(grid, versionDisplay).catch(() => {})
  window.addEventListener('apk-update-available', showApkUpdate)

  versionChip.style.display = 'none'
  updateBox.style.display = 'none'
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupDownloads, { once: true })
} else {
  setupDownloads()
}

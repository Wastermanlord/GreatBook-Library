import { greatbookNative } from './native/greatbookNative'

interface ReleaseAsset {
  name: string
  browser_download_url: string
}

interface GithubRelease {
  tag_name?: string
  assets?: ReleaseAsset[]
}

function detectBrowserPlatform(): string {
  const userAgent = navigator.userAgent
  if (/Android/i.test(userAgent)) return 'android'
  if (/Windows/i.test(userAgent)) return 'windows'
  if (/Linux/i.test(userAgent)) return 'linux'
  return ''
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
  const assets = release.assets || []
  const linux = assets.find((asset) => asset.name.includes('AppImage'))
  const windows = assets.find((asset) => asset.name.endsWith('.exe') && asset.name.includes('Portable'))
  const android = assets.find((asset) => asset.name.endsWith('.apk'))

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
}

function renderNativePanel(updateBox: HTMLElement, statusArea: HTMLElement): void {
  updateBox.style.display = ''
  statusArea.innerHTML = `
    <div class="native-update-card">
      <p class="status-text" data-update-message>Comprueba si hay una versión nueva de GreatBook.</p>
      <p class="status-sub">Las actualizaciones de Android se descargan y se confirman desde el sistema.</p>
      <div class="native-update-actions">
        <button class="btn update-action" type="button" data-check-update>Buscar actualización</button>
        <button class="btn update-action" type="button" data-update-content>Actualizar contenido</button>
      </div>
    </div>`

  const message = statusArea.querySelector<HTMLElement>('[data-update-message]')
  const checkButton = statusArea.querySelector<HTMLButtonElement>('[data-check-update]')
  const contentButton = statusArea.querySelector<HTMLButtonElement>('[data-update-content]')

  checkButton?.addEventListener('click', async () => {
    if (!message || !checkButton) return
    checkButton.disabled = true
    message.textContent = 'Buscando actualización...'
    try {
      const [info, release] = await Promise.all([
        greatbookNative.getAppInfo(),
        greatbookNative.updates.latest(),
      ])
      const current = info.version.replace(/^v/i, '')
      const latest = release?.tag_name?.replace(/^v/i, '')
      const apk = release?.assets?.find((asset) => asset.name.endsWith('.apk'))
      if (!latest || latest === current || !apk) {
        message.textContent = `Tienes la versión más reciente (v${current}).`
      } else {
        message.textContent = `Hay una nueva versión disponible: v${latest}.`
        const link = document.createElement('a')
        link.className = 'btn update-action'
        link.href = apk.browser_download_url
        link.target = '_blank'
        link.rel = 'noopener'
        link.textContent = 'Descargar APK'
        checkButton.replaceWith(link)
      }
    } catch {
      message.textContent = 'No se pudo comprobar la actualización. Revisa tu conexión.'
    } finally {
      if (checkButton.isConnected) checkButton.disabled = false
    }
  })

  contentButton?.addEventListener('click', async () => {
    if (!message || !contentButton) return
    contentButton.disabled = true
    message.textContent = 'Actualizando contenido...'
    try {
      const changed = await greatbookNative.content.update()
      message.textContent = changed ? 'Contenido actualizado correctamente.' : 'Ya tienes el contenido más reciente.'
      if (changed) window.dispatchEvent(new CustomEvent('content-updated'))
    } catch {
      message.textContent = 'No se pudo actualizar el contenido. Intenta de nuevo.'
    } finally {
      contentButton.disabled = false
    }
  })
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
    subtitle && (subtitle.textContent = 'Gestiona la aplicación y su contenido desde aquí')
    grid.style.display = 'none'
    platformDisplay.textContent = ''
    renderNativePanel(updateBox, document.getElementById('statusArea') || updateBox)
    void greatbookNative.getAppInfo().then((info) => {
      versionDisplay.textContent = `v${info.version}`
    }).catch(() => {})
    window.addEventListener('apk-update-available', showApkUpdate)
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

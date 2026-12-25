// Comprobación de APK para Android. La actualización de contenido web la gestiona el Service Worker.
// La persistencia nativa se implementará como comando Rust/Tauri cuando se active el caché local.

import { greatbookNative } from './native/greatbookNative'

const isAndroid = greatbookNative.platform.isAndroid
const isTauri = greatbookNative.platform.isTauri

async function checkApkUpdate(): Promise<void> {
  if (!isAndroid && !isTauri) return

  try {
    const appInfo = await greatbookNative.getAppInfo()
    const currentVersion = appInfo?.version || '1.1.0'
    const release = await greatbookNative.updates.latest()
    if (!release) return
    const latestVersion = release.tag_name?.replace(/^v/i, '')
    if (!latestVersion || latestVersion === currentVersion) return

    const apkAsset = release.assets?.find((asset) => asset.name.endsWith('.apk'))
    if (!apkAsset) return

    const detail = { version: latestVersion, url: apkAsset.browser_download_url }
    window.dispatchEvent(new CustomEvent('apk-update-available', { detail }))
  } catch {
    // Una comprobación fallida no debe impedir la lectura de la biblioteca.
  }
}

void checkApkUpdate()

// Comprobación de actualizaciones para apps nativas (Android, Windows y Linux).

import { greatbookNative } from './native/greatbookNative'

async function checkAppUpdate(): Promise<void> {
  if (!greatbookNative.isTauri) return

  try {
    const appInfo = await greatbookNative.getAppInfo()
    const currentVersion = (appInfo?.version || '1.2.0').replace(/^v/i, '')
    const release = await greatbookNative.updates.latest()
    const latestVersion = release?.tag_name?.replace(/^v/i, '')
    if (!latestVersion || latestVersion === currentVersion) return

    const asset = greatbookNative.updates.pickAsset(release, appInfo.platform)
    if (!asset) return

    window.dispatchEvent(
      new CustomEvent('apk-update-available', {
        detail: {
          version: latestVersion,
          url: asset.browser_download_url,
          size: asset.size || 0,
          body: release?.body || '',
          publishedAt: release?.published_at || '',
          platform: appInfo.platform,
        },
      }),
    )
  } catch {
    // Una comprobación fallida no debe impedir la lectura de la biblioteca.
  }
}

void checkAppUpdate()

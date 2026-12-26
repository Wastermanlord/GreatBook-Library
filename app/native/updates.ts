import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { platform } from './platform'
import type { GithubRelease, ReleaseAsset, UpdateProgressEvent } from './types'

const RELEASES = 'https://api.github.com/repos/Wastermanlord/GreatBook-Library/releases/latest'

interface AndroidUpdaterBridge {
  isSupported?: () => boolean
  installUpdate?: (url: string, expectedTotalBytes: number) => void
}

function getAndroidBridge(): AndroidUpdaterBridge | undefined {
  return (window as Window & { GreatBookAndroidUpdater?: AndroidUpdaterBridge }).GreatBookAndroidUpdater
}

export const updates = {
  async latest(): Promise<GithubRelease | null> {
    const response = await fetch(RELEASES, { cache: 'no-store' })
    return response.ok ? (response.json() as Promise<GithubRelease>) : null
  },

  pickAsset(release: GithubRelease | null, targetPlatform: string): ReleaseAsset | undefined {
    const assets = release?.assets || []
    if (targetPlatform === 'android') {
      return assets.find((a) => a.name.endsWith('.apk'))
    }
    if (targetPlatform === 'windows') {
      return assets.find((a) => a.name.endsWith('.exe') && a.name.includes('Portable'))
    }
    if (targetPlatform === 'linux') {
      return assets.find((a) => a.name.includes('AppImage'))
    }
    return undefined
  },

  canInstallInApp(targetPlatform: string): boolean {
    if (!platform.isTauri) return false
    if (targetPlatform === 'android') {
      return Boolean(getAndroidBridge()?.isSupported?.())
    }
    return targetPlatform === 'windows' || targetPlatform === 'linux'
  },

  async install(
    asset: ReleaseAsset,
    targetPlatform: string,
    onProgress: (event: UpdateProgressEvent) => void,
  ): Promise<() => void> {
    if (targetPlatform === 'android') {
      const bridge = getAndroidBridge()
      if (!bridge?.installUpdate) {
        throw new Error('Instalador nativo no disponible en esta compilación.')
      }
      const handler = (ev: Event) => {
        const detail = (ev as CustomEvent<UpdateProgressEvent>).detail
        if (detail) onProgress(detail)
      }
      window.addEventListener('native-update-progress', handler)
      bridge.installUpdate(asset.browser_download_url, asset.size || 0)
      return () => window.removeEventListener('native-update-progress', handler)
    }

    let unlisten: UnlistenFn | null = null
    unlisten = await listen<UpdateProgressEvent>('desktop-update-progress', (ev) => {
      if (ev.payload) onProgress(ev.payload)
    })
    try {
      await invoke('install_desktop_update', {
        url: asset.browser_download_url,
        totalBytes: asset.size || 0,
      })
    } catch (err) {
      unlisten?.()
      throw err
    }
    return () => unlisten?.()
  },
}

import { invoke } from '@tauri-apps/api/core'
import type { AppInfo } from './types'

const tauriGlobal = (window as Window & { __TAURI__?: unknown }).__TAURI__

export const platform = {
  isTauri: Boolean(tauriGlobal),
  isAndroid: /Android/i.test(navigator.userAgent),
  isWindows: /Windows/i.test(navigator.userAgent),

  async getInfo(): Promise<AppInfo> {
    if (this.isTauri) return invoke<AppInfo>('get_app_info')
    return {
      version: '1.2.0',
      platform: this.isAndroid ? 'android' : this.isWindows ? 'windows' : 'web',
    }
  },
}

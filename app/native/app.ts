import { invoke } from '@tauri-apps/api/core'
import { platform } from './platform'
import type { AppInfo } from './types'

export const app = {
  async getInfo(): Promise<AppInfo> {
    return platform.getInfo()
  },

  openExternal(url: string): void {
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },

  async quit(): Promise<void> {
    if (platform.isTauri) await invoke('app_quit')
  },
}

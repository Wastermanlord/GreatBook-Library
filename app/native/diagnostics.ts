import { invoke } from '@tauri-apps/api/core'
import { platform } from './platform'

export interface DiagnosticsState {
  appDataPath: string
  contentFiles: number
  contentBytes: number
}

export const diagnostics = {
  async state(): Promise<DiagnosticsState | null> {
    if (!platform.isTauri) return null
    return invoke<DiagnosticsState>('diagnostics_state')
  },

  async clearContentCache(): Promise<void> {
    if (platform.isTauri) await invoke('content_clear_cache')
  },
}

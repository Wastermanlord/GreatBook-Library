import { invoke } from '@tauri-apps/api/core'
import { files } from './files'
import { platform } from './platform'

export const backup = {
  async export(snapshot: unknown): Promise<string | null> {
    const serialized = JSON.stringify(snapshot, null, 2)
    if (platform.isTauri) return invoke<string>('backup_export', { snapshot: serialized })
    files.download('greatbook-backup.json', `${serialized}\n`)
    return 'greatbook-backup.json'
  },

  async import(): Promise<unknown | null> {
    try {
      const serialized = await files.chooseTextFile()
      return JSON.parse(serialized)
    } catch {
      return null
    }
  },
}

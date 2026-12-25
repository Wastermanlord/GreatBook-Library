import { invoke } from '@tauri-apps/api/core'
import { platform } from './platform'

// Conserva las claves existentes de GreatBook para no perder el progreso
// guardado durante la migración a persistencia nativa.
const PREFIX = ''

export const storage = {
  async get<T>(key: string): Promise<T | null> {
    if (platform.isTauri) {
      try {
        const value = await invoke<string | null>('storage_get', { key })
        if (value === null || value === undefined) return null
        try { return JSON.parse(value) as T } catch { return value as unknown as T }
      } catch {
        // Fall back to the browser store if the native store is unavailable.
      }
    }
    const value = localStorage.getItem(PREFIX + key)
    if (value === null) return null
    try { return JSON.parse(value) as T } catch { return value as unknown as T }
  },

  async set<T>(key: string, value: T): Promise<void> {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value)
    localStorage.setItem(PREFIX + key, serialized)
    if (platform.isTauri) {
      await invoke('storage_set', { key, value: JSON.stringify(value) })
      return
    }
  },

  async remove(key: string): Promise<void> {
    localStorage.removeItem(PREFIX + key)
    if (platform.isTauri) {
      await invoke('storage_remove', { key })
      return
    }
  },

  async hydrate(keys: string[]): Promise<void> {
    if (!platform.isTauri) return
    await Promise.all(keys.map(async (key) => {
      const value = await this.get<unknown>(key)
      if (value !== null) {
        const serialized = typeof value === 'string' ? value : JSON.stringify(value)
        localStorage.setItem(PREFIX + key, serialized)
      }
    }))
  },
}

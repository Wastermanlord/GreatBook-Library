import { invoke } from '@tauri-apps/api/core'
import { platform } from './platform'
import type { ContentVersion } from './types'

const RAW = 'https://raw.githubusercontent.com/Wastermanlord/GreatBook-Library/main'
const CACHE_READ_TIMEOUT = 2500

function timeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error('La caché nativa tardó demasiado')), milliseconds)
    }),
  ])
}

export const content = {
  async readChapter(id: string): Promise<unknown> {
    const file = `content/${id}.json`
    // En desarrollo la fuente local de Vite es inmediata y evita que una
    // caché nativa vieja o vacía bloquee la navegación de capítulos.
    const isDev = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV)
    if (platform.isTauri && !isDev) {
      try {
        const cached = await timeout(invoke<string | null>('content_read', { file }), CACHE_READ_TIMEOUT)
        if (cached) return JSON.parse(cached)
      } catch {
        // Un caché ausente o lento no debe bloquear el contenido empaquetado.
      }
    }
    const response = await fetch(file)
    if (!response.ok) throw new Error('Capítulo no encontrado')
    return response.json()
  },

  async update(): Promise<boolean> {
    if (!platform.isTauri) return false
    const response = await fetch(`${RAW}/content-version.json`)
    if (!response.ok) return false
    const remote = await response.json() as ContentVersion
    const current = await invoke<string | null>('content_read', { file: 'version.json' }).catch(() => null)
    if (current && JSON.parse(current).version === remote.version) return false
    for (const file of remote.files) {
      const fileResponse = await fetch(`${RAW}/app/${encodeURI(file)}`)
      if (!fileResponse.ok) throw new Error(`No se pudo descargar ${file}`)
      await invoke('content_write', {
        file,
        content: await fileResponse.text(),
      })
    }
    await invoke('content_write', { file: 'version.json', content: JSON.stringify(remote) })
    return true
  },
}

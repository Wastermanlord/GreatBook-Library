import { invoke } from '@tauri-apps/api/core'
import { platform } from './platform'
import type { ContentVersion } from './types'

const RAW = 'https://raw.githubusercontent.com/Wastermanlord/GreatBook-Library/main'
const CACHE_READ_TIMEOUT = 2500
const FETCH_TIMEOUT = 15000
const BATCH_SIZE = 6

function timeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error('La operación tardó demasiado')), milliseconds)
    }),
  ])
}

async function fetchTextWithTimeout(url: string): Promise<string> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT)
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.text()
  } finally {
    window.clearTimeout(timer)
  }
}

export const content = {
  async readChapter(id: string): Promise<unknown> {
    const file = `content/${id}.json`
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

  async update(onProgress?: (done: number, total: number) => void): Promise<boolean> {
    if (!platform.isTauri) return false
    const versionText = await fetchTextWithTimeout(`${RAW}/content-version.json`)
    const remote = JSON.parse(versionText) as ContentVersion
    const current = await invoke<string | null>('content_read', { file: 'version.json' }).catch(() => null)
    if (current && JSON.parse(current).version === remote.version) return false

    const syncFiles = (remote.files || []).filter(
      (file) => file.startsWith('content/') && file.endsWith('.json'),
    )
    let completed = 0
    const total = syncFiles.length
    onProgress?.(0, total)

    for (let i = 0; i < syncFiles.length; i += BATCH_SIZE) {
      const batch = syncFiles.slice(i, i + BATCH_SIZE)
      await Promise.all(
        batch.map(async (file) => {
          const body = await fetchTextWithTimeout(`${RAW}/app/${encodeURI(file)}`)
          await invoke('content_write', { file, content: body })
          completed++
          onProgress?.(completed, total)
        }),
      )
    }

    await invoke('content_write', { file: 'version.json', content: JSON.stringify(remote) })
    return true
  },
}

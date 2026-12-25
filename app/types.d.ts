interface GreatBookAppInfo {
  version: string
  platform: string
}

interface GreatBookNativeBridge {
  isTauri: boolean
  getAppInfo: () => Promise<GreatBookAppInfo>
  storage: {
    get: <T>(key: string) => Promise<T | null>
    set: <T>(key: string, value: T) => Promise<void>
    remove: (key: string) => Promise<void>
    hydrate: (keys: string[]) => Promise<void>
  }
  content: {
    readChapter: (id: string) => Promise<unknown>
    update: () => Promise<boolean>
  }
}

declare global {
  interface Window {
    greatbookNative?: GreatBookNativeBridge
  }
}

export {}

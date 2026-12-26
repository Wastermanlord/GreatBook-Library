export interface AppInfo {
  version: string
  platform: string
}

export interface ContentVersion {
  version: string
  files: string[]
}

export interface ReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
}

export interface GithubRelease {
  tag_name?: string
  name?: string
  body?: string
  published_at?: string
  assets?: ReleaseAsset[]
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'installing' | 'permission' | 'error'
  percent: number
  downloaded: number
  total: number
  message: string
}

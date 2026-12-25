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
}

export interface GithubRelease {
  tag_name?: string
  assets?: ReleaseAsset[]
}

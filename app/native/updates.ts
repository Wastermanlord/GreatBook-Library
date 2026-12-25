import type { GithubRelease } from './types'

const RELEASES = 'https://api.github.com/repos/Wastermanlord/GreatBook-Library/releases/latest'

export const updates = {
  async latest(): Promise<GithubRelease | null> {
    const response = await fetch(RELEASES)
    return response.ok ? response.json() as Promise<GithubRelease> : null
  },
}

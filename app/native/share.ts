export const share = {
  async text(title: string, text: string, url = location.href): Promise<boolean> {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url })
        return true
      } catch {
        return false
      }
    }
    await navigator.clipboard?.writeText(url)
    return Boolean(navigator.clipboard)
  },
}

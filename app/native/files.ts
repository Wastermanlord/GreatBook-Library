export const files = {
  download(name: string, content: string, type = 'application/json'): void {
    const blob = new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
  },

  chooseTextFile(): Promise<string> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json,text/plain,application/json'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return reject(new Error('No se seleccionó ningún archivo'))
        resolve(await file.text())
      }
      input.click()
    })
  },
}

import { dialog, type BrowserWindow } from 'electron'

/** The system file dialogs. Paths stay in the main process. */
export function fileDialogs(getWindow: () => BrowserWindow | undefined) {
  const json = [{ name: 'JSON', extensions: ['json'] }]
  return {
    async open(filters?: typeof json): Promise<string | undefined> {
      const window = getWindow()
      const options = { properties: ['openFile' as const], filters }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? undefined : result.filePaths[0]
    },
    openJson() {
      return this.open(json)
    },
    saveJson(name: string): Promise<string | undefined> {
      return this.saveAs(name, 'flitzer.json', json)
    },
    async saveAs(
      name: string,
      extension: string,
      filters: typeof json,
    ): Promise<string | undefined> {
      const window = getWindow()
      // A collection name is free text; keep only what is safe in a file name.
      const safe = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').slice(0, 100)
      const options = { defaultPath: `${safe}.${extension}`, filters }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      return result.canceled ? undefined : result.filePath
    },
  }
}

export type FileDialogs = ReturnType<typeof fileDialogs>

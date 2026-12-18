import { dialog, type BrowserWindow } from 'electron'

type Filters = { name: string; extensions: string[] }[]

/** The system file dialogs. Paths stay in the main process. */
export function fileDialogs(getWindow: () => BrowserWindow | undefined) {
  return {
    async open(filters?: Filters): Promise<string | undefined> {
      const window = getWindow()
      const options = { properties: ['openFile' as const], filters }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? undefined : result.filePaths[0]
    },
    async folder(): Promise<string | undefined> {
      const window = getWindow()
      const options = { properties: ['openDirectory' as const, 'createDirectory' as const] }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? undefined : result.filePaths[0]
    },
    async saveAs(name: string, extension: string, filters: Filters): Promise<string | undefined> {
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

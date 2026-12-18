import { app, Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * Electron's default menu claims Ctrl+W and others before the page sees them. The interface owns
 * its shortcuts, so keep only what the platform needs.
 */
export function installMenu(): void {
  const template: MenuItemConstructorOptions[] = []
  if (process.platform === 'darwin') template.push({ role: 'appMenu' }, { role: 'editMenu' })
  if (!app.isPackaged) {
    template.push({
      label: 'Develop',
      submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }],
    })
  }
  Menu.setApplicationMenu(template.length > 0 ? Menu.buildFromTemplate(template) : null)
}

import type { StateStorage } from 'zustand/middleware'

/** Zustand persistence backed by the database. */
export const settingsStorage: StateStorage = {
  async getItem(name) {
    const reply = await window.flitzer?.data?.getSetting({ key: 'ui' })
    // Preferences from before the database existed were kept by the browser.
    return (reply?.ok ? reply.data : null) ?? localStorage.getItem(name)
  },
  async setItem(_name, value) {
    await window.flitzer?.data?.setSetting({ key: 'ui', value })
  },
  async removeItem() {
    await window.flitzer?.data?.setSetting({ key: 'ui', value: null })
  },
}

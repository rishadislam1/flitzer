/** Interface preferences. Saved in the database; transient flags are left out. */
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorage } from './settingsStorage'

export type ThemePreference = 'system' | 'light' | 'dark'
export type SidebarView = 'collections' | 'environments' | 'history' | 'team'
export type Orientation = 'vertical' | 'horizontal'
/** The settings a new request starts with. */
export interface RequestDefaults {
  timeoutMs: number
  followRedirects: boolean
  verifyTls: boolean
}

interface UiState {
  theme: ThemePreference
  sidebarView: SidebarView
  sidebarOpen: boolean
  orientation: Orientation
  paletteOpen: boolean
  requestDefaults: RequestDefaults
  setRequestDefaults: (patch: Partial<RequestDefaults>) => void
  /** Ids of the open collections and folders. */
  expanded: string[]
  toggleExpanded: (id: string) => void
  setTheme: (theme: ThemePreference) => void
  showSidebar: (view: SidebarView) => void
  toggleSidebar: () => void
  toggleOrientation: () => void
  setPaletteOpen: (open: boolean) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarView: 'collections',
      sidebarOpen: true,
      orientation: 'vertical',
      paletteOpen: false,
      requestDefaults: { timeoutMs: 30_000, followRedirects: true, verifyTls: true },
      setRequestDefaults: (patch) =>
        set((state) => ({ requestDefaults: { ...state.requestDefaults, ...patch } })),
      expanded: [],
      toggleExpanded: (id) =>
        set((state) => ({
          expanded: state.expanded.includes(id)
            ? state.expanded.filter((other) => other !== id)
            : [...state.expanded, id],
        })),
      setTheme: (theme) => set({ theme }),
      // Choosing the view that is already showing hides the sidebar.
      showSidebar: (view) =>
        set((state) => ({
          sidebarView: view,
          sidebarOpen: !(state.sidebarOpen && state.sidebarView === view),
        })),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      toggleOrientation: () =>
        set((state) => ({
          orientation: state.orientation === 'vertical' ? 'horizontal' : 'vertical',
        })),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
    }),
    {
      name: 'flitzer.ui',
      storage: createJSONStorage(() => settingsStorage),
      // `bootstrap` loads them before the first paint.
      skipHydration: true,
      version: 1,
      partialize: ({
        theme,
        sidebarView,
        sidebarOpen,
        orientation,
        expanded,
        requestDefaults,
      }) => ({
        requestDefaults,
        expanded,
        theme,
        sidebarView,
        sidebarOpen,
        orientation,
      }),
    },
  ),
)

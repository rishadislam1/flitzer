/** Interface preferences. Persisted locally; transient flags are left out. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemePreference = 'system' | 'light' | 'dark'
export type SidebarView = 'collections' | 'environments' | 'history'
export type Orientation = 'vertical' | 'horizontal'

interface UiState {
  theme: ThemePreference
  sidebarView: SidebarView
  sidebarOpen: boolean
  orientation: Orientation
  paletteOpen: boolean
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
      name: 'apiforge.ui',
      version: 1,
      partialize: ({ theme, sidebarView, sidebarOpen, orientation }) => ({
        theme,
        sidebarView,
        sidebarOpen,
        orientation,
      }),
    },
  ),
)

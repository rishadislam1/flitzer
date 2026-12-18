/**
 * Every app action in one registry. The keyboard handler and the command palette both read it,
 * so a new feature adds one entry here to get a shortcut and a palette item.
 */
import { requestCloseTab, saveRequest } from '@/features/collections/actions'
import { draftRequestWithAi, showAiSettings } from '@/features/developer/ai'
import { showSettings } from '@/features/settings/open'
import { useUiStore, type ThemePreference } from '@/store/ui'
import { PROTOCOLS, useWorkspaceStore } from '@/store/workspace'

export interface Command {
  id: string
  title: string
  shortcut?: string
  run: () => void
}

export const URL_INPUT_ID = 'request-url'
export const SEND_BUTTON_ID = 'request-send'

const ui = () => useUiStore.getState()
const workspace = () => useWorkspaceStore.getState()

const nextTheme: Record<ThemePreference, ThemePreference> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
}

export const COMMANDS: Command[] = [
  {
    id: 'palette.open',
    title: 'Show command palette',
    shortcut: 'mod+k',
    run: () => ui().setPaletteOpen(!ui().paletteOpen),
  },
  { id: 'tab.new', title: 'New request', shortcut: 'mod+t', run: () => workspace().newTab() },
  {
    id: 'tab.new.graphql',
    title: 'New GraphQL request',
    run: () => {
      workspace().newTab()
      const { activeTabId, updateTab } = workspace()
      const tab = workspace().tabs.find((item) => item.id === activeTabId)!
      updateTab(tab.id, {
        method: 'POST',
        section: 'body',
        body: { ...tab.body, type: 'graphql' },
      })
    },
  },
  ...Object.entries(PROTOCOLS).map(([kind, protocol]) => ({
    id: `tab.new.${kind}`,
    title: `New ${protocol.name} connection`,
    run: () => workspace().newConnection(kind as keyof typeof PROTOCOLS),
  })),
  {
    id: 'tab.close',
    title: 'Close tab',
    shortcut: 'mod+w',
    run: () => {
      const { activeTabId } = workspace()
      if (activeTabId) void requestCloseTab(activeTabId)
    },
  },
  { id: 'tab.next', title: 'Next tab', shortcut: 'ctrl+tab', run: () => workspace().cycleTab(1) },
  {
    id: 'tab.previous',
    title: 'Previous tab',
    shortcut: 'ctrl+shift+tab',
    run: () => workspace().cycleTab(-1),
  },
  {
    id: 'request.focusUrl',
    title: 'Focus URL',
    shortcut: 'mod+l',
    run: () => document.getElementById(URL_INPUT_ID)?.focus(),
  },
  {
    id: 'request.send',
    title: 'Send request',
    shortcut: 'mod+enter',
    run: () => document.getElementById(SEND_BUTTON_ID)?.click(),
  },
  {
    id: 'request.save',
    title: 'Save request',
    shortcut: 'mod+s',
    run: () => {
      const { tabs, activeTabId } = workspace()
      const draft = tabs.find((tab) => tab.id === activeTabId)
      // Connections are kept in history, not in collections.
      if (draft && !draft.protocol) void saveRequest(draft)
    },
  },
  {
    id: 'view.sidebar',
    title: 'Toggle sidebar',
    shortcut: 'mod+b',
    run: () => ui().toggleSidebar(),
  },
  {
    id: 'view.orientation',
    title: 'Toggle response position',
    shortcut: 'mod+\\',
    run: () => ui().toggleOrientation(),
  },
  { id: 'settings.open', title: 'Settings', shortcut: 'mod+,', run: () => showSettings() },
  { id: 'ai.request', title: 'Draft a request with AI', run: draftRequestWithAi },
  { id: 'ai.settings', title: 'AI settings', run: showAiSettings },
  {
    id: 'view.theme',
    title: 'Switch theme',
    shortcut: 'mod+shift+l',
    run: () => ui().setTheme(nextTheme[ui().theme]),
  },
]

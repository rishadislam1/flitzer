import { FolderTree, History, Layers, type LucideIcon } from 'lucide-react'
import type { SidebarView } from '@/store/ui'

export const VIEWS: Record<SidebarView, { label: string; icon: LucideIcon }> = {
  collections: { label: 'Collections', icon: FolderTree },
  environments: { label: 'Environments', icon: Layers },
  history: { label: 'History', icon: History },
}

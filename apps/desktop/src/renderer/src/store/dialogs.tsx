/** A stack of modal dialogs, and the two questions asked everywhere. */
import type { ReactNode } from 'react'
import { create } from 'zustand'

export interface OpenDialog {
  id: number
  render: (close: () => void) => ReactNode
}

let nextId = 0

export const useDialogs = create<{ stack: OpenDialog[] }>()(() => ({ stack: [] }))

export function openDialog(render: OpenDialog['render']): void {
  const id = ++nextId
  useDialogs.setState(({ stack }) => ({ stack: [...stack, { id, render }] }))
}

export function closeDialog(id: number): void {
  useDialogs.setState(({ stack }) => ({ stack: stack.filter((dialog) => dialog.id !== id) }))
}

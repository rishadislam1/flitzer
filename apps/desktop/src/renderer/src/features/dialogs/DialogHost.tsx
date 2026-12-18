import { Fragment } from 'react'
import { closeDialog, useDialogs } from '@/store/dialogs'

export function DialogHost() {
  const stack = useDialogs((state) => state.stack)
  return stack.map(({ id, render }) => (
    <Fragment key={id}>{render(() => closeDialog(id))}</Fragment>
  ))
}

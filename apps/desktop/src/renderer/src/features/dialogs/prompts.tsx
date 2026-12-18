import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { openDialog } from '@/store/dialogs'
import { NameForm } from './NameForm'

/** Resolves true only if the user presses the confirm button. */
export function confirm(options: {
  title: string
  message: string
  confirmLabel: string
}): Promise<boolean> {
  return new Promise((resolve) => {
    openDialog((close) => {
      const answer = (value: boolean) => {
        close()
        resolve(value)
      }
      return (
        <Modal title={options.title} onClose={() => answer(false)}>
          <p className="text-xs leading-5 text-muted">{options.message}</p>
          <div className="flex justify-end gap-2">
            <Button autoFocus onClick={() => answer(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => answer(true)}>
              {options.confirmLabel}
            </Button>
          </div>
        </Modal>
      )
    })
  })
}

export function notify(title: string, message: string): void {
  openDialog((close) => (
    <Modal title={title} onClose={close}>
      <p className="text-xs leading-5 text-muted">{message}</p>
      <div className="flex justify-end">
        <Button autoFocus onClick={close}>
          OK
        </Button>
      </div>
    </Modal>
  ))
}

export function askName(title: string, initial: string, action: string): Promise<string | null> {
  return new Promise((resolve) => {
    openDialog((close) => {
      const answer = (value: string | null) => {
        close()
        resolve(value)
      }
      return (
        <Modal title={title} onClose={() => answer(null)}>
          <NameForm initial={initial} action={action} submit={answer} />
        </Modal>
      )
    })
  })
}

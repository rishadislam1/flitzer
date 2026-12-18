import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function NameForm(props: {
  initial: string
  action: string
  submit: (name: string) => void
}) {
  const [name, setName] = useState(props.initial)
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) props.submit(name.trim())
      }}
    >
      <Input
        autoFocus
        aria-label="Name"
        maxLength={200}
        value={name}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {props.action}
        </Button>
      </div>
    </form>
  )
}

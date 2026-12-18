import { SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SEND_BUTTON_ID, URL_INPUT_ID } from '@/features/commands/commands'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { MethodSelector } from './MethodSelector'

export function RequestBar({ draft, onSend }: { draft: RequestDraft; onSend: () => void }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)

  return (
    <form
      className="flex gap-2 p-3"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <MethodSelector value={draft.method} onChange={(method) => updateTab(draft.id, { method })} />
      <Input
        id={URL_INPUT_ID}
        aria-label="Request URL"
        placeholder="https://api.example.com/users"
        value={draft.url}
        onChange={(event) => updateTab(draft.id, { url: event.target.value })}
        className="h-9 font-mono text-xs"
      />
      <Button id={SEND_BUTTON_ID} type="submit" variant="primary" size="md">
        <SendHorizontal />
        Send
      </Button>
    </form>
  )
}

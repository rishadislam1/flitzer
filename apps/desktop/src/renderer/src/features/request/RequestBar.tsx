import { Save, SendHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { saveRequest } from '@/features/collections/actions'
import { SEND_BUTTON_ID, URL_INPUT_ID } from '@/features/commands/commands'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { MethodSelector } from './MethodSelector'

export function RequestBar({
  draft,
  sending,
  onSend,
  onCancel,
}: {
  draft: RequestDraft
  sending: boolean
  onSend: () => void
  onCancel: () => void
}) {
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
      {sending ? (
        // Its own key: reusing the Send button would submit the form on the click that cancels.
        <Button key="cancel" variant="outline" size="md" onClick={onCancel}>
          <X />
          Cancel
        </Button>
      ) : (
        <Button key="send" id={SEND_BUTTON_ID} type="submit" variant="primary" size="md">
          <SendHorizontal />
          Send
        </Button>
      )}
      <Button
        variant="outline"
        size="md"
        title="Save (Ctrl+S)"
        aria-label="Save request"
        onClick={() => void saveRequest(draft)}
      >
        <Save />
      </Button>
    </form>
  )
}

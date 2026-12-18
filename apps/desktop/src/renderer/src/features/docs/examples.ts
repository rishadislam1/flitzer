/** Turning a response just received into a saved example of the request. */
import type { Example, HttpResponse } from '@flitzer/contracts'
import { notify } from '@/features/dialogs/prompts'
import { useWorkspaceStore, type RequestDraft } from '@/store/workspace'

/** These describe one transfer, not the answer itself. */
const TRANSFER = /^(connection|content-encoding|content-length|date|keep-alive|transfer-encoding)$/i

export function exampleFrom(draft: RequestDraft, response: HttpResponse): Example {
  const query = draft.params
    .filter((row) => row.enabled && row.key)
    .map((row) => `${row.key}=${row.value}`)
    .join('&')
  const { type, text } = draft.body
  const sentText = type === 'json' || type === 'xml' || type === 'text'
  return {
    id: crypto.randomUUID(),
    name: `${response.status} ${response.statusText}`.trim().slice(0, 200),
    status: response.status,
    headers: response.headers
      .filter(([key]) => !TRANSFER.test(key))
      .map(([key, value]) => ({ id: crypto.randomUUID(), enabled: true, key, value })),
    body: response.body.preview,
    delayMs: 0,
    ...(query ? { requestQuery: query } : {}),
    ...(sentText && text ? { requestBody: text } : {}),
  }
}

export function addExample(draft: RequestDraft, response: HttpResponse): void {
  const { body } = response
  if (body.encoding === 'base64' || body.previewTruncated || body.incomplete) {
    notify('Example not saved', 'Only complete text responses can be saved as examples.')
    return
  }
  if ((draft.examples?.length ?? 0) >= 100) {
    notify('Example not saved', 'A request can hold up to 100 examples.')
    return
  }
  useWorkspaceStore.getState().updateTab(draft.id, {
    examples: [...(draft.examples ?? []), exampleFrom(draft, response)],
    // Show where it went; saving the request keeps it.
    section: 'docs',
  })
}

import type { HttpResponse } from '@flitzer/contracts'
import { useEffect, useState } from 'react'
import { LazyCodeEditor } from '@/components/editor/LazyCodeEditor'
import { LoadingState } from '@/components/ui/states'
import { Choice } from '@/features/request/Choice'
import { editorLanguage, mimeType, previewKind } from './content'
import { formatSize } from './format'
import { formatJson, parseJson } from './json'
import { JsonTree } from './JsonTree'

/** Images are read back whole, in slices, up to this size. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const SLICE = 1024 * 1024

type Mode = 'pretty' | 'tree' | 'raw' | 'preview'

export function BodyView({ response }: { response: HttpResponse }) {
  const { body } = response
  const mime = mimeType(response)
  const kind = previewKind(mime)
  const binary = body.encoding === 'base64'
  const json = !binary && !body.previewTruncated ? parseJson(body.preview) : undefined
  const [chosen, setChosen] = useState<Mode>()

  const modes: Partial<Record<Mode, string>> = {
    ...(!binary && { pretty: 'Pretty' }),
    ...(json && { tree: 'Tree' }),
    raw: 'Raw',
    ...(kind && { preview: 'Preview' }),
  }
  const fallback: Mode = kind === 'image' ? 'preview' : binary ? 'raw' : 'pretty'
  const mode = chosen && modes[chosen] ? chosen : fallback

  if (body.sizeBytes === 0) return <p className="p-3 text-xs text-muted">The body is empty.</p>

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 p-2">
        <Choice
          name={`view-${body.id}`}
          label="Body view"
          options={modes as Record<Mode, string>}
          value={mode}
          onChange={setChosen}
        />
        {(body.previewTruncated || body.incomplete) && (
          <p className="text-xs text-method-post">
            {body.incomplete
              ? 'The download stopped at the size limit.'
              : `Showing the first ${formatSize(SLICE)} of ${formatSize(body.sizeBytes)}.`}
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {mode === 'pretty' && (
          <LazyCodeEditor
            label="Response body"
            readOnly
            language={editorLanguage(mime)}
            value={(json && formatJson(body.preview)) || body.preview}
          />
        )}
        {mode === 'tree' && json && (
          <div className="p-2 font-mono text-xs leading-5 select-text">
            <JsonTree value={json.value} />
          </div>
        )}
        {mode === 'raw' && (
          <>
            {binary && (
              <p className="px-3 pb-2 text-xs text-muted">Binary data, shown as Base64.</p>
            )}
            <pre className="px-3 pb-3 font-mono text-xs leading-5 break-all whitespace-pre-wrap select-text">
              {body.preview}
            </pre>
          </>
        )}
        {mode === 'preview' && kind === 'image' && <ImagePreview response={response} mime={mime} />}
        {mode === 'preview' && kind === 'html' && (
          // An empty sandbox: no scripts, forms, popups or access to the app.
          <iframe
            title="HTML preview"
            sandbox=""
            srcDoc={body.preview}
            className="size-full bg-white"
          />
        )}
      </div>
    </div>
  )
}

async function readAll(bodyId: string, size: number): Promise<string> {
  let binary = ''
  for (let offset = 0; offset < size; offset += SLICE) {
    const reply = await window.flitzer.http.readBody(bodyId, offset, SLICE)
    if (!reply.ok) throw new Error(reply.error.message)
    binary += atob(reply.data.base64)
  }
  return btoa(binary)
}

function ImagePreview({ response, mime }: { response: HttpResponse; mime: string }) {
  const { id, sizeBytes } = response.body
  const [source, setSource] = useState<{ url?: string; error?: string }>({})
  const tooLarge = sizeBytes > MAX_IMAGE_BYTES

  useEffect(() => {
    if (tooLarge) return
    let current = true
    readAll(id, sizeBytes).then(
      (data) => current && setSource({ url: `data:${mime};base64,${data}` }),
      () => current && setSource({ error: 'This response is no longer available.' }),
    )
    return () => {
      current = false
    }
  }, [id, sizeBytes, mime, tooLarge])

  if (tooLarge) return <p className="p-3 text-xs text-muted">This image is too large to preview.</p>
  if (source.error) return <p className="p-3 text-xs text-muted">{source.error}</p>
  if (!source.url) return <LoadingState label="Loading image…" />
  return <img src={source.url} alt="Response" className="m-auto max-h-full max-w-full p-3" />
}

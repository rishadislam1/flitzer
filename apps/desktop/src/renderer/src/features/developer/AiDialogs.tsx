/** The dialog every AI feature uses: ask, read exactly what would be sent, send. */
import type { DeveloperRequest, DeveloperResponse } from '@flitzer/contracts'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { unwrap } from '@/store/library'

const developer = () => window.flitzer.developer
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const area = 'w-full rounded-md border bg-surface p-2 text-xs'

type Settings = DeveloperResponse<'aiSettings'>
type Answer = DeveloperResponse<'aiSend'>
type Preview = DeveloperResponse<'aiPrepare'>

export function AiSettings({ done }: { done: (settings: Settings) => void }) {
  const [settings, setSettings] = useState<Settings>()
  const [key, setKey] = useState('')
  const [status, setStatus] = useState('')
  useEffect(() => {
    unwrap(developer().aiSettings(undefined)).then(setSettings, (error) =>
      setStatus(message(error)),
    )
  }, [])
  if (!settings) return <p className="text-xs text-muted">{status || 'Loading…'}</p>

  const save = async (apiKey: string | null | undefined) => {
    try {
      const saved = await unwrap(
        developer().aiConfigure({ enabled: settings.enabled, model: settings.model, apiKey }),
      )
      setSettings(saved)
      setKey('')
      setStatus('Saved.')
      done(saved)
    } catch (error) {
      setStatus(message(error))
    }
  }

  return (
    <form
      aria-label="AI settings"
      className="space-y-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        void save(key.trim() || undefined)
      }}
    >
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })}
        />
        Turn AI assistance on
      </label>
      <label className="block space-y-1">
        <span className="font-medium">Model</span>
        <select
          className="h-8 w-full rounded-md border bg-surface px-2"
          value={settings.model}
          onChange={(event) =>
            setSettings({ ...settings, model: event.target.value as Settings['model'] })
          }
        >
          <option value="claude-opus-5-5">Claude Opus 5.5</option>
          <option value="claude-sonnet-5-5">Claude Sonnet 5.5</option>
          <option value="claude-haiku-5-5">Claude Haiku 5.5</option>
        </select>
      </label>
      <label className="block space-y-1">
        <span className="font-medium">Your Anthropic API key</span>
        <Input
          type="password"
          autoComplete="off"
          placeholder={settings.hasKey ? 'A key is stored. Leave empty to keep it.' : 'sk-ant-…'}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
      </label>
      <p className="leading-5 text-muted">
        The key is encrypted on this computer and used only to call api.anthropic.com, which bills
        your Anthropic account. Nothing is sent until you have read it and pressed Send.
      </p>
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Save settings
        </Button>
        {settings.hasKey && <Button onClick={() => void save(null)}>Remove key</Button>}
      </div>
      <p role="status" className="text-muted">
        {status}
      </p>
    </form>
  )
}

export function Assistant(props: {
  title: string
  prompt: string
  required?: boolean
  request: (instruction: string) => DeveloperRequest<'aiPrepare'>
  children: (answer: Answer) => ReactNode
  close: () => void
}) {
  const [settings, setSettings] = useState<Settings>()
  const [configure, setConfigure] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [answer, setAnswer] = useState<Answer>()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    unwrap(developer().aiSettings(undefined)).then(setSettings, (error) =>
      setStatus(message(error)),
    )
  }, [])
  const ready = settings?.enabled && settings.hasKey

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setStatus('')
    try {
      await action()
    } catch (error) {
      setStatus(message(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={props.title} onClose={props.close} className="w-[42rem]">
      {settings && (!ready || configure) ? (
        <AiSettings
          done={(saved) => {
            setSettings(saved)
            setPreview(undefined)
            setConfigure(false)
          }}
        />
      ) : (
        <>
          <textarea
            aria-label={props.prompt}
            placeholder={props.prompt}
            rows={3}
            className={area}
            value={instruction}
            onChange={(event) => {
              setInstruction(event.target.value)
              setPreview(undefined)
              setAnswer(undefined)
            }}
          />
          <div className="flex gap-2">
            <Button
              variant="primary"
              disabled={busy || (props.required && !instruction.trim())}
              onClick={() =>
                void run(async () => {
                  setAnswer(undefined)
                  setPreview(await unwrap(developer().aiPrepare(props.request(instruction))))
                })
              }
            >
              Review what will be sent
            </Button>
            <Button variant="ghost" onClick={() => setConfigure(true)}>
              AI settings
            </Button>
          </div>
        </>
      )}
      {preview && !configure && (
        <>
          <p className="text-xs">
            This goes to {preview.destination} ({preview.model}), with your API key. Secrets are
            removed where recognised; check before sending.
          </p>
          <pre
            aria-label="What will be sent"
            className="max-h-48 overflow-auto rounded-md border p-2 font-mono text-[11px] whitespace-pre-wrap"
          >
            {preview.text}
          </pre>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const sent = preview.previewId
                setPreview(undefined)
                setStatus('Waiting for Claude…')
                setAnswer(await unwrap(developer().aiSend({ previewId: sent })))
                setStatus('')
              })
            }
          >
            Send
          </Button>
        </>
      )}
      {answer && props.children(answer)}
      <p role="status" className="text-xs text-muted">
        {status}
      </p>
    </Modal>
  )
}

export const Draft = ({ label, text }: { label: string; text: string }) => (
  <pre
    aria-label={label}
    className="max-h-56 overflow-auto rounded-md border p-2 font-mono text-[11px] whitespace-pre-wrap"
  >
    {text}
  </pre>
)

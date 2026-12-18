/** A connection tab: address, what to send and how, and the log beside it. */
import type { GrpcDescription, ProtocolConfig } from '@flitzer/contracts'
import { PlugZap, SendHorizontal, Unplug } from 'lucide-react'
import { useState } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LazyCodeEditor } from '@/components/editor/LazyCodeEditor'
import { SEND_BUTTON_ID, URL_INPUT_ID } from '@/features/commands/commands'
import { ResizeHandle } from '@/features/layout/ResizeHandle'
import { AuthPanel } from '@/features/request/AuthPanel'
import { KeyValueEditor } from '@/features/request/KeyValueEditor'
import {
  connect,
  disconnect,
  endStream,
  isLive,
  sendMessage,
  useConnections,
} from '@/store/connections'
import { useUiStore } from '@/store/ui'
import { PROTOCOLS, useWorkspaceStore, type RequestDraft } from '@/store/workspace'
import { ConnectionLog } from './ConnectionLog'
import { GrpcPanel } from './GrpcPanel'

interface Props {
  draft: RequestDraft
  config: ProtocolConfig
}

const STATUS = {
  connecting: ['Connecting…', 'text-muted'],
  open: ['Connected', 'text-success'],
  closed: ['Disconnected', 'text-muted'],
} as const

export function ProtocolView({ draft, config }: Props) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const orientation = useUiStore((state) => state.orientation)
  const connection = useConnections((state) => state.byTab[draft.id])
  const [description, setDescription] = useState<GrpcDescription>()

  const { kind } = config
  const protocol = PROTOCOLS[kind]
  const live = isLive(connection)
  const open = connection?.status === 'open'
  const method = description?.services
    .find((service) => service.name === config.service)
    ?.methods.find((item) => item.name === config.method)
  // A gRPC call sends more messages only when the method streams from the client.
  const canSend = open && kind !== 'sse' && (kind !== 'grpc' || !!method?.clientStream)
  const [status, color] = STATUS[connection?.status ?? 'closed']
  const send = () => void sendMessage(draft.id, config)

  return (
    <>
      <form
        className="flex items-center gap-2 p-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!live) void connect(draft, config)
        }}
      >
        <span className="shrink-0 rounded-md border px-2 py-1.5 font-mono text-xs font-bold text-accent">
          {protocol.badge}
        </span>
        <Input
          id={URL_INPUT_ID}
          aria-label="Connection URL"
          placeholder={protocol.example}
          value={draft.url}
          onChange={(event) => updateTab(draft.id, { url: event.target.value })}
          className="h-9 font-mono text-xs"
        />
        <span role="status" className={`shrink-0 text-xs ${color}`}>
          {status}
        </span>
        {live ? (
          // Its own key: reusing the Connect button would submit the form on this click.
          <Button
            key="disconnect"
            variant="outline"
            size="md"
            onClick={() => void disconnect(draft.id)}
          >
            <Unplug />
            {kind === 'grpc' ? 'Cancel' : 'Disconnect'}
          </Button>
        ) : (
          <Button key="connect" id={SEND_BUTTON_ID} type="submit" variant="primary" size="md">
            <PlugZap />
            {kind === 'grpc' ? 'Invoke' : 'Connect'}
          </Button>
        )}
      </form>

      <Group key={orientation} orientation={orientation} className="min-h-0 flex-1 border-t">
        <Panel id="connection" defaultSize="50%" minSize="25%">
          <Tabs
            className="h-full"
            value={draft.section}
            onValueChange={(section) =>
              updateTab(draft.id, { section: section as RequestDraft['section'] })
            }
          >
            <TabsList aria-label="Connection sections">
              <TabsTrigger value="body">{kind === 'sse' ? 'Stream' : 'Message'}</TabsTrigger>
              {kind !== 'grpc' && <TabsTrigger value="params">Params</TabsTrigger>}
              <TabsTrigger value="auth">Authorization</TabsTrigger>
              <TabsTrigger value="headers">{kind === 'grpc' ? 'Metadata' : 'Headers'}</TabsTrigger>
              <TabsTrigger value="settings">Settings</TabsTrigger>
            </TabsList>
            <TabsContent value="body" className="flex flex-col">
              {kind === 'grpc' && (
                <GrpcPanel
                  draft={draft}
                  config={config}
                  description={description}
                  onDescribed={setDescription}
                />
              )}
              <Message draft={draft} config={config} />
              {kind !== 'sse' && (
                <div className="flex justify-end gap-2 border-t p-2">
                  {kind === 'grpc' && canSend && (
                    <Button variant="outline" onClick={() => void endStream(draft.id)}>
                      End stream
                    </Button>
                  )}
                  <Button
                    id={canSend ? SEND_BUTTON_ID : undefined}
                    variant="primary"
                    disabled={!canSend}
                    onClick={send}
                  >
                    <SendHorizontal />
                    Send message
                  </Button>
                </div>
              )}
            </TabsContent>
            <TabsContent value="params">
              <KeyValueEditor
                label="parameter"
                rows={draft.params}
                onChange={(params) => updateTab(draft.id, { params })}
              />
            </TabsContent>
            <TabsContent value="auth">
              <AuthPanel draft={draft} />
            </TabsContent>
            <TabsContent value="headers">
              <KeyValueEditor
                label="header"
                rows={draft.headers}
                onChange={(headers) => updateTab(draft.id, { headers })}
              />
            </TabsContent>
            <TabsContent value="settings">
              <Settings draft={draft} config={config} />
            </TabsContent>
          </Tabs>
        </Panel>
        <ResizeHandle orientation={orientation} label="Resize log" />
        <Panel id="log" minSize="20%">
          <ConnectionLog tabId={draft.id} log={connection?.log ?? []} />
        </Panel>
      </Group>
    </>
  )
}

function Message({ draft, config }: Props) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const set = (change: Partial<ProtocolConfig>) =>
    updateTab(draft.id, { protocol: { ...config, ...change } })
  const { kind, message } = config

  if (kind === 'sse') {
    return (
      <p className="p-3 text-xs text-muted">
        Server-Sent Events travel one way. Connect, and each event from the server appears in the
        log.
      </p>
    )
  }

  return (
    <>
      {kind === 'socketio' && (
        <div className="flex items-center gap-3 px-3 pt-2 text-xs">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-muted">Event</span>
            <Input
              className="h-7 font-mono text-xs"
              value={config.event}
              onChange={(event) => set({ event: event.target.value })}
            />
          </label>
          <label className="flex shrink-0 items-center gap-1.5">
            <input
              type="checkbox"
              checked={config.ack}
              onChange={(event) => set({ ack: event.target.checked })}
            />
            Expect an acknowledgement
          </label>
        </div>
      )}
      <div className="min-h-24 flex-1 pt-2">
        <LazyCodeEditor
          label="Message"
          language={kind === 'websocket' ? 'plaintext' : 'json'}
          value={message}
          onChange={(next) => set({ message: next })}
        />
      </div>
    </>
  )
}

function Settings({ draft, config }: Props) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const set = (change: Partial<ProtocolConfig>) =>
    updateTab(draft.id, { protocol: { ...config, ...change } })
  const settings = (change: Partial<RequestDraft['settings']>) =>
    updateTab(draft.id, { settings: { ...draft.settings, ...change } })
  const { kind } = config

  const text = (label: string, value: string, key: 'socketPath' | 'subprotocols', hint: string) => (
    <label className="block space-y-1 text-muted">
      {label}
      <Input
        className="font-mono text-foreground"
        placeholder={hint}
        value={value}
        onChange={(event) => set({ [key]: event.target.value })}
      />
    </label>
  )

  return (
    <div className="max-w-lg space-y-3 p-3 text-xs">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={draft.settings.verifyTls}
          onChange={(event) => settings({ verifyTls: event.target.checked })}
        />
        Verify TLS certificates
      </label>
      <label className="block space-y-1 text-muted">
        {kind === 'grpc' ? 'Timeout for unary calls (ms)' : 'Connection timeout (ms)'}
        <Input
          type="number"
          min={0}
          max={600_000}
          className="text-foreground"
          value={draft.settings.timeoutMs}
          onChange={(event) =>
            settings({
              timeoutMs: Math.min(600_000, Math.max(0, Math.round(Number(event.target.value)))),
            })
          }
        />
      </label>
      {kind === 'websocket' &&
        text('Subprotocols', config.subprotocols, 'subprotocols', 'graphql-ws, chat')}
      {kind === 'sse' && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={config.reconnect}
            onChange={(event) => set({ reconnect: event.target.checked })}
          />
          Connect again when the stream ends
        </label>
      )}
      {kind === 'socketio' && (
        <>
          {text('Server path', config.socketPath, 'socketPath', '/socket.io')}
          <div className="space-y-1">
            <p className="text-muted">Handshake auth payload (JSON)</p>
            <div className="h-28 rounded-md border">
              <LazyCodeEditor
                label="Auth payload"
                language="json"
                value={config.authPayload}
                onChange={(authPayload) => set({ authPayload })}
              />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Every preference in one place. */
import type { NetworkSettings, TeamNotifications } from '@flitzer/contracts'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { COMMANDS } from '@/features/commands/commands'
import { formatShortcut } from '@/features/commands/shortcuts'
import { AiSettings } from '@/features/developer/AiDialogs'
import { useAppInfo } from '@/features/layout/useAppInfo'
import { GoogleButton } from '@/features/team/GoogleButton'
import { applyCloudState, cloud, DEFAULT_SERVER, useCloud } from '@/store/cloud'
import { unwrap } from '@/store/library'
import { useUiStore, type ThemePreference } from '@/store/ui'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const select = 'h-8 w-full rounded-md border bg-surface px-2'

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block space-y-1">
    <span className="font-medium">{label}</span>
    {children}
  </label>
)

const Check = ({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) => (
  <label className="flex items-center gap-2">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
)

function General() {
  const { theme, setTheme, orientation, toggleOrientation, requestDefaults, setRequestDefaults } =
    useUiStore()
  return (
    <div className="space-y-2">
      <Field label="Theme">
        <select
          className={select}
          value={theme}
          onChange={(e) => setTheme(e.target.value as ThemePreference)}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </Field>
      <Field label="Response position">
        <select className={select} value={orientation} onChange={toggleOrientation}>
          <option value="vertical">Below the request</option>
          <option value="horizontal">Beside the request</option>
        </select>
      </Field>
      <h3 className="pt-1 font-semibold">New requests</h3>
      <Field label="Timeout in milliseconds (0 waits for ever)">
        <Input
          type="number"
          min={0}
          max={600_000}
          value={requestDefaults.timeoutMs}
          onChange={(e) =>
            setRequestDefaults({
              timeoutMs: Math.min(600_000, Math.max(0, Math.trunc(Number(e.target.value)) || 0)),
            })
          }
        />
      </Field>
      <Check
        label="Follow redirects"
        checked={requestDefaults.followRedirects}
        onChange={(followRedirects) => setRequestDefaults({ followRedirects })}
      />
      <Check
        label="Verify TLS certificates"
        checked={requestDefaults.verifyTls}
        onChange={(verifyTls) => setRequestDefaults({ verifyTls })}
      />
    </div>
  )
}

function Proxy() {
  const [settings, setSettings] = useState<NetworkSettings>()
  const [password, setPassword] = useState('')
  const [target, setTarget] = useState('https://example.com')
  const [status, setStatus] = useState('')

  useEffect(() => {
    unwrap(window.flitzer.developer.networkSettings(undefined)).then(setSettings, (error) =>
      setStatus(message(error)),
    )
  }, [])
  if (!settings) return <p className="text-muted">{status || 'Loading…'}</p>

  const { hasPassword, ...fields } = settings
  const change = (patch: Partial<NetworkSettings>) => setSettings({ ...settings, ...patch })
  const save = async (secret: string | null | undefined) => {
    try {
      setSettings(
        await unwrap(window.flitzer.developer.saveNetworkSettings({ ...fields, password: secret })),
      )
      setPassword('')
      setStatus('Saved.')
    } catch (error) {
      setStatus(message(error))
    }
  }

  return (
    <form
      aria-label="Proxy settings"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save(password || undefined)
      }}
    >
      <Field label="Proxy">
        <select
          className={select}
          value={settings.mode}
          onChange={(e) => change({ mode: e.target.value as NetworkSettings['mode'] })}
        >
          <option value="system">Use this computer’s proxy settings</option>
          <option value="manual">Use the proxy below</option>
          <option value="off">No proxy</option>
        </select>
      </Field>
      {settings.mode === 'manual' && (
        <>
          <Field label="Proxy address">
            <Input
              required
              placeholder="proxy.example.com:8080"
              value={settings.url}
              onChange={(e) => change({ url: e.target.value })}
            />
          </Field>
          <Field label="Bypass for (comma separated)">
            <Input
              placeholder="*.internal.test, 10.0.0.0/8"
              value={settings.bypass}
              onChange={(e) => change({ bypass: e.target.value })}
            />
          </Field>
          <Field label="User name (if the proxy asks)">
            <Input
              autoComplete="off"
              value={settings.username}
              onChange={(e) => change({ username: e.target.value })}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              autoComplete="off"
              placeholder={hasPassword ? 'Stored. Leave empty to keep it.' : ''}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        </>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Save proxy
        </Button>
        {hasPassword && <Button onClick={() => void save(null)}>Forget password</Button>}
      </div>
      <p className="leading-5 text-muted">
        A proxy set on a request itself wins. Addresses on this computer are reached directly. gRPC
        and Git use their own proxy configuration.
      </p>
      <div className="flex gap-2">
        <Input
          aria-label="Address to check"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <Button
          onClick={() =>
            unwrap(window.flitzer.developer.testProxy({ url: target })).then(setStatus, (error) =>
              setStatus(message(error)),
            )
          }
        >
          Check route
        </Button>
      </div>
      <p role="status" className="text-muted">
        {status}
      </p>
    </form>
  )
}

function Account() {
  const account = useCloud((state) => state.account)
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER)
  const [status, setStatus] = useState('')

  if (!account) {
    return (
      <div className="space-y-2">
        <p className="leading-5 text-muted">
          An account is only needed for team work and monitoring. Sign in with a password in the
          Team view, or with Google here.
        </p>
        <Field label="Server address">
          <Input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} />
        </Field>
        <GoogleButton serverUrl={serverUrl} />
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <p>
        <span className="font-semibold">{account.name}</span> · {account.email}
      </p>
      <p className="break-all text-muted">{account.serverUrl}</p>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            setStatus('Waiting for your browser…')
            unwrap(cloud().connectGoogle(undefined)).then(
              () => setStatus('Google is connected.'),
              (error) => setStatus(message(error)),
            )
          }}
        >
          Connect Google
        </Button>
        <Button
          onClick={() =>
            unwrap(cloud().signOut(undefined)).then(applyCloudState, (error) =>
              setStatus(message(error)),
            )
          }
        >
          Sign out
        </Button>
      </div>
      <p role="status" className="text-muted">
        {status}
      </p>
    </div>
  )
}

function Notifications() {
  const [value, setValue] = useState<TeamNotifications>()
  const [status, setStatus] = useState('')
  useEffect(() => {
    unwrap(cloud().notifications(undefined)).then(setValue, (error) => setStatus(message(error)))
  }, [])
  if (!value) return <p className="text-muted">{status || 'Loading…'}</p>

  const save = (patch: Partial<TeamNotifications>) => {
    const { enabled, desktop } = { ...value, ...patch }
    unwrap(cloud().saveNotificationSettings({ enabled, desktop })).then(setValue, (error) =>
      setStatus(message(error)),
    )
  }
  return (
    <div className="space-y-2">
      <Check
        label="Tell me what teammates change"
        checked={value.enabled}
        onChange={(enabled) => save({ enabled })}
      />
      <Check
        label="Also show desktop notifications"
        checked={value.desktop}
        onChange={(desktop) => save({ desktop })}
      />
      <p className="leading-5 text-muted">
        Changes to shared collections and environments, people joining or leaving, and monitor
        changes. Checked while Flitzer is open and you are signed in.
      </p>
      <p role="status" className="text-muted">
        {status}
      </p>
    </div>
  )
}

function About() {
  const app = useAppInfo()
  if (app.status !== 'ready') return null
  const { info } = app
  return (
    <div className="space-y-1">
      <p className="font-semibold">Flitzer {info.version}</p>
      <p className="text-muted">
        Electron {info.versions.electron} · Chromium {info.versions.chrome} · Node{' '}
        {info.versions.node}
      </p>
      <p className="text-muted">
        Updates are installed by running a newer installer. Your data is kept.
      </p>
    </div>
  )
}

export type SettingsSection =
  'general' | 'proxy' | 'account' | 'notifications' | 'ai' | 'shortcuts' | 'about'

const SECTIONS: [SettingsSection, string][] = [
  ['general', 'General'],
  ['proxy', 'Proxy'],
  ['account', 'Account'],
  ['notifications', 'Notifications'],
  ['ai', 'AI'],
  ['shortcuts', 'Shortcuts'],
  ['about', 'About'],
]

export function SettingsDialog({
  section,
  close,
}: {
  section: SettingsSection
  close: () => void
}) {
  return (
    <Modal title="Settings" onClose={close} className="w-[38rem]">
      <Tabs defaultValue={section}>
        <TabsList>
          {SECTIONS.map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="max-h-[50vh] overflow-auto p-1 pt-3 text-xs">
          <TabsContent value="general">
            <General />
          </TabsContent>
          <TabsContent value="proxy">
            <Proxy />
          </TabsContent>
          <TabsContent value="account">
            <Account />
          </TabsContent>
          <TabsContent value="notifications">
            <Notifications />
          </TabsContent>
          <TabsContent value="ai">
            <AiSettings done={() => {}} />
          </TabsContent>
          <TabsContent value="shortcuts">
            <ul>
              {COMMANDS.filter((command) => command.shortcut).map((command) => (
                <li key={command.id} className="flex justify-between py-0.5">
                  <span>{command.title}</span>
                  <kbd className="font-mono text-muted">{formatShortcut(command.shortcut!)}</kbd>
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="about">
            <About />
          </TabsContent>
        </div>
      </Tabs>
    </Modal>
  )
}

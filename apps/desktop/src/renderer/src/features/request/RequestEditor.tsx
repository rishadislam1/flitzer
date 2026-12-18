import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { keepMine, loadTheirs, useRemoteChanges } from '@/store/cloud'
import {
  REQUEST_SECTIONS,
  useWorkspaceStore,
  type RequestDraft,
  type RequestSection,
} from '@/store/workspace'
import { AuthPanel } from './AuthPanel'
import { BodyPanel } from './BodyPanel'
import { DocsPanel } from './DocsPanel'
import { KeyValueEditor } from './KeyValueEditor'
import { ScriptsPanel } from './ScriptsPanel'
import { SettingsPanel } from './SettingsPanel'

const LABELS: Record<RequestSection, string> = {
  params: 'Params',
  auth: 'Auth',
  headers: 'Headers',
  body: 'Body',
  scripts: 'Scripts',
  settings: 'Settings',
  docs: 'Docs',
}

export function RequestEditor({ draft }: { draft: RequestDraft }) {
  const updateTab = useWorkspaceStore((state) => state.updateTab)
  const changedElsewhere = useRemoteChanges((state) => draft.id in state.changed)
  const counts: Partial<Record<RequestSection, number>> = {
    params: draft.params.filter((row) => row.enabled && row.key).length,
    headers: draft.headers.filter((row) => row.enabled && row.key).length,
    docs: draft.examples?.length,
  }

  return (
    <Tabs
      className="h-full"
      value={draft.section}
      onValueChange={(section) => updateTab(draft.id, { section: section as RequestSection })}
    >
      <TabsList aria-label="Request sections">
        {REQUEST_SECTIONS.map((section) => (
          <TabsTrigger key={section} value={section}>
            {LABELS[section]}
            {!!counts[section] && (
              <span className="rounded-full bg-accent/15 px-1.5 text-[10px]">
                {counts[section]}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {changedElsewhere && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b bg-elevated px-3 py-1 text-xs"
        >
          <span className="min-w-0 flex-1">
            A teammate changed this request while you were editing it.
          </span>
          <Button onClick={() => loadTheirs(draft.id)}>Load theirs</Button>
          <Button onClick={() => keepMine(draft.id)}>Keep my edits</Button>
        </div>
      )}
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
      <TabsContent value="body">
        <BodyPanel draft={draft} />
      </TabsContent>
      <TabsContent value="scripts">
        <ScriptsPanel draft={draft} />
      </TabsContent>
      <TabsContent value="settings">
        <SettingsPanel draft={draft} />
      </TabsContent>
      <TabsContent value="docs">
        <DocsPanel draft={draft} />
      </TabsContent>
    </Tabs>
  )
}

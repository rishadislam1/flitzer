/** What scripts need from the rest of the app: the bridge, stored variables and consent. */
import type { Variable, VariableChange } from '@flitzer/contracts'
import { confirm } from '@/features/dialogs/prompts'
import type { StepDeps } from '@/features/testing/pipeline'
import { applyChanges, type VariableSession } from '@/features/testing/variables'
import { activeEnvironment, data, pathTo, unwrap, useLibrary } from './library'

export const stepDeps: StepDeps = {
  runScript: (run) => unwrap(window.flitzer.scripts.run(run)),
  execute: (request) => unwrap(window.flitzer.http.execute(request)),
}

/** Aborts whatever a send or run is waiting for. */
export function abort(executionId: string): void {
  void window.flitzer.scripts.cancel(executionId)
  void window.flitzer.http.cancel(executionId)
}

/** The collection a saved node belongs to. */
export const rootOf = (nodeId: string | undefined) => pathTo(useLibrary.getState().nodes, nodeId)[0]

export async function loadSession(collectionId: string | undefined): Promise<VariableSession> {
  const library = useLibrary.getState()
  return {
    globals: library.globals,
    collection: collectionId ? await unwrap(data().getVariables({ id: collectionId })) : [],
    environment: activeEnvironment(library)?.variables ?? [],
    local: {},
    data: {},
  }
}

/** True when the collection's scripts may run, asking first if they came from a file. */
export async function scriptsAllowed(collectionId: string | undefined): Promise<boolean> {
  if (!collectionId || (await unwrap(data().isTrusted({ id: collectionId })))) return true
  const yes = await confirm({
    title: 'Run scripts from an imported collection?',
    message:
      'These scripts came from a file. They can read your variables and change what is sent. Run them only if you trust the source.',
    confirmLabel: 'Trust and run',
  })
  if (yes) await unwrap(data().trustScripts({ id: collectionId }))
  return yes
}

/** Writes what scripts changed. Returns a warning for changes that had nowhere to go. */
export async function persistChanges(
  changes: VariableChange[],
  collectionId: string | undefined,
): Promise<string | null> {
  const touched = (scope: VariableChange['scope']) => changes.some((item) => item.scope === scope)
  // Applied to what is stored now, so edits made during a long run are kept.
  const merge = (stored: Variable[], scope: VariableChange['scope']) =>
    applyChanges(stored, changes, scope)

  if (touched('globals')) {
    const variables = merge(useLibrary.getState().globals, 'globals')
    await unwrap(data().saveGlobals({ variables }))
    useLibrary.setState({ globals: variables })
  }
  if (touched('collection') && collectionId) {
    const stored = await unwrap(data().getVariables({ id: collectionId }))
    await unwrap(data().saveVariables({ id: collectionId, variables: merge(stored, 'collection') }))
  }
  if (touched('environment')) {
    const environment = activeEnvironment(useLibrary.getState())
    if (!environment) {
      return 'No environment is active, so environment variables were not saved.'
    }
    const { id, name } = environment
    const variables = merge(environment.variables, 'environment')
    const saved = await unwrap(data().saveEnvironment({ id, name, variables }))
    useLibrary.setState({ environments: saved.environments })
  }
  return null
}

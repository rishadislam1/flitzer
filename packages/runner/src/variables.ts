/** The variables of one send or one run, as scripts see and change them. */
import type { ScriptScope, Variable, VariableChange } from '@flitzer/contracts'

export interface VariableSession {
  globals: Variable[]
  collection: Variable[]
  environment: Variable[]
  /** Set by scripts; they last for the send, or for the run. */
  local: Record<string, string>
  /** The current row of a data file. */
  data: Record<string, string>
}

export const toValues = (variables: Variable[]): Record<string, string> =>
  Object.fromEntries(
    variables
      .filter((variable) => variable.enabled && variable.key.trim())
      .map((variable) => [variable.key.trim(), variable.value]),
  )

export const fromValues = (values: Record<string, string>): Variable[] =>
  Object.entries(values).map(([key, value]) => ({
    id: key.slice(0, 100),
    enabled: true,
    key,
    value,
    secret: false,
  }))

/** Returns a new list with one scope's changes applied. A changed secret stays secret. */
export function applyChanges(
  variables: Variable[],
  changes: VariableChange[],
  scope: ScriptScope,
): Variable[] {
  let list = variables
  for (const change of changes) {
    if (change.scope !== scope) continue
    const matches = (variable: Variable) => variable.key.trim() === change.key
    if (change.op === 'unset') list = list.filter((variable) => !matches(variable))
    else if (list.some(matches)) {
      list = list.map((variable) =>
        matches(variable) ? { ...variable, value: change.value, enabled: true } : variable,
      )
    } else {
      list = [
        ...list,
        {
          id: crypto.randomUUID(),
          enabled: true,
          key: change.key,
          value: change.value,
          secret: false,
        },
      ]
    }
  }
  return list
}

export function updateSession(session: VariableSession, changes: VariableChange[]): void {
  session.globals = applyChanges(session.globals, changes, 'globals')
  session.collection = applyChanges(session.collection, changes, 'collection')
  session.environment = applyChanges(session.environment, changes, 'environment')
  for (const change of changes) {
    if (change.scope !== 'local') continue
    if (change.op === 'set') session.local[change.key] = change.value
    else delete session.local[change.key]
  }
}

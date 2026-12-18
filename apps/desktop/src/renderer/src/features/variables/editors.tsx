/** Opens the variables dialog for each of the three scopes. */
import type { Environment, TreeNodeRecord } from '@flitzer/contracts'
import { attempt } from '@/features/collections/actions'
import { askName, confirm } from '@/features/dialogs/prompts'
import { openDialog } from '@/store/dialogs'
import { data, setActiveEnvironment, unwrap, useLibrary } from '@/store/library'
import { VariablesDialog } from './VariablesDialog'

export function editGlobals(): void {
  openDialog((close) => (
    <VariablesDialog
      title="Global variables"
      variables={useLibrary.getState().globals}
      onClose={close}
      onSave={(variables) =>
        attempt(async () => {
          await unwrap(data().saveGlobals({ variables }))
          useLibrary.setState({ globals: variables })
          close()
        })
      }
    />
  ))
}

export function editCollectionVariables(node: TreeNodeRecord) {
  return attempt(async () => {
    const stored = await unwrap(data().getVariables({ id: node.id }))
    openDialog((close) => (
      <VariablesDialog
        title={`Variables of “${node.name}”`}
        variables={stored}
        onClose={close}
        onSave={(variables) =>
          attempt(async () => {
            await unwrap(data().saveVariables({ id: node.id, variables }))
            close()
          })
        }
      />
    ))
  })
}

export function editEnvironment(environment: Environment): void {
  const { id } = environment
  openDialog((close) => (
    <VariablesDialog
      title="Environment"
      name={environment.name}
      variables={environment.variables}
      onClose={close}
      onSave={(variables, name) =>
        attempt(async () => {
          const saved = await unwrap(data().saveEnvironment({ id, name, variables }))
          useLibrary.setState({ environments: saved.environments })
          close()
        })
      }
      onDelete={() =>
        attempt(async () => {
          const yes = await confirm({
            title: 'Delete environment?',
            message: `“${environment.name}” and its variables will be deleted.`,
            confirmLabel: 'Delete',
          })
          if (!yes) return
          const left = await unwrap(data().deleteEnvironment({ id }))
          if (useLibrary.getState().activeEnvironmentId === id) setActiveEnvironment(null)
          useLibrary.setState({ environments: left.environments })
          close()
        })
      }
    />
  ))
}

export function createEnvironment() {
  return attempt(async () => {
    const name = await askName('New environment', '', 'Create')
    if (!name) return
    const saved = await unwrap(data().saveEnvironment({ id: null, name, variables: [] }))
    useLibrary.setState({ environments: saved.environments })
    setActiveEnvironment(saved.id)
    editEnvironment(saved.environments.find((item) => item.id === saved.id)!)
  })
}

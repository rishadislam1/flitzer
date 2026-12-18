/** `{{name}}` substitution. Environment beats collection, which beats global. */
import type { Variable } from '@flitzer/contracts'

const PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g

export function createResolver(...scopes: Variable[][]) {
  // Later scopes win.
  const values = new Map<string, string>()
  for (const scope of scopes) {
    for (const variable of scope) {
      const key = variable.key.trim()
      if (variable.enabled && key) values.set(key, variable.value)
    }
  }
  const missing = new Set<string>()

  const expand = (text: string, seen: string[]): string =>
    text.replace(PATTERN, (match, name: string) => {
      if (seen.includes(name)) {
        const loop = [...seen.slice(seen.indexOf(name)), name].map((n) => `{{${n}}}`)
        throw new Error(`Variables refer to each other in a loop: ${loop.join(' → ')}`)
      }
      const value = values.get(name)
      if (value === undefined) {
        missing.add(name)
        return match
      }
      return expand(value, [...seen, name])
    })

  return {
    resolve: (text: string) => expand(text, []),
    /** Call once everything is resolved. */
    assertComplete() {
      if (missing.size === 0) return
      const names = [...missing].map((name) => `{{${name}}}`).join(', ')
      throw new Error(
        `Undefined ${missing.size > 1 ? 'variables' : 'variable'}: ${names}. ` +
          'Define it in the active environment, the collection or the globals.',
      )
    },
  }
}

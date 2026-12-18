/** Turns saved requests and their examples into routes, and picks what to answer. */
import type { CollectionTree, Example } from '@flitzer/contracts'

export interface Route {
  method: string
  /** Path segments; a parameter is `{name}`. */
  segments: string[]
  examples: Example[]
}

const PARAMETER = /^(?:\{\{\s*([^{}]+?)\s*\}\}|:([A-Za-z_][\w-]*))$/

/** The path of a saved address: without scheme, host, base variable, query or fragment. */
function pathOf(url: string): string {
  const address = url.split(/[?#]/)[0]!
  return address.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/]*|\{\{[^{}]+\}\}|[^/{]*[.:][^/]*)/i, '')
}

export function segmentsOf(url: string): string[] {
  return pathOf(url)
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      const parameter = PARAMETER.exec(segment)
      return parameter ? `{${parameter[1] ?? parameter[2]}}` : segment
    })
}

export const pathLabel = (route: Route) => `/${route.segments.join('/')}`

/** Requests with at least one example. Two with the same method and path share a route. */
export function routesFrom(tree: CollectionTree): Route[] {
  const routes = new Map<string, Route>()
  const visit = (node: CollectionTree) => {
    const definition = node.definition
    if (definition?.examples?.length) {
      const segments = segmentsOf(definition.url)
      // Parameter names do not make two paths different.
      const shape = segments.map((s) => (s.startsWith('{') ? '{}' : s)).join('/')
      const key = `${definition.method} ${shape}`
      const existing = routes.get(key)
      if (existing) existing.examples.push(...definition.examples)
      else {
        routes.set(key, {
          method: definition.method,
          segments,
          examples: [...definition.examples],
        })
      }
    }
    node.children?.forEach(visit)
  }
  visit(tree)
  return [...routes.values()]
}

function match(route: Route, parts: string[]): Record<string, string> | null {
  if (route.segments.length !== parts.length) return null
  const values: Record<string, string> = {}
  for (const [index, segment] of route.segments.entries()) {
    if (segment.startsWith('{')) values[segment.slice(1, -1)] = parts[index]!
    else if (segment !== parts[index]) return null
  }
  return values
}

export interface Matched {
  route: Route
  params: Record<string, string>
}

/** Fixed segments beat parameters: `/users/me` wins over `/users/{id}`. */
export function findRoute(
  routes: Route[],
  method: string,
  path: string,
): Matched | { allowed: string[] } {
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
  const fixed = (route: Route) => route.segments.filter((s) => !s.startsWith('{')).length
  const found = routes
    .flatMap((route) => {
      const params = match(route, parts)
      return params ? [{ route, params }] : []
    })
    .sort((a, b) => fixed(b.route) - fixed(a.route))
  const wanted = method === 'HEAD' ? ['HEAD', 'GET'] : [method]
  for (const name of wanted) {
    const hit = found.find((item) => item.route.method === name)
    if (hit) return hit
  }
  return { allowed: [...new Set(found.map((item) => item.route.method))] }
}

/**
 * The caller may name an example or a status with headers, as with Postman's mock servers.
 * Otherwise the example whose query matches best wins, then the first successful one.
 */
export function chooseExample(
  examples: Example[],
  wanted: { name?: string; status?: string },
  query: URLSearchParams,
): Example | undefined {
  if (wanted.name) return examples.find((item) => item.name === wanted.name)
  if (wanted.status) return examples.find((item) => String(item.status) === wanted.status)

  const score = (item: Example) => {
    const expected = [...new URLSearchParams(item.requestQuery ?? '')]
    if (expected.length === 0) return 0
    return expected.every(([key, value]) => query.getAll(key).includes(value))
      ? expected.length
      : -1
  }
  const fitting = examples.map((item) => ({ item, score: score(item) }))
  const best = Math.max(...fitting.map((entry) => entry.score))
  const candidates = fitting.filter((entry) => entry.score === best).map((entry) => entry.item)
  return candidates.find((item) => item.status < 300) ?? candidates[0]
}

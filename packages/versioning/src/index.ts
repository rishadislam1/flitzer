/**
 * What changed between two states of a collection, or between two responses. No I/O.
 * Callers pass collections with credentials already removed: everything here may be shown.
 */
import type { CollectionTree, RequestDefinition } from '@flitzer/contracts'

export type ChangeType = 'added' | 'removed' | 'changed' | 'renamed'

export interface Change {
  type: ChangeType
  /** Folder path and name. */
  path: string
  from: string | null
  /** Someone relying on the previous state could stop working. */
  breaking: boolean
  details: string[]
}

interface Entry {
  path: string
  node: CollectionTree
}

/** Every folder and request by its path. Siblings of the same name are numbered. */
function entries(tree: CollectionTree): Map<string, Entry> {
  const found = new Map<string, Entry>()
  const walk = (node: CollectionTree, prefix: string) => {
    for (const child of node.children ?? []) {
      const base = prefix ? `${prefix} / ${child.name}` : child.name
      let path = base
      for (let n = 2; found.has(path); n++) path = `${base} (${n})`
      found.set(path, { path, node: child })
      walk(child, path)
    }
  }
  walk(tree, '')
  return found
}

const quote = (text: string) => (text.length > 120 ? `${text.slice(0, 119)}…` : text)

type Rows = RequestDefinition['headers']
const enabled = (rows: Rows) =>
  new Map(rows.filter((row) => row.enabled && row.key).map((row) => [row.key, row.value]))

function rowChanges(label: string, before: Rows, after: Rows): string[] {
  const old = enabled(before)
  const now = enabled(after)
  const lines: string[] = []
  for (const [key, value] of old) {
    if (!now.has(key)) lines.push(`${label} ${key} removed`)
    else if (now.get(key) !== value) {
      lines.push(`${label} ${key}: ${quote(value)} → ${quote(now.get(key)!)}`)
    }
  }
  for (const [key, value] of now) {
    if (!old.has(key)) lines.push(`${label} ${key} added: ${quote(value)}`)
  }
  return lines
}

/** The address without its query, which is compared as parameters. */
const address = (url: string) => url.split('?')[0]!

function requestChanges(before: RequestDefinition, after: RequestDefinition) {
  const details: string[] = []
  let breaking = false
  if (before.method !== after.method) {
    details.push(`Method ${before.method} → ${after.method}`)
    breaking = true
  }
  if (before.url !== after.url) {
    details.push(`URL ${quote(before.url)} → ${quote(after.url)}`)
    breaking ||= address(before.url) !== address(after.url)
  }
  details.push(...rowChanges('Parameter', before.params, after.params))
  details.push(...rowChanges('Header', before.headers, after.headers))
  // A parameter or header that callers sent and no longer do changes the contract.
  breaking ||= details.some((line) => /^(Parameter|Header) .* removed$/.test(line))
  if (before.auth.type !== after.auth.type) {
    details.push(`Authorization ${before.auth.type} → ${after.auth.type}`)
    breaking = true
  } else if (JSON.stringify(before.auth) !== JSON.stringify(after.auth)) {
    details.push('Authorization settings changed')
  }
  if (before.body.type !== after.body.type) {
    details.push(`Body ${before.body.type} → ${after.body.type}`)
    breaking = true
  } else if (JSON.stringify(before.body) !== JSON.stringify(after.body)) {
    details.push('Body changed')
  }
  if (before.scripts.preRequest !== after.scripts.preRequest) {
    details.push('Pre-request script changed')
  }
  if (before.scripts.postResponse !== after.scripts.postResponse) {
    details.push('Tests changed')
  }
  if (JSON.stringify(before.settings) !== JSON.stringify(after.settings)) {
    details.push('Settings changed')
  }
  if (JSON.stringify(before.examples ?? []) !== JSON.stringify(after.examples ?? [])) {
    details.push('Saved examples changed')
  }
  return { details, breaking }
}

/** A request's content without its name, to recognise it after a rename or move. */
const fingerprint = (node: CollectionTree) =>
  node.definition ? JSON.stringify(node.definition) : null

export function diffTrees(before: CollectionTree, after: CollectionTree): Change[] {
  const old = entries(before)
  const now = entries(after)
  const changes: Change[] = []
  if (JSON.stringify(before.variables ?? []) !== JSON.stringify(after.variables ?? [])) {
    changes.push({
      type: 'changed',
      path: 'Collection variables',
      from: null,
      breaking: false,
      details: rowChanges('Variable', before.variables ?? [], after.variables ?? []),
    })
  }

  const gone = [...old.values()].filter((entry) => !now.has(entry.path))
  for (const entry of now.values()) {
    const previous = old.get(entry.path)
    if (previous) {
      if (previous.node.definition && entry.node.definition) {
        const { details, breaking } = requestChanges(
          previous.node.definition,
          entry.node.definition,
        )
        if (details.length) {
          changes.push({ type: 'changed', path: entry.path, from: null, breaking, details })
        }
      }
      continue
    }
    const print = fingerprint(entry.node)
    const match = print ? gone.findIndex((item) => fingerprint(item.node) === print) : -1
    if (match >= 0) {
      const [source] = gone.splice(match, 1)
      changes.push({
        type: 'renamed',
        path: entry.path,
        from: source!.path,
        breaking: false,
        details: [],
      })
    } else if (entry.node.definition) {
      const { method, url } = entry.node.definition
      changes.push({
        type: 'added',
        path: entry.path,
        from: null,
        breaking: false,
        details: [`${method} ${quote(url)}`],
      })
    }
  }
  for (const entry of gone) {
    if (!entry.node.definition) continue
    const { method, url } = entry.node.definition
    changes.push({
      type: 'removed',
      path: entry.path,
      from: null,
      breaking: true,
      details: [`${method} ${quote(url)}`],
    })
  }
  return changes
}

/** The next version after `previous`, by how much changed. */
export function suggestVersion(previous: string | null, changes: Change[]): string {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(previous ?? '')
  if (!match) return '1.0.0'
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (changes.some((change) => change.breaking)) return `${major + 1}.0.0`
  if (changes.some((change) => change.type === 'added')) return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

export function changelog(title: string, changes: Change[]): string {
  const section = (heading: string, list: Change[]) =>
    list.length
      ? [
          `### ${heading}`,
          ...list.flatMap((change) => [
            `- ${change.from ? `${change.from} → ` : ''}${change.path}`,
            ...change.details.map((detail) => `  - ${detail}`),
          ]),
          '',
        ]
      : []
  const rest = changes.filter((change) => !change.breaking)
  return [
    `## ${title}`,
    '',
    ...(changes.length ? [] : ['No changes.', '']),
    ...section(
      'Breaking',
      changes.filter((change) => change.breaking),
    ),
    ...section(
      'Added',
      rest.filter((change) => change.type === 'added'),
    ),
    ...section(
      'Changed',
      rest.filter((change) => change.type !== 'added'),
    ),
  ].join('\n')
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

const MAX_CELLS = 4_000_000

/** A line diff. Very large differences are shown as one block removed and one added. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++
  }
  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const same = (text: string): DiffLine => ({ kind: 'same', text })
  const removed = (text: string): DiffLine => ({ kind: 'removed', text })
  const added = (text: string): DiffLine => ({ kind: 'added', text })

  let middle: DiffLine[]
  if (x.length * y.length > MAX_CELLS) {
    middle = [...x.map(removed), ...y.map(added)]
  } else {
    const width = y.length + 1
    const lengths = new Uint32Array((x.length + 1) * width)
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        lengths[i * width + j] =
          x[i] === y[j]
            ? lengths[(i + 1) * width + j + 1]! + 1
            : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!)
      }
    }
    middle = []
    let i = 0
    let j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push(same(x[i]!))
        i++
        j++
      } else if (
        i < x.length &&
        (j === y.length || lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!)
      ) {
        middle.push(removed(x[i++]!))
      } else {
        middle.push(added(y[j++]!))
      }
    }
  }
  return [...a.slice(0, start).map(same), ...middle, ...a.slice(a.length - end).map(same)]
}

/** JSON is laid out with sorted keys, so that order alone is not a difference. */
export function comparableBody(text: string): string {
  const sort = (value: unknown, depth: number): unknown => {
    if (depth > 100 || value === null || typeof value !== 'object') return value
    if (Array.isArray(value)) return value.map((item) => sort(item, depth + 1))
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sort(item, depth + 1)]),
    )
  }
  try {
    return JSON.stringify(sort(JSON.parse(text), 0), null, 2)
  } catch {
    return text
  }
}

export interface Snapshot {
  status: number
  timeMs: number
  sizeBytes: number
  headers: [string, string][]
  body: string
}

/** Headers that differ between any two answers and say nothing about the API. */
const VOLATILE = new Set(['date', 'age', 'x-request-id', 'etag', 'set-cookie'])

export function compareResponses(before: Snapshot, after: Snapshot) {
  const map = (headers: [string, string][]) => {
    const out = new Map<string, string>()
    for (const [name, value] of headers) {
      const key = name.toLowerCase()
      if (VOLATILE.has(key)) continue
      out.set(key, out.has(key) ? `${out.get(key)}, ${value}` : value)
    }
    return out
  }
  const old = map(before.headers)
  const now = map(after.headers)
  const headers = [...new Set([...old.keys(), ...now.keys()])].sort().flatMap((name) => {
    const [from, to] = [old.get(name) ?? null, now.get(name) ?? null]
    return from === to ? [] : [{ name, before: from, after: to }]
  })
  const body = diffLines(comparableBody(before.body), comparableBody(after.body))
  return {
    statusChanged: before.status !== after.status,
    timeDeltaMs: Math.round(after.timeMs - before.timeMs),
    sizeDeltaBytes: after.sizeBytes - before.sizeBytes,
    headers,
    body,
    sameBody: body.every((line) => line.kind === 'same'),
  }
}

/**
 * Synchronization of one workspace: pull what changed on the server, then push what changed here.
 * Local changes are found by comparing with the copy both sides last agreed on, so nothing has to
 * be recorded while offline and nothing is lost if the app closes. Disagreements are kept, not
 * decided.
 */
import type { Link, ServerCopy, SharedCopy, Storage, SyncKind } from '@flitzer/storage'
import { addsScripts, mergeContent, sameShared, sharedContent, toShared } from './shared'

export interface Change extends SharedCopy {
  baseVersion: number
  deleted: boolean
}

export interface SyncApi {
  pull(
    workspaceId: string,
    since: number,
  ): Promise<{ cursor: number; hasMore: boolean; items: ServerCopy[] }>
  push(
    workspaceId: string,
    changes: Change[],
  ): Promise<{
    results: {
      id: string
      status: 'applied' | 'conflict' | 'rejected'
      code: string | null
      current: ServerCopy | null
    }[]
  }>
}

type Store = Pick<Storage, 'sync' | 'nodes'>

const BATCH = 100
const BATCH_CHARACTERS = 1_500_000

/** The server's copy in the same shape as a local one. Undefined if it cannot be used. */
function readable(item: ServerCopy): ServerCopy | undefined {
  try {
    return { ...item, content: sharedContent(item.kind, JSON.parse(item.content)) }
  } catch {
    return undefined
  }
}

/** Only the fields that are sent back: the server refuses any it does not know. */
const baseOf = ({ id, kind, parentId, name, position, content }: ServerCopy): SharedCopy => ({
  id,
  kind,
  parentId,
  name,
  position,
  content,
})

function sharedMap({ sync }: Store, workspaceId: string): Map<string, SharedCopy> {
  return new Map(sync.shared(workspaceId).map((record) => [record.id, toShared(record)]))
}

/** Writes a server copy locally, keeping secrets and files that only this computer has. */
function apply(store: Store, copy: SharedCopy): void {
  const local = store.sync.get(copy.id, copy.kind)?.content as Record<string, unknown> | undefined
  const content = mergeContent(copy.kind, copy.content, local)
  const scripted = copy.kind === 'request' && addsScripts(content, local)
  store.sync.put({ ...copy, content })
  // Scripts from someone else do not run until the user has looked at them.
  if (scripted) {
    let top =
      store.sync.get(copy.parentId!, 'folder') ?? store.sync.get(copy.parentId!, 'collection')
    while (top?.parentId) {
      top = store.sync.get(top.parentId, 'folder') ?? store.sync.get(top.parentId, 'collection')
    }
    if (top) store.nodes.distrust(top.id)
  }
}

/** The ids above an item, following `parentOf`. */
function above(id: string, parentOf: (id: string) => string | null | undefined): string[] {
  const chain: string[] = []
  for (let next = parentOf(id); next && !chain.includes(next); next = parentOf(next)) {
    chain.push(next)
  }
  return chain
}

async function pull(store: Store, api: SyncApi, workspaceId: string, since: number) {
  const incoming = new Map<string, ServerCopy>()
  let cursor = since
  for (let more = true; more;) {
    const page = await api.pull(workspaceId, cursor)
    for (const item of page.items) incoming.set(item.id, item)
    cursor = page.cursor
    more = page.hasMore
  }
  if (!incoming.size) return false

  let changed = false
  store.sync.transaction(() => {
    const links = new Map(store.sync.links(workspaceId).map((link) => [link.itemId, link]))
    const local = sharedMap(store, workspaceId)
    const link = (item: ServerCopy, patch: Partial<Link>) => {
      const next: Link = {
        workspaceId,
        itemId: item.id,
        kind: item.kind,
        version: item.version,
        base: baseOf(item),
        conflict: null,
        problem: null,
        ...patch,
      }
      links.set(item.id, next)
      store.sync.saveLink(next)
      changed = true
    }
    const conflict = (item: ServerCopy, known: Link | undefined) =>
      link(item, {
        version: known?.version ?? 0,
        base: known?.base ?? null,
        conflict: item,
      })
    const stale = (item: ServerCopy, known: Link | undefined) =>
      known && !known.conflict && item.version <= known.version

    // Parents must exist before their children, whatever order they changed in.
    let waiting = [...incoming.values()]
      .filter((item) => !item.deleted)
      .map(readable)
      .filter((item) => item !== undefined)
    for (let progressed = true; progressed;) {
      progressed = false
      const later: ServerCopy[] = []
      for (const item of waiting) {
        const known = links.get(item.id)
        if (stale(item, known)) continue
        if (known?.conflict) {
          link(item, { ...known, conflict: item })
          continue
        }
        const mine = local.get(item.id) ?? (known ? undefined : localCopy(store, item))
        const changedHere = known?.base ? !mine || !sameShared(mine, known.base) : !!mine
        if (mine && sameShared(mine, item)) link(item, {})
        else if (changedHere) conflict(item, known)
        else if (
          item.parentId &&
          !store.sync.get(item.parentId, 'folder') &&
          !store.sync.get(item.parentId, 'collection')
        ) {
          later.push(item)
          continue
        } else {
          apply(store, item)
          link(item, {})
          local.set(item.id, baseOf(item))
        }
        progressed = true
      }
      waiting = later
    }

    // Deletions, outermost first, so a disagreement covers everything inside it.
    const parentOf = (id: string) => local.get(id)?.parentId
    const unsent = (id: string) => {
      const mine = local.get(id)!
      const base = links.get(id)?.base
      return !base || !sameShared(mine, base)
    }
    const deletions = [...incoming.values()]
      .filter((item) => item.deleted)
      .sort((a, b) => above(a.id, parentOf).length - above(b.id, parentOf).length)
    const disputed = new Set<string>()
    const removals: ServerCopy[] = []
    for (const item of deletions) {
      const known = links.get(item.id)
      if (!known || stale(item, known)) continue
      if (!local.has(item.id)) {
        store.sync.deleteLink(workspaceId, item.id)
        changed = true
        continue
      }
      const inside = [...local.keys()].filter((id) => above(id, parentOf).includes(item.id))
      if (
        known.conflict ||
        above(item.id, parentOf).some((id) => disputed.has(id)) ||
        [item.id, ...inside].some(unsent)
      ) {
        disputed.add(item.id)
        conflict(item, known)
      } else removals.push(item)
    }
    for (const item of removals.reverse()) {
      store.sync.remove(item.id, item.kind)
      store.sync.deleteLink(workspaceId, item.id)
      changed = true
    }
    store.sync.setCursor(workspaceId, cursor)
  })
  return changed
}

function localCopy(store: Store, item: ServerCopy): SharedCopy | undefined {
  const record = store.sync.get(item.id, item.kind)
  return record && toShared(record)
}

/** What has to be sent, parents first and deletions last. */
export function pending(store: Store, workspaceId: string): Change[] {
  const local = sharedMap(store, workspaceId)
  const links = new Map(store.sync.links(workspaceId).map((link) => [link.itemId, link]))
  const localParent = (id: string) => local.get(id)?.parentId
  const baseParent = (id: string) =>
    (links.get(id)?.base ?? links.get(id)?.conflict)?.parentId ?? local.get(id)?.parentId
  const disputed = [...links.values()].filter((link) => link.conflict).map((link) => link.itemId)
  // A deletion must wait while something inside is disputed, or it would take that with it.
  const holdsDispute = new Set(disputed.flatMap((id) => above(id, baseParent)))

  const upserts: Change[] = []
  for (const [id, mine] of local) {
    const known = links.get(id)
    if (known?.conflict || above(id, localParent).some((up) => links.get(up)?.conflict)) continue
    if (known?.base && sameShared(mine, known.base)) continue
    upserts.push({ ...mine, baseVersion: known?.version ?? 0, deleted: false })
  }
  upserts.sort((a, b) => above(a.id, localParent).length - above(b.id, localParent).length)

  const deletes: Change[] = []
  for (const known of links.values()) {
    if (local.has(known.itemId) || known.conflict || holdsDispute.has(known.itemId)) continue
    if (!known.base) store.sync.deleteLink(workspaceId, known.itemId)
    else deletes.push({ ...known.base, baseVersion: known.version, deleted: true })
  }
  return [...upserts, ...deletes]
}

async function push(store: Store, api: SyncApi, workspaceId: string) {
  const changes = pending(store, workspaceId)
  let changed = false
  for (let start = 0; start < changes.length;) {
    const batch: Change[] = []
    for (let size = 0; start < changes.length && batch.length < BATCH; start++) {
      size += changes[start]!.content.length
      if (batch.length && size > BATCH_CHARACTERS) break
      batch.push(changes[start]!)
    }
    const { results } = await api.push(workspaceId, batch)
    store.sync.transaction(() => {
      const links = new Map(store.sync.links(workspaceId).map((link) => [link.itemId, link]))
      results.forEach((result, index) => {
        const { baseVersion: _baseVersion, deleted, ...sent } = batch[index]!
        const known = links.get(sent.id)
        const keep = {
          workspaceId,
          itemId: sent.id,
          kind: sent.kind,
          version: known?.version ?? 0,
          base: known?.base ?? null,
          conflict: null,
          problem: null,
        }
        if (result.status === 'applied') {
          if (deleted) store.sync.deleteLink(workspaceId, sent.id)
          else store.sync.saveLink({ ...keep, version: result.current!.version, base: sent })
          changed = true
        } else if (result.status === 'conflict') {
          const theirs = readable(result.current!) ?? result.current!
          store.sync.saveLink({ ...keep, conflict: theirs })
          changed = true
        } else {
          changed ||= known?.problem !== result.code
          store.sync.saveLink({ ...keep, problem: result.code })
        }
      })
    })
  }
  return changed
}

export async function syncWorkspace(store: Store, api: SyncApi, workspaceId: string) {
  const since = store.sync.workspaces().find((w) => w.id === workspaceId)?.cursor ?? 0
  const pulled = await pull(store, api, workspaceId, since)
  const pushed = await push(store, api, workspaceId)
  return pulled || pushed
}

/** Starts sharing a local collection or environment. The next sync uploads it. */
export function share(store: Store, workspaceId: string, kind: SyncKind, id: string): void {
  if (store.sync.links().some((link) => link.itemId === id)) {
    throw new Error('This is already shared.')
  }
  store.sync.saveLink({
    workspaceId,
    itemId: id,
    kind,
    version: 0,
    base: null,
    conflict: null,
    problem: null,
  })
}

/**
 * Settles a disagreement. "mine" sends the local state over the server's; "theirs" takes the
 * server's. What is inside the item, and the deleted folders above it, go the same way.
 */
export function resolve(
  store: Store,
  workspaceId: string,
  itemId: string,
  choice: 'mine' | 'theirs',
): void {
  store.sync.transaction(() => {
    const links = new Map(store.sync.links(workspaceId).map((link) => [link.itemId, link]))
    const local = sharedMap(store, workspaceId)
    const parentOf = (id: string) => {
      const link = links.get(id)
      return (link?.base ?? link?.conflict)?.parentId ?? local.get(id)?.parentId
    }
    const ids = [...new Set([...links.keys(), ...local.keys()])]
    const inside = ids.filter((id) => above(id, parentOf).includes(itemId))
    const outside = above(itemId, parentOf).filter(
      (id) => links.get(id)?.conflict || (links.get(id)?.base && !local.has(id)),
    )
    // Outermost first, so parents exist when children are written.
    const affected = [...outside, itemId, ...inside].sort(
      (a, b) => above(a, parentOf).length - above(b, parentOf).length,
    )

    for (const id of affected) {
      const link = links.get(id)
      if (choice === 'mine') {
        if (!link) continue
        const theirs = link.conflict
        store.sync.saveLink({
          ...link,
          version: theirs?.version ?? link.version,
          base: theirs ? (theirs.deleted ? null : baseOf(theirs)) : link.base,
          conflict: null,
          problem: null,
        })
        continue
      }
      const theirs = link?.conflict
      const target = theirs ? (theirs.deleted ? null : baseOf(theirs)) : (link?.base ?? null)
      if (target) {
        apply(store, target)
        store.sync.saveLink({
          ...link!,
          version: theirs?.version ?? link!.version,
          base: target,
          conflict: null,
          problem: null,
        })
      } else {
        const kind = link?.kind ?? local.get(id)!.kind
        store.sync.remove(id, kind)
        store.sync.deleteLink(workspaceId, id)
      }
    }
    // Look at everything again, so nothing skipped while disputed stays missing.
    if (choice === 'theirs') store.sync.setCursor(workspaceId, 0)
  })
}

/** Puts an earlier version's name and content back, as a new change to be sent. */
export function restore(
  store: Store,
  workspaceId: string,
  itemId: string,
  version: { name: string; content: string },
): void {
  const link = store.sync.links(workspaceId).find((l) => l.itemId === itemId)
  const current = link && store.sync.get(itemId, link.kind)
  if (!current) throw new Error('That item is no longer here.')
  apply(store, { ...toShared(current), name: version.name, content: version.content })
}

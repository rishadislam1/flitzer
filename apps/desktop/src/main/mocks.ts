/** The mock servers that are running, one per collection at most. */
import type { MockConfig, MockStatus } from '@flitzer/contracts'
import { pathLabel, routesFrom, startMockServer, type MockServer, type Route } from '@flitzer/mock'
import { StorageError, type Storage } from '@flitzer/storage'

export function createMockHost(storage: Storage) {
  const running = new Map<string, { server: MockServer; routes: () => Route[] }>()

  /** Routes and variables, read again only after something was saved. */
  function reader(collectionId: string) {
    let cache: { revision: number; routes: Route[]; variables: Record<string, string> } | undefined
    return () => {
      const revision = storage.revision()
      if (cache?.revision !== revision) {
        const tree = storage.readTree(collectionId)
        const variables = Object.fromEntries(
          (tree.variables ?? [])
            // Secrets are never written into an answer.
            .filter((item) => item.enabled && !item.secret && item.key)
            .map((item) => [item.key, item.value]),
        )
        cache = { revision, routes: routesFrom(tree), variables }
      }
      return cache
    }
  }

  const status = (collectionId: string): MockStatus => {
    const { server, routes } = running.get(collectionId)!
    return {
      collectionId,
      url: server.url,
      routes: routes().map((route) => ({
        method: route.method,
        path: pathLabel(route),
        examples: route.examples.length,
      })),
      log: server.log(),
    }
  }

  const stop = async (collectionId: string) => {
    const entry = running.get(collectionId)
    running.delete(collectionId)
    await entry?.server.close()
  }

  /** Servers of collections that were deleted are stopped. */
  const prune = async () => {
    const existing = new Set(storage.nodes.list().map((node) => node.id))
    await Promise.all([...running.keys()].filter((id) => !existing.has(id)).map(stop))
  }

  return {
    async start(collectionId: string, config: MockConfig): Promise<MockStatus> {
      await stop(collectionId)
      storage.nodes.saveMockConfig(collectionId, config)
      const read = reader(collectionId)
      try {
        const server = await startMockServer({
          config,
          routes: () => read().routes,
          variables: () => read().variables,
        })
        running.set(collectionId, { server, routes: () => read().routes })
      } catch (error) {
        // Its message is written for the user.
        throw new StorageError(error instanceof Error ? error.message : 'Could not start')
      }
      return status(collectionId)
    },
    stop,
    prune,
    async list(): Promise<MockStatus[]> {
      await prune()
      return [...running.keys()].map(status)
    },
    async dispose(): Promise<void> {
      await Promise.all([...running.keys()].map(stop))
    },
  }
}

export type MockHost = ReturnType<typeof createMockHost>

/** Local mock servers, as the interface sees them. */
import { z } from 'zod'
import { mockConfigSchema } from './data'

export const mockStartSchema = z.strictObject({ collectionId: z.uuid(), config: mockConfigSchema })
export const mockStopSchema = z.strictObject({ collectionId: z.uuid() })

export const mockStatusSchema = z.strictObject({
  collectionId: z.uuid(),
  url: z.string(),
  routes: z.array(z.strictObject({ method: z.string(), path: z.string(), examples: z.int() })),
  /** The latest requests, newest last. Headers and bodies are not recorded. */
  log: z.array(
    z.strictObject({ at: z.string(), method: z.string(), path: z.string(), status: z.int() }),
  ),
})

export type MockStatus = z.infer<typeof mockStatusSchema>

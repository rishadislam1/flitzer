/** The answer that others are compared with, kept while the app runs. */
import type { HttpResponse } from '@flitzer/contracts'
import type { Snapshot } from '@flitzer/versioning'
import { create } from 'zustand'

export const text = (response: HttpResponse) =>
  response.body.encoding === 'base64' ? '(binary body)' : response.body.preview

export const snapshot = (response: HttpResponse): Snapshot => ({
  status: response.status,
  timeMs: response.timings.totalMs,
  sizeBytes: response.body.sizeBytes,
  headers: response.headers,
  body: text(response),
})

export interface Baseline extends Snapshot {
  label: string
}

export const useBaseline = create<{ baseline: Baseline | null }>()(() => ({ baseline: null }))

export const toBaseline = (response: HttpResponse): Baseline => ({
  ...snapshot(response),
  label: `${response.status} from ${response.url} at ${new Date().toLocaleTimeString()}`,
})

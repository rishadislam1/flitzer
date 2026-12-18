import type { HttpMethod } from '@/store/workspace'

/** Color is a hint only: the method name is always shown as text. */
export const METHOD_COLOR: Record<HttpMethod, string> = {
  GET: 'text-method-get',
  POST: 'text-method-post',
  PUT: 'text-method-put',
  PATCH: 'text-method-patch',
  DELETE: 'text-method-delete',
  HEAD: 'text-method-other',
  OPTIONS: 'text-method-other',
}

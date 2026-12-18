import type { FlitzerApi } from '@flitzer/contracts'

declare global {
  interface Window {
    flitzer: FlitzerApi
  }
}

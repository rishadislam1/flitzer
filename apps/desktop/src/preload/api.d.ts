import type { ForgeApi } from '@apiforge/contracts'

declare global {
  interface Window {
    forge: ForgeApi
  }
}

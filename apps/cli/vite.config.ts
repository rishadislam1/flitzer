import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// One self-contained file: CI needs Node and dist/, nothing to install.
export default defineConfig({
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist',
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'src/main.ts') },
      output: { entryFileNames: 'flitzer.mjs', codeSplitting: false },
    },
  },
  ssr: { noExternal: true },
})

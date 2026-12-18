import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Everything is bundled, so the image needs Node and the dist folder and nothing else.
export default defineConfig({
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'src/main.ts'),
        worker: resolve(import.meta.dirname, 'src/worker.ts'),
      },
      output: { entryFileNames: '[name].js' },
    },
  },
  ssr: { noExternal: true },
})

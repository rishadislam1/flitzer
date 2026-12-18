import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import path from 'node:path'

// Everything is bundled, so the packaged app ships no node_modules.
export default defineConfig({
  main: {
    build: { externalizeDeps: false },
  },
  preload: {
    build: {
      externalizeDeps: false,
      // A sandboxed preload must be a single CommonJS file.
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    build: { minify: true },
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src/renderer/src') } },
    plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
  },
})

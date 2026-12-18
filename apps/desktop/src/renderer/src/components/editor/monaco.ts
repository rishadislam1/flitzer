/** Monaco, limited to the languages the app shows. Loaded on demand: it is large. */
import * as monaco from 'monaco-editor/editor/editor.api.js'
// All editor features: picking a few leaves services unregistered and errors in the console.
import 'monaco-editor/features/register.all.js'
import 'monaco-editor/languages/definitions/graphql/register.js'
import 'monaco-editor/languages/definitions/html/register.js'
import 'monaco-editor/languages/definitions/javascript/register.js'
import 'monaco-editor/languages/definitions/xml/register.js'
import 'monaco-editor/languages/features/json/register.js'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'

self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()),
}

/** Uses the app's own tokens so the editor matches the theme around it. */
export function applyEditorTheme(dark: boolean): void {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  // Monaco accepts hex only; the tokens are oklch.
  const hex = (token: string) => {
    canvas.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
    canvas.fillRect(0, 0, 1, 1)
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
    return `#${[r!, g!, b!].map((part) => part.toString(16).padStart(2, '0')).join('')}`
  }
  monaco.editor.defineTheme('flitzer', {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: { 'editor.background': hex('--background') },
  })
  monaco.editor.setTheme('flitzer')
}

export { monaco }

import { useEffect, useRef } from 'react'
import { applyEditorTheme, monaco } from './monaco'

export interface CodeEditorProps {
  value: string
  language: 'json' | 'xml' | 'html' | 'javascript' | 'graphql' | 'plaintext'
  label: string
  readOnly?: boolean
  onChange?: (value: string) => void
}

export default function CodeEditor({
  value,
  language,
  label,
  readOnly = false,
  onChange,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<ReturnType<typeof monaco.editor.create>>(null)
  const changed = useRef(onChange)
  useEffect(() => {
    changed.current = onChange
  }, [onChange])

  useEffect(() => {
    const dark = () => document.documentElement.classList.contains('dark')
    applyEditorTheme(dark())
    const created = monaco.editor.create(host.current!, {
      automaticLayout: true,
      fontSize: 12,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      tabSize: 2,
      // The suggestion and hover boxes must not be clipped by the panel.
      fixedOverflowWidgets: true,
    })
    editor.current = created
    const subscription = created.onDidChangeModelContent(() =>
      changed.current?.(created.getValue()),
    )
    // Ctrl+Enter sends the request, so take it away from the editor's "insert line below".
    monaco.editor.addKeybindingRule({
      keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
      command: null,
    })
    const observer = new MutationObserver(() => applyEditorTheme(dark()))
    observer.observe(document.documentElement, { attributeFilter: ['class'] })
    return () => {
      observer.disconnect()
      subscription.dispose()
      created.getModel()?.dispose()
      created.dispose()
    }
  }, [])

  useEffect(() => {
    const current = editor.current!
    monaco.editor.setModelLanguage(current.getModel()!, language)
    current.updateOptions({ readOnly, ariaLabel: label, wordWrap: readOnly ? 'on' : 'off' })
    // Only for outside changes: resetting on each keystroke would lose the cursor.
    if (current.getValue() !== value) current.setValue(value)
  }, [value, language, readOnly, label])

  return <div ref={host} className="h-full min-h-0" />
}

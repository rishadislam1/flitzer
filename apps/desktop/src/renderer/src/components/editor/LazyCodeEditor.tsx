import { lazy, Suspense } from 'react'
import { LoadingState } from '@/components/ui/states'
import type { CodeEditorProps } from './CodeEditor'

const CodeEditor = lazy(() => import('./CodeEditor'))

export function LazyCodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<LoadingState label="Loading editor…" />}>
      <CodeEditor {...props} />
    </Suspense>
  )
}

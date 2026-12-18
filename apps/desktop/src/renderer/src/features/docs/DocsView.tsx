/** The documentation of a collection or folder, generated from what is saved. */
import { documentation, toHtml, toMarkdown, type DocNode } from '@flitzer/interchange/docs'
import { Download, Pencil, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { ErrorState, LoadingState } from '@/components/ui/states'
import { attempt } from '@/features/collections/actions'
import { METHOD_COLOR } from '@/features/request/method'
import { cn } from '@/lib/utils'
import { data, unwrap, useLibrary } from '@/store/library'
import { useViews } from '@/store/views'

export function DocsView({ id }: { id: string }) {
  // Saving anything replaces the node list, which reads the documentation again.
  const nodes = useLibrary((state) => state.nodes)
  const close = useViews((state) => state.close)
  const [doc, setDoc] = useState<DocNode>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let current = true
    unwrap(data().getDocs({ id }))
      .then(({ tree }) => current && setDoc(documentation(tree)))
      .catch((failure: Error) => current && setError(failure.message))
    return () => {
      current = false
    }
  }, [id, nodes, version])

  const save = (format: 'html' | 'md') =>
    void attempt(async () => {
      const content = format === 'html' ? toHtml(doc!) : toMarkdown(doc!)
      await unwrap(window.flitzer.reports.save({ format, name: doc!.name, content }))
    })

  return (
    <section aria-label="Documentation" className="flex h-full min-h-0 flex-col">
      <header className="flex h-9 shrink-0 items-center gap-1 border-b px-3 text-xs">
        <h2 className="flex-1 truncate font-medium">Documentation: {doc?.name}</h2>
        {doc && (
          <>
            <Button variant="ghost" onClick={() => save('html')}>
              <Download />
              HTML
            </Button>
            <Button variant="ghost" onClick={() => save('md')}>
              <Download />
              Markdown
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon" aria-label="Close documentation" onClick={close}>
          <X />
        </Button>
      </header>
      {error ? (
        <ErrorState title="Could not load the documentation" message={error} />
      ) : !doc ? (
        <LoadingState label="Writing documentation…" />
      ) : (
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Contents" className="w-48 shrink-0 overflow-auto border-r p-2 text-xs">
            <Contents node={doc} />
          </nav>
          <article className="min-w-0 flex-1 space-y-4 overflow-auto p-4 text-xs select-text">
            <Description id={id} text={doc.description} onSaved={() => setVersion((n) => n + 1)} />
            <Section node={doc} depth={0} />
          </article>
        </div>
      )}
    </section>
  )
}

function Contents({ node }: { node: DocNode }) {
  return (
    <ul>
      <li>
        <button
          type="button"
          className="w-full truncate rounded px-1 py-0.5 text-left hover:bg-elevated"
          onClick={() => document.getElementById(node.anchor)?.scrollIntoView()}
        >
          {node.name}
        </button>
        {node.children.length > 0 && (
          <div className="pl-3">
            {node.children.map((child) => (
              <Contents key={child.anchor} node={child} />
            ))}
          </div>
        )}
      </li>
    </ul>
  )
}

/** The description of the collection or folder that is open. */
function Description({ id, text, onSaved }: { id: string; text: string; onSaved: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <Button variant="ghost" onClick={() => setDraft(text)}>
        <Pencil />
        Edit description
      </Button>
    )
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void attempt(async () => {
          await unwrap(data().saveDescription({ id, description: draft }))
          setDraft(null)
          onSaved()
        })
      }}
    >
      <Textarea
        autoFocus
        aria-label="Description"
        rows={5}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary">
          Save description
        </Button>
        <Button onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </form>
  )
}

const CODE =
  'max-h-64 overflow-auto rounded-md border bg-background p-2 font-mono whitespace-pre-wrap'

function Section({ node, depth }: { node: DocNode; depth: number }) {
  const Heading = depth === 0 ? 'h1' : depth === 1 ? 'h3' : 'h4'
  return (
    <>
      <section id={node.anchor} className={cn('space-y-2', depth > 0 && 'border-t pt-3')}>
        <Heading className={cn('font-semibold', depth === 0 ? 'text-base' : 'text-sm')}>
          {node.name}
        </Heading>
        {node.method && (
          <p className="font-mono break-all">
            <span className={cn('mr-2 font-bold', METHOD_COLOR[node.method as 'GET'])}>
              {node.method}
            </span>
            {node.url}
          </p>
        )}
        {node.description && <p className="leading-5 whitespace-pre-wrap">{node.description}</p>}
        {node.auth && <p className="text-muted">Authorization: {node.auth}</p>}
        {node.parameters.length > 0 && (
          <table className="w-full border-collapse text-left">
            <thead className="text-muted">
              <tr>
                {['In', 'Name', 'Example', 'Description'].map((column) => (
                  <th key={column} className="border-b py-1 pr-2 font-normal">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {node.parameters.map((item, index) => (
                <tr key={index}>
                  <td className="pr-2">{item.in}</td>
                  <td className="pr-2 font-mono">{item.name}</td>
                  <td className="pr-2 font-mono break-all">{item.value}</td>
                  <td>{item.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {node.body && (
          <>
            <p className="text-muted">Request body ({node.body.type})</p>
            <pre className={CODE}>{node.body.text}</pre>
          </>
        )}
        {node.examples.map((example) => (
          <div key={example.id} className="space-y-1">
            <p>
              <span className="text-muted">Example response:</span> {example.name}{' '}
              <span
                className={cn('font-mono', example.status < 400 ? 'text-success' : 'text-danger')}
              >
                {example.status}
              </span>
            </p>
            {example.body && <pre className={CODE}>{example.body}</pre>}
          </div>
        ))}
      </section>
      {node.children.map((child) => (
        <Section key={child.anchor} node={child} depth={depth + 1} />
      ))}
    </>
  )
}

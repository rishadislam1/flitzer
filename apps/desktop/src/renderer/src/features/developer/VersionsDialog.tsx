/** Kept versions of a collection, and what changed between any two. */
import type { CollectionPoint, DeveloperResponse } from '@flitzer/contracts'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { loadLibrary, unwrap } from '@/store/library'
import { ChangeList } from './DiffView'

const developer = () => window.flitzer.developer
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const select = 'h-8 rounded-md border bg-surface px-2 text-xs'

export function VersionsDialog({
  collectionId,
  name,
  close,
}: {
  collectionId: string
  name: string
  close: () => void
}) {
  const [data, setData] = useState<DeveloperResponse<'listVersions'>>()
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('current')
  const [comparison, setComparison] = useState<DeveloperResponse<'compareStates'>>()
  const [status, setStatus] = useState('')

  const show = useCallback((loaded: DeveloperResponse<'listVersions'>) => {
    setData(loaded)
    setLabel(loaded.suggested)
    setFrom(loaded.versions[0]?.id ?? '')
  }, [])
  const load = async () => show(await unwrap(developer().listVersions({ collectionId })))
  useEffect(() => {
    unwrap(developer().listVersions({ collectionId })).then(show, (error) =>
      setStatus(message(error)),
    )
  }, [collectionId, show])

  const act = (action: () => Promise<unknown>) => async () => {
    setStatus('')
    try {
      await action()
    } catch (error) {
      setStatus(message(error))
    }
  }
  const point = (value: string): CollectionPoint =>
    value === 'current' ? { type: 'current' } : { type: 'version', id: value }
  const options = [
    { value: 'current', label: 'As it is now' },
    ...(data?.versions.map((version) => ({ value: version.id, label: version.label })) ?? []),
  ]

  return (
    <Modal title={`Versions of ${name}`} onClose={close} className="w-[42rem]">
      <form
        aria-label="New version"
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void act(async () => {
            await unwrap(developer().createVersion({ collectionId, label, notes }))
            setNotes('')
            setComparison(undefined)
            await load()
          })()
        }}
      >
        <Input
          aria-label="Version"
          className="w-28"
          required
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Input
          aria-label="Notes"
          className="flex-1"
          placeholder="What is in this version"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
        <Button type="submit" variant="primary">
          Keep version
        </Button>
      </form>
      <p className="text-xs text-muted">
        {data?.versions.length
          ? `${data.changes.length} change${data.changes.length === 1 ? '' : 's'} since ${data.versions[0]!.label}.`
          : 'No versions yet. A version is a copy of the collection you can compare and go back to.'}
      </p>
      <ul aria-label="Versions" className="max-h-36 space-y-1 overflow-auto">
        {data?.versions.map((version) => (
          <li key={version.id} className="flex items-center gap-2 text-xs">
            <span className="font-medium">{version.label}</span>
            <span className="min-w-0 flex-1 truncate text-muted">
              {new Date(version.createdAt).toLocaleString()} {version.notes}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Restore ${version.label} as a new collection`}
              title="Restore as a new collection"
              onClick={() =>
                void act(async () => {
                  await unwrap(developer().restoreVersion({ versionId: version.id }))
                  await loadLibrary()
                  setStatus(`${version.label} was added as a new collection.`)
                })()
              }
            >
              <RotateCcw />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${version.label}`}
              onClick={() =>
                window.confirm(`Delete version ${version.label}?`) &&
                void act(async () => {
                  await unwrap(developer().deleteVersion({ versionId: version.id }))
                  setComparison(undefined)
                  await load()
                })()
              }
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      {!!data?.versions.length && (
        <div className="flex items-center gap-2 text-xs">
          Compare
          <select
            aria-label="From"
            className={select}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          with
          <select
            aria-label="To"
            className={select}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Button
            onClick={() =>
              void act(async () =>
                setComparison(
                  await unwrap(
                    developer().compareStates({ collectionId, from: point(from), to: point(to) }),
                  ),
                ),
              )()
            }
          >
            Compare
          </Button>
        </div>
      )}
      {comparison && (
        <>
          <ChangeList changes={comparison.changes} />
          <Button
            onClick={() =>
              void act(() =>
                unwrap(
                  developer().saveText({
                    name: `${name} changelog`,
                    extension: 'md',
                    content: comparison.changelog,
                  }),
                ),
              )()
            }
          >
            Save changelog
          </Button>
        </>
      )}
      <p role="status" className="text-xs text-muted">
        {status}
      </p>
    </Modal>
  )
}

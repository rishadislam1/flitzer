/** A collection kept as a file in a Git repository on this computer. */
import type { DeveloperResponse } from '@flitzer/contracts'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { loadLibrary, unwrap } from '@/store/library'
import { ChangeList, DiffView } from './DiffView'

const developer = () => window.flitzer.developer
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function GitDialog({
  collectionId,
  name,
  close,
}: {
  collectionId: string
  name: string
  close: () => void
}) {
  const [status, setStatus] = useState<DeveloperResponse<'gitStatus'>>()
  const [commit, setCommit] = useState('')
  const [overwrite, setOverwrite] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [compared, setCompared] = useState<DeveloperResponse<'compareStates'>>()

  const load = useCallback(
    async () => setStatus(await unwrap(developer().gitStatus({ collectionId }))),
    [collectionId],
  )
  useEffect(() => {
    unwrap(developer().gitStatus({ collectionId })).then(setStatus, (error) =>
      setNote(message(error)),
    )
  }, [collectionId])

  const act = async (action: () => Promise<string | void>) => {
    setBusy(true)
    setNote('')
    try {
      const done = await action()
      setNote(done ?? '')
      await load()
    } catch (error) {
      setNote(message(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Git: ${name}`} onClose={close} className="w-[42rem]">
      {status === null && (
        <>
          <p className="text-xs leading-5 text-muted">
            Choose a folder, ideally a clone of your repository. Flitzer writes the collection there
            as one file, without credentials, and only ever commits that file. Use repositories you
            trust.
          </p>
          <Button
            variant="primary"
            onClick={() =>
              void act(async () => void (await unwrap(developer().gitLink({ collectionId }))))
            }
          >
            Choose folder
          </Button>
        </>
      )}
      {status && (
        <>
          <div className="flex items-center gap-2 text-xs">
            <p className="min-w-0 flex-1 break-all">
              {status.folder} · <span className="font-medium">{status.file}</span>
              {status.branch && ` · ${status.branch}`}
            </p>
            <Button
              variant="ghost"
              onClick={() =>
                void act(async () => void (await unwrap(developer().gitUnlink({ collectionId }))))
              }
            >
              Unlink
            </Button>
          </div>
          {!status.repository ? (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                void act(async () => void (await unwrap(developer().gitInit({ collectionId }))))
              }
            >
              Make this folder a repository
            </Button>
          ) : (
            <>
              {status.incoming && (
                <p role="alert" className="text-xs text-warning">
                  The file in the folder has changes this collection has not loaded.
                </p>
              )}
              <p className="text-xs text-muted">
                {!status.commits.length
                  ? 'Not committed yet.'
                  : status.changed
                    ? 'Changed since the last commit.'
                    : 'Same as the last commit.'}
              </p>
              {status.changes.length > 0 && <ChangeList changes={status.changes} />}
              {status.diff.length > 0 && <DiffView lines={status.diff} />}
              <form
                aria-label="Commit"
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void act(async () => {
                    await unwrap(
                      developer().gitCommit({ collectionId, message: commit, overwrite }),
                    )
                    setCommit('')
                    setOverwrite(false)
                    return 'Committed.'
                  })
                }}
              >
                <Input
                  aria-label="Commit message"
                  className="flex-1"
                  required
                  placeholder="Commit message"
                  value={commit}
                  onChange={(event) => setCommit(event.target.value)}
                />
                <Button type="submit" variant="primary" disabled={busy}>
                  Commit
                </Button>
              </form>
              {status.incoming && (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(event) => setOverwrite(event.target.checked)}
                  />
                  Overwrite the file when committing
                </label>
              )}
              <div className="flex flex-wrap gap-1">
                <Button
                  disabled={busy || !status.hasRemote}
                  onClick={() =>
                    void act(async () => {
                      await unwrap(developer().gitPull({ collectionId }))
                      return 'Pulled.'
                    })
                  }
                >
                  Pull
                </Button>
                <Button
                  disabled={busy || !status.hasRemote || !status.commits.length}
                  onClick={() =>
                    void act(async () => {
                      await unwrap(developer().gitPush({ collectionId }))
                      return 'Pushed.'
                    })
                  }
                >
                  Push
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await unwrap(developer().gitLoad({ collectionId }))
                      await loadLibrary()
                      close()
                    })
                  }
                >
                  Load as new collection
                </Button>
              </div>
              <ul aria-label="History" className="max-h-32 space-y-0.5 overflow-auto">
                {status.commits.map((entry) => (
                  <li key={entry.hash} className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-muted">{entry.hash.slice(0, 7)}</span>
                    <span className="min-w-0 flex-1 truncate">{entry.subject}</span>
                    <span className="text-muted">{entry.author}</span>
                    <Button
                      variant="ghost"
                      aria-label={`Changes since ${entry.subject}`}
                      onClick={() =>
                        void act(async () => {
                          setCompared(
                            await unwrap(
                              developer().compareStates({
                                collectionId,
                                from: { type: 'commit', hash: entry.hash },
                                to: { type: 'current' },
                              }),
                            ),
                          )
                        })
                      }
                    >
                      Compare
                    </Button>
                  </li>
                ))}
              </ul>
              {compared && <ChangeList changes={compared.changes} />}
            </>
          )}
        </>
      )}
      <p role="status" className="text-xs break-all text-muted">
        {note}
      </p>
    </Modal>
  )
}

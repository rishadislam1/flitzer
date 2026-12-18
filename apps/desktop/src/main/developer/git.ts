/**
 * The system's git, on a folder the user chose, limited to the one collection file.
 * No shell is involved, and the repository's hooks and file-system monitor do not run.
 */
import { execFile } from 'node:child_process'
import path from 'node:path'

export class GitError extends Error {
  // Shown to the user like other storage messages.
  override name = 'StorageError'
}

export interface Commit {
  hash: string
  author: string
  date: string
  subject: string
}

function run(folder: string, args: string[]): Promise<string> {
  const safe = [
    '-C',
    folder,
    '-c',
    `core.hooksPath=${path.join(folder, '.git', 'flitzer-runs-no-hooks')}`,
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.quotePath=false',
  ]
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...safe, ...args],
      {
        timeout: 60_000,
        maxBuffer: 30 * 1024 * 1024,
        windowsHide: true,
        // Nothing may stop to ask for a password: the system's credential helper still works.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return reject(new GitError('Git is not installed, or not on the PATH.'))
        }
        const said = stderr.trim() || stdout.trim() || error.message
        // Remote addresses can carry a password.
        reject(new GitError(said.replace(/\/\/[^/@\s]+@/g, '//').slice(0, 500)))
      },
    )
  })
}

const succeeds = (folder: string, args: string[]) =>
  run(folder, args).then(
    () => true,
    () => false,
  )

export const isRepository = (folder: string) =>
  succeeds(folder, ['rev-parse', '--is-inside-work-tree'])

export const init = (folder: string) => run(folder, ['init']).then(() => undefined)

export async function branch(folder: string): Promise<string | null> {
  const name = (await run(folder, ['branch', '--show-current']).catch(() => '')).trim()
  return name || null
}

export const hasRemote = async (folder: string) => (await run(folder, ['remote'])).trim() !== ''

/** The file as of a commit, or null when it is not in it. */
export const show = (folder: string, revision: string, file: string): Promise<string | null> =>
  run(folder, ['show', '--no-ext-diff', '--no-textconv', `${revision}:./${file}`]).catch(() => null)

export async function log(folder: string, file: string): Promise<Commit[]> {
  const out = await run(folder, [
    'log',
    '-n',
    '30',
    '--format=%H%x1f%an%x1f%aI%x1f%s',
    '--',
    file,
  ]).catch(() => '')
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash = '', author = '', date = '', subject = ''] = line.split('\x1f')
      return { hash, author, date, subject }
    })
}

export async function commit(folder: string, file: string, message: string): Promise<void> {
  await run(folder, ['add', '--', file])
  if (await succeeds(folder, ['diff', '--cached', '--quiet', '--', file])) {
    throw new GitError('There is nothing to commit.')
  }
  await run(folder, ['commit', '-m', message, '--', file])
}

/** Only a fast-forward: Flitzer never merges or rewrites. */
export const pull = (folder: string) => run(folder, ['pull', '--ff-only']).then(() => undefined)

export async function push(folder: string): Promise<void> {
  const tracked = await succeeds(folder, ['rev-parse', '--abbrev-ref', '@{upstream}'])
  await run(folder, tracked ? ['push'] : ['push', '--set-upstream', 'origin', 'HEAD'])
}

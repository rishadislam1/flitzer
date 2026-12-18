/**
 * Sign in with Google, the way an installed app must: the system browser, a one-time address on
 * this computer to come back to, and PKCE. The code is handed to the Flitzer server, which holds
 * the client secret and talks to Google.
 */
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { CloudError } from './api'

export interface GoogleGrant {
  code: string
  codeVerifier: string
  redirectUri: string
  nonce: string
}

const token = () => randomBytes(32).toString('base64url')

const page = (text: string) =>
  `<!doctype html><meta charset="utf-8"><title>Flitzer</title><p style="font:16px sans-serif;padding:2rem">${text}</p>`

export function authorizeWithGoogle(options: {
  clientId: string
  open: (url: string) => Promise<void>
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<GoogleGrant> {
  const state = token()
  const nonce = token()
  const codeVerifier = token()

  return new Promise((resolve, reject) => {
    let redirectUri = ''
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? '/', redirectUri)
      // Anything without our state was not started by us.
      if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
        response.writeHead(404).end()
        return
      }
      const code = url.searchParams.get('code')
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
      response.end(page(code ? 'You can close this tab and return to Flitzer.' : 'Not signed in.'))
      finish(
        code
          ? () => resolve({ code, codeVerifier, redirectUri, nonce })
          : () => reject(new CloudError('Google sign-in was cancelled.')),
      )
    })
    const timer = setTimeout(
      () => finish(() => reject(new CloudError('Google sign-in took too long. Try again.'))),
      options.timeoutMs ?? 180_000,
    )
    const finish = (settle: () => void) => {
      clearTimeout(timer)
      server.close()
      settle()
    }

    server.on('error', () =>
      finish(() => reject(new CloudError('Could not listen for Google’s answer.'))),
    )
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.search = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString()
      options
        .open(url.href)
        .catch(() => finish(() => reject(new CloudError('Could not open your browser.'))))
    })
  })
}

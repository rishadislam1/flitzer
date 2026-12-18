// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { authorizeWithGoogle } from './google'

/** Plays the browser: follows Google's redirect back to the app. */
const browser = (answer: (state: string) => string, seen: URL[]) => async (address: string) => {
  const url = new URL(address)
  seen.push(url)
  const back = url.searchParams.get('redirect_uri')!
  void fetch(`${back}?${answer(url.searchParams.get('state')!)}`)
}

describe('Google authorization', () => {
  it('returns the code with the verifier that matches the challenge', async () => {
    const seen: URL[] = []
    const grant = await authorizeWithGoogle({
      clientId: 'client-1',
      open: browser((state) => `code=abc&state=${state}`, seen),
    })
    const [url] = seen
    expect(url!.origin).toBe('https://accounts.google.com')
    expect(url!.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(grant.codeVerifier).digest('base64url'),
    )
    expect(grant).toMatchObject({ code: 'abc', nonce: url!.searchParams.get('nonce') })
    expect(grant.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
  })

  it('ignores an answer with another state and reports a refusal', async () => {
    await expect(
      authorizeWithGoogle({
        clientId: 'c',
        open: browser(() => 'code=abc&state=forged', []),
        timeoutMs: 300,
      }),
    ).rejects.toThrow(/too long/)
    await expect(
      authorizeWithGoogle({
        clientId: 'c',
        open: browser((state) => `error=access_denied&state=${state}`, []),
      }),
    ).rejects.toThrow(/cancelled/)
  })
})

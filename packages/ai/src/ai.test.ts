// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { AI_HOST, buildPrompt, redact, send } from '.'

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const message = (text: string, stop_reason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [{ type: 'text', text }],
  stop_reason,
  usage: { input_tokens: 1, output_tokens: 1 },
})

describe('redaction', () => {
  it('removes known secrets and things shaped like credentials', () => {
    const text = redact(
      [
        'Authorization: Basic dXNlcjpwYXNz',
        '"apiKey": "k-123456"',
        'https://a.test?access_token=zzz&q=1',
        'jwt eyJhbGciOi.eyJzdWIiOi.c2ln',
        'value my-hidden-value here',
        '"token": "{{token}}"',
      ].join('\n'),
      ['my-hidden-value'],
    )
    for (const secret of ['dXNlcjpwYXNz', 'k-123456', 'zzz', 'eyJhbGciOi', 'my-hidden-value']) {
      expect(text).not.toContain(secret)
    }
    expect(text).toContain('q=1')
    expect(text).toContain('{{token}}')
  })
})

describe('sending', () => {
  const prompt = {
    ...buildPrompt('tests', 'Check the status', 'secret sk-abcdefghijklmnop'),
    task: 'tests' as const,
  }

  it('sends exactly the prepared text to Anthropic with the given key', async () => {
    const fetch = vi.fn(async () => reply(message('{"script":"pm.test()","notes":"n"}')))
    const answer = await send(prompt, {
      apiKey: 'sk-ant-test-key',
      model: 'claude-opus-5-5',
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    expect(answer).toEqual({ script: 'pm.test()', notes: 'n' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url).startsWith(`${AI_HOST}/v1/messages`)).toBe(true)
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-ant-test-key')
    const sent = JSON.parse(init.body as string)
    expect(sent.system).toBe(prompt.system)
    expect(sent.messages).toEqual([{ role: 'user', content: prompt.user }])
    expect(sent.fallbacks).toBe('default')
    expect(init.body).not.toContain('sk-abcdefghijklmnop')
  })

  it.each([
    [() => reply(message('not json')), /expected form/],
    [() => reply(message('', 'refusal')), /declined/],
    [
      () => reply({ type: 'error', error: { type: 'authentication_error', message: 'x' } }, 401),
      /API key/,
    ],
  ])('explains a failure', async (answer, expected) => {
    await expect(
      send(prompt, {
        apiKey: 'sk-ant-test-key',
        model: 'claude-haiku-5-5',
        fetch: (async () => answer()) as typeof globalThis.fetch,
      }),
    ).rejects.toThrow(expected)
  })
})

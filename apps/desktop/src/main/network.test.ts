// @vitest-environment node
import { openStorage } from '@flitzer/storage'
import { describe, expect, it, vi } from 'vitest'
import { createNetwork } from './network'

const cipher = {
  encrypt: (text: string) => new TextEncoder().encode(text),
  decrypt: (data: Uint8Array) => new TextDecoder().decode(data),
}

function setup(answer = 'DIRECT') {
  const session = {
    setProxy: vi.fn(async () => {}),
    resolveProxy: vi.fn(async () => answer),
    closeAllConnections: vi.fn(async () => {}),
  }
  return { session, network: createNetwork(openStorage(':memory:', cipher), session) }
}

const manual = {
  mode: 'manual' as const,
  url: 'proxy.corp:8080',
  bypass: '*.local',
  username: 'me@corp',
}

describe('proxy settings', () => {
  it('uses the computer’s proxy until told otherwise', async () => {
    const { session, network } = setup('PROXY wpad.corp:3128; DIRECT')
    await network.apply()
    expect(session.setProxy).toHaveBeenCalledWith({ mode: 'system' })
    expect(await network.proxyFor(new URL('https://api.test'))).toBe('http://wpad.corp:3128/')
  })

  it('applies a chosen proxy and never gives the password back', async () => {
    const { session, network } = setup('PROXY proxy.corp:8080')
    const view = await network.save({ ...manual, password: 'p@ss' })
    expect(view).toEqual({ ...manual, hasPassword: true })
    expect(session.setProxy).toHaveBeenCalledWith({
      mode: 'fixed_servers',
      proxyRules: 'http://proxy.corp:8080',
      proxyBypassRules: '*.local',
    })
    const proxy = new URL((await network.proxyFor(new URL('https://api.test')))!)
    expect(decodeURIComponent(proxy.password)).toBe('p@ss')
    expect(await network.describe('api.test')).toBe('Through the proxy proxy.corp:8080')
  })

  it('keeps credentials from other proxies and refuses what it cannot use', async () => {
    const { network } = setup('PROXY other:80')
    await network.save({ ...manual, password: 'secret' })
    expect(await network.proxyFor(new URL('http://api.test'))).toBe('http://other/')
    await expect(network.save({ ...manual, url: 'http://a:b@proxy' })).rejects.toThrow(/host:port/)
    await expect(setup('SOCKS5 s:1080').network.proxyFor(new URL('http://a'))).rejects.toThrow(
      /SOCKS/,
    )
  })
})

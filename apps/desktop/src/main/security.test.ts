import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isAppUrl, isSafeExternalUrl, PRODUCTION_CSP, resolveAppFile } from './security'

const root = path.resolve('renderer-root')
const dev = 'http://localhost:5173'

describe('isAppUrl', () => {
  it('accepts the app origin and, in development only, the dev server', () => {
    expect(isAppUrl('app://renderer/index.html')).toBe(true)
    expect(isAppUrl('http://localhost:5173/', dev)).toBe(true)
    expect(isAppUrl('http://localhost:5173/')).toBe(false)
  })

  it.each([
    'app://evil/index.html',
    'https://example.com',
    'http://localhost:5173.evil.test/',
    'file:///C:/x',
    'nonsense',
  ])('rejects %s', (url) => expect(isAppUrl(url, dev)).toBe(false))
})

describe('isSafeExternalUrl', () => {
  it('allows web links only', () => {
    expect(isSafeExternalUrl('https://example.com')).toBe(true)
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:display', '']) {
      expect(isSafeExternalUrl(url)).toBe(false)
    }
  })
})

describe('resolveAppFile', () => {
  it('maps URLs to files inside the renderer folder', () => {
    expect(resolveAppFile(root, 'app://renderer/')).toBe(path.join(root, 'index.html'))
    expect(resolveAppFile(root, 'app://renderer/assets/a.js')).toBe(
      path.join(root, 'assets', 'a.js'),
    )
  })

  it.each([
    'app://renderer/..%2f..%2fsecret.txt',
    'app://renderer/%2e%2e%5c%2e%2e%5csecret.txt',
    'app://renderer/a%00.js',
    'app://renderer/%E0%A4%A',
    'app://other/index.html',
  ])('never escapes the folder: %s', (url) => {
    const file = resolveAppFile(root, url)
    expect(file === undefined || file.startsWith(root + path.sep)).toBe(true)
  })
})

describe('production CSP', () => {
  it('does not allow inline or evaluated script', () => {
    const scripts = PRODUCTION_CSP.split('; ').find((rule) => rule.startsWith('script-src'))
    expect(scripts).toBe("script-src 'self'")
    expect(PRODUCTION_CSP).not.toContain('unsafe-eval')
    expect(PRODUCTION_CSP).toContain("default-src 'none'")
  })
})

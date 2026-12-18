import type { StoredCookie } from '@apiforge/contracts'
import { CookieJar, MemoryCookieStore, type Cookie } from 'tough-cookie'

/** In memory only, until persistence exists. Domain and path rules come from tough-cookie. */
export class SessionCookies {
  private readonly store = new MemoryCookieStore()
  private readonly jar = new CookieJar(this.store, { allowSpecialUseDomain: true })

  async headerFor(url: URL): Promise<string> {
    return this.jar.getCookieString(url.href)
  }

  async remember(url: URL, setCookieHeaders: string[]): Promise<void> {
    for (const header of setCookieHeaders) {
      // A server may send cookies the rules reject; that must not fail the request.
      await this.jar.setCookie(header, url.href, { ignoreError: true })
    }
  }

  async list(): Promise<StoredCookie[]> {
    const cookies: Cookie[] = await this.store.getAllCookies()
    return cookies.map((cookie) => ({
      name: cookie.key,
      value: cookie.value,
      domain: cookie.domain ?? '',
      path: cookie.path ?? '/',
      expires: cookie.expires instanceof Date ? cookie.expires.toISOString() : null,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
    }))
  }

  async clear(): Promise<void> {
    await this.jar.removeAllCookies()
  }
}

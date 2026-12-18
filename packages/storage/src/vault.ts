/**
 * All saved content goes through here, so nothing the user typed (URLs, headers, bodies,
 * credentials, variable values) is written to disk in plain text.
 */
import { StorageError } from './errors'

/** Provided by the operating system's secure storage in the app. */
export interface Cipher {
  encrypt(text: string): Uint8Array
  decrypt(data: Uint8Array): string
}

export class Vault {
  private readonly cipher: Cipher

  constructor(cipher: Cipher) {
    this.cipher = cipher
  }

  seal(value: unknown): Uint8Array {
    return this.cipher.encrypt(JSON.stringify(value))
  }

  open<T>(data: unknown): T {
    try {
      return JSON.parse(this.cipher.decrypt(data as Uint8Array)) as T
    } catch {
      throw new StorageError(
        'Saved data could not be decrypted. It may belong to another user account or computer.',
      )
    }
  }
}

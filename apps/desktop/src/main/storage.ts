/** The app's database, encrypted with the operating system's secure storage. */
import { openStorage, type Cipher } from '@flitzer/storage'
import { safeStorage } from 'electron'
import path from 'node:path'

export function openAppStorage(userData: string) {
  // Without a system key store there is no safe way to keep credentials, so do not pretend.
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system.')
  }
  // Linux without a keyring "encrypts" with a fixed key, which is plain text in effect.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw new Error('No system keyring is available to protect your data.')
  }
  const cipher: Cipher = {
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(Buffer.from(data)),
  }
  return openStorage(path.join(userData, 'flitzer.db'), cipher)
}

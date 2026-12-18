import { randomBytes } from 'node:crypto'

let last = 0
let sequence = 0

/** UUIDv7: ids sort by creation order, and can be made on any device. */
export function newId(): string {
  const bytes = randomBytes(16)
  const now = Date.now()
  // Ids made within one millisecond count up, borrowing the next one if they run out.
  if (now > last) [last, sequence] = [now, 0]
  else if (++sequence > 0xfff) [last, sequence] = [last + 1, 0]
  bytes.writeUIntBE(last, 0, 6)
  bytes.writeUInt16BE(0x7000 | sequence, 6)
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const timestamp = () => new Date().toISOString()

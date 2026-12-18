import type { NameValue } from '@apiforge/contracts'

export type Header = [name: string, value: string]

export const toHeaders = (rows: NameValue[]): Header[] =>
  rows.filter((row) => row.name !== '').map((row) => [row.name.trim(), row.value])

export const hasHeader = (headers: Header[], name: string) =>
  headers.some(([key]) => key.toLowerCase() === name.toLowerCase())

export const withoutHeaders = (headers: Header[], ...names: string[]) => {
  const drop = new Set(names.map((name) => name.toLowerCase()))
  return headers.filter(([key]) => !drop.has(key.toLowerCase()))
}

export const addIfMissing = (headers: Header[], name: string, value: string) => {
  if (!hasHeader(headers, name)) headers.push([name, value])
}

/** Bytes of the header block on the wire, including the start line. */
export const headerBytes = (startLine: string, headers: Header[]) =>
  headers.reduce(
    (total, [name, value]) => total + Buffer.byteLength(`${name}: ${value}\r\n`, 'latin1'),
    Buffer.byteLength(`${startLine}\r\n\r\n`),
  )

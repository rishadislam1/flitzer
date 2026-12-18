/** Server-Sent Events: a long GET whose body is a stream of events. */
import http, { type ClientRequest } from 'node:http'
import https from 'node:https'
import { StringDecoder } from 'node:string_decoder'
import { errorText, headerRecord, ProtocolError, webUrl, type OpenSession } from './session'

const MAX_EVENT = 4 * 1024 * 1024
const MIN_RETRY = 1_000

export interface ServerEvent {
  event: string
  data: string
  id: string
}

/** The stream format of the HTML standard, fed one piece at a time. */
export function createSseParser(
  onEvent: (event: ServerEvent) => void,
  onRetry: (milliseconds: number) => void = () => {},
) {
  let buffer = ''
  let data: string[] = []
  let size = 0
  let event = ''
  let lastId = ''

  const line = (text: string) => {
    if (text === '') {
      if (data.length) onEvent({ event: event || 'message', data: data.join('\n'), id: lastId })
      data = []
      size = 0
      event = ''
      return
    }
    if (text.startsWith(':')) return
    const colon = text.indexOf(':')
    const field = colon < 0 ? text : text.slice(0, colon)
    const value = colon < 0 ? '' : text.slice(colon + 1).replace(/^ /, '')
    if (field === 'data') {
      size += value.length
      data.push(value)
    } else if (field === 'event') event = value
    else if (field === 'id' && !value.includes('\0')) lastId = value
    else if (field === 'retry' && /^\d+$/.test(value)) onRetry(Number(value))
  }

  return {
    push(chunk: string) {
      buffer += chunk
      // A lone \r at the end may be the first half of \r\n: wait for more.
      let match
      while ((match = /\r\n|\n|\r(?=[\s\S])/.exec(buffer))) {
        line(buffer.slice(0, match.index))
        buffer = buffer.slice(match.index + match[0].length)
      }
      if (buffer.length + size > MAX_EVENT) throw new ProtocolError('An event is too large.')
    },
    get lastId() {
      return lastId
    },
  }
}

export const openSse: OpenSession = (request, emit, { agent }) => {
  const url = webUrl(request.url, request.query, ['http:', 'https:'])
  const headers = { accept: 'text/event-stream', ...headerRecord(request.headers) }
  let current: ClientRequest | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let retry = 3_000
  let lastId = ''
  let closed = false

  const finish = (data: string) => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    current?.destroy()
    emit({ type: 'close', data })
  }

  const ended = (reason: string) => {
    if (closed) return
    if (!request.reconnect) return finish(reason)
    emit({ type: 'info', data: `${reason}. Connecting again in ${retry} ms.` })
    timer = setTimeout(connect, retry)
  }

  function connect() {
    let settled = false
    const once = (reason: string) => {
      if (settled) return
      settled = true
      ended(reason)
    }
    const parser = createSseParser(
      ({ event, data, id }) => {
        lastId = id
        emit({ type: 'message', direction: 'in', label: id ? `${event} #${id}` : event, data })
      },
      (milliseconds) => (retry = Math.max(MIN_RETRY, milliseconds)),
    )
    const client = url.protocol === 'https:' ? https : http
    try {
      current = client.get(url, {
        headers: lastId ? { ...headers, 'last-event-id': lastId } : headers,
        rejectUnauthorized: request.verifyTls,
        agent: agent ?? false,
      })
    } catch (error) {
      emit({ type: 'error', data: errorText(error) })
      return finish('Not connected')
    }
    const connectTimer = setTimeout(
      () => current?.destroy(new Error('The server did not answer in time.')),
      request.timeoutMs || 30_000,
    )
    current.on('response', (response) => {
      clearTimeout(connectTimer)
      const type = String(response.headers['content-type'] ?? '')
      if (response.statusCode !== 200 || !type.startsWith('text/event-stream')) {
        emit({
          type: 'error',
          data: `Not an event stream: the server answered ${response.statusCode} ${response.statusMessage}, ${type || 'no content type'}.`,
        })
        response.resume()
        return finish('Not connected')
      }
      emit({ type: 'open', data: 'Listening for events' })
      const decoder = new StringDecoder('utf8')
      response.on('data', (chunk: Buffer) => {
        try {
          parser.push(decoder.write(chunk))
        } catch (error) {
          emit({ type: 'error', data: errorText(error) })
          finish('Stopped')
        }
      })
      response.on('end', () => once('The server ended the stream'))
      response.on('error', () => once('The stream was interrupted'))
      response.on('close', () => once('The stream was interrupted'))
    })
    current.on('error', (error) => {
      clearTimeout(connectTimer)
      if (closed) return
      emit({ type: 'error', data: errorText(error) })
      once('Not connected')
    })
  }

  connect()
  return {
    send() {
      throw new ProtocolError('Server-Sent Events only travel from the server.')
    },
    close: () => finish('Disconnected'),
  }
}

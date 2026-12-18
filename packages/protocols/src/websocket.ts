/** WebSocket, with custom handshake headers. */
import WebSocket from 'ws'
import { errorText, headerRecord, ProtocolError, webUrl, type OpenSession } from './session'

const MAX_PAYLOAD = 16 * 1024 * 1024

export const openWebSocket: OpenSession = (request, emit, { agent }) => {
  const url = webUrl(request.url, request.query, ['ws:', 'wss:', 'http:', 'https:'])
  let socket: WebSocket
  try {
    socket = new WebSocket(url, request.subprotocols, {
      headers: headerRecord(request.headers),
      agent,
      rejectUnauthorized: request.verifyTls,
      handshakeTimeout: request.timeoutMs || undefined,
      maxPayload: MAX_PAYLOAD,
      // Following one could hand the credentials to another host.
      followRedirects: false,
    })
  } catch (error) {
    throw new ProtocolError(errorText(error))
  }

  socket.on('open', () =>
    emit({
      type: 'open',
      data: socket.protocol ? `Connected (subprotocol ${socket.protocol})` : 'Connected',
    }),
  )
  socket.on('message', (raw: Buffer, binary) =>
    emit({
      type: 'message',
      direction: 'in',
      label: binary ? 'binary (base64)' : 'text',
      data: raw.toString(binary ? 'base64' : 'utf8'),
    }),
  )
  socket.on('unexpected-response', (handshake, response) => {
    emit({
      type: 'error',
      data: `The server answered ${response.statusCode} ${response.statusMessage} instead of upgrading.`,
    })
    handshake.destroy()
    socket.terminate()
  })
  socket.on('error', (error) => emit({ type: 'error', data: errorText(error) }))
  socket.on('close', (code, reason) =>
    emit({
      type: 'close',
      label: String(code),
      data: `Closed (${code}${reason.length ? `: ${reason.toString()}` : ''})`,
    }),
  )

  return {
    send({ data }) {
      if (socket.readyState !== WebSocket.OPEN) throw new ProtocolError('Not connected yet.')
      socket.send(data)
      emit({ type: 'message', direction: 'out', label: 'text', data })
    },
    close() {
      if (socket.readyState === WebSocket.CONNECTING) return socket.terminate()
      socket.close(1000)
      // A server that does not answer the closing handshake is dropped.
      setTimeout(() => socket.terminate(), 2_000).unref()
    },
  }
}

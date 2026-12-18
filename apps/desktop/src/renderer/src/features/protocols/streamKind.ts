/** What a method streams, in words. */
export function streamKind(method: { clientStream: boolean; serverStream: boolean }) {
  if (method.clientStream && method.serverStream) return 'bidirectional stream'
  if (method.clientStream) return 'client stream'
  if (method.serverStream) return 'server stream'
  return 'unary'
}

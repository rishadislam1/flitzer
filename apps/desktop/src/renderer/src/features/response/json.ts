/** Text-level JSON helpers. Values are never rewritten, so large numbers keep every digit. */

export function formatJson(text: string): string | undefined {
  try {
    JSON.parse(text)
  } catch {
    return undefined
  }
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,"]+/g) ?? []
  let out = ''
  let depth = 0
  const line = () => '\n' + '  '.repeat(depth)
  tokens.forEach((token, index) => {
    if (token === '{' || token === '[') {
      out += token
      depth++
      if (tokens[index + 1] !== '}' && tokens[index + 1] !== ']') out += line()
    } else if (token === '}' || token === ']') {
      depth--
      if (tokens[index - 1] !== '{' && tokens[index - 1] !== '[') out += line()
      out += token
    } else if (token === ',') {
      out += token + line()
    } else {
      out += token === ':' ? ': ' : token
    }
  })
  return out
}

/** A number that a JavaScript number cannot hold exactly, kept as written. */
export class ExactNumber {
  readonly source: string
  constructor(source: string) {
    this.source = source
  }
}

export function parseJson(text: string): { value: unknown } | undefined {
  try {
    const reviver = (_key: string, value: unknown, context?: { source?: string }) =>
      typeof value === 'number' && context?.source && String(value) !== context.source
        ? new ExactNumber(context.source)
        : value
    return { value: JSON.parse(text, reviver) }
  } catch {
    return undefined
  }
}

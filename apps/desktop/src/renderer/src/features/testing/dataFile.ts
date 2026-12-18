/** Rows for data-driven runs, from CSV or a JSON array of objects. */
export const MAX_DATA_BYTES = 5 * 1024 * 1024
export const MAX_ROWS = 10_000

export type DataRow = Record<string, string>

/** RFC 4180: quoted fields may hold commas, quotes (doubled) and line breaks. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (quoted) {
      if (char !== '"') field += char
      else if (text[i + 1] === '"') field += text[++i]
      else quoted = false
    } else if (char === '"' && field === '') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  if (quoted) throw new Error('The CSV file has a quoted value that never ends.')
  if (field || row.length) rows.push([...row, field])
  return rows.filter((cells) => cells.some((cell) => cell !== ''))
}

function fromCsv(text: string): DataRow[] {
  const [header, ...rows] = parseCsv(text)
  if (!header) return []
  const names = header.map((name) => name.trim())
  return rows.map((cells) =>
    Object.fromEntries(names.flatMap((name, i) => (name ? [[name, cells[i] ?? '']] : []))),
  )
}

function fromJson(text: string): DataRow[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('The data file is not valid JSON.')
  }
  const isObject = (row: unknown) => row !== null && typeof row === 'object' && !Array.isArray(row)
  if (!Array.isArray(parsed) || !parsed.every(isObject)) {
    throw new Error('A JSON data file must be an array of objects.')
  }
  return (parsed as Record<string, unknown>[]).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === 'string' ? value : JSON.stringify(value),
      ]),
    ),
  )
}

export function parseDataFile(name: string, text: string): DataRow[] {
  if (text.length > MAX_DATA_BYTES) throw new Error('The data file is larger than 5 MB.')
  const clean = text.replace(/^\uFEFF/, '')
  const rows = name.toLowerCase().endsWith('.json') ? fromJson(clean) : fromCsv(clean)
  if (rows.length === 0) throw new Error('The data file has no rows.')
  if (rows.length > MAX_ROWS) throw new Error(`The data file has more than ${MAX_ROWS} rows.`)
  return rows
}

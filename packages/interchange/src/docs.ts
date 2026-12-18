/** Documentation generated from a collection: a model for the viewer, Markdown and HTML. */
import type { CollectionTree, Example } from '@flitzer/contracts'

export interface DocNode {
  kind: CollectionTree['kind']
  anchor: string
  name: string
  description: string
  method?: string
  url?: string
  auth?: string
  parameters: { in: 'query' | 'header'; name: string; value: string; description: string }[]
  body?: { type: string; text: string }
  examples: Example[]
  children: DocNode[]
}

const SECRET_NAME = /authorization|cookie|token|secret|passw|api[-_]?key/i

/** Typed credentials never reach a document; `{{variable}}` references are fine. */
const masked = (name: string, value: string) =>
  SECRET_NAME.test(name) && value && !value.includes('{{') ? '••••' : value

export function documentation(tree: CollectionTree): DocNode {
  let count = 0
  const build = (node: CollectionTree): DocNode => {
    const definition = node.definition
    const base = {
      kind: node.kind,
      anchor: `item-${count++}`,
      name: node.name,
      description: definition?.description ?? node.description ?? '',
      children: (node.children ?? []).map(build),
    }
    if (!definition) return { ...base, parameters: [], examples: [] }
    const rows = (place: 'query' | 'header', list: typeof definition.params) =>
      list
        .filter((item) => item.key)
        .map((item) => ({
          in: place,
          name: item.key,
          value: masked(item.key, item.value),
          description: item.description ?? '',
        }))
    const { body, auth } = definition
    const fields = body.type === 'formdata' ? body.parts : body.fields
    const text =
      body.type === 'urlencoded' || body.type === 'formdata'
        ? fields
            .filter((item) => item.key)
            .map((item) => {
              const value = item.kind === 'file' ? '(file)' : masked(item.key, item.value)
              return `${item.key}=${value}`
            })
            .join('\n')
        : body.type === 'binary'
          ? '(file)'
          : body.type === 'graphql' && body.variables
            ? `${body.text}\n\nVariables:\n${body.variables}`
            : body.text
    const authLabels = {
      none: undefined,
      bearer: 'Bearer token',
      basic: 'Basic',
      apikey: `API key (${auth.keyName})`,
    }
    return {
      ...base,
      method: definition.method,
      url: definition.url.replace(/\/\/[^/?#@]+@/, '//'),
      auth: authLabels[auth.type],
      parameters: [...rows('query', definition.params), ...rows('header', definition.headers)],
      body: body.type === 'none' ? undefined : { type: body.type, text },
      examples: (definition.examples ?? []).map((item) => ({
        ...item,
        headers: item.headers.map((header) => ({
          ...header,
          value: masked(header.key, header.value),
        })),
      })),
    }
  }
  return build(tree)
}

/** A code fence longer than any run of backticks inside. */
function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length))
  const marks = '`'.repeat(longest + 1)
  return `${marks}\n${text}\n${marks}`
}

const inline = (text: string) =>
  text.replace(/[\r\n]+/g, ' ').replace(/[\\`*_[\]<>|#]/g, (char) => `\\${char}`)

export function toMarkdown(root: DocNode): string {
  const lines: string[] = []
  const write = (node: DocNode, depth: number) => {
    lines.push(`${'#'.repeat(Math.min(depth, 6))} ${inline(node.name)}`, '')
    if (node.method) lines.push(`\`${node.method}\` ${inline(node.url ?? '')}`, '')
    // Descriptions are the author's Markdown; raw HTML in them is shown, not run.
    if (node.description) lines.push(node.description.replace(/</g, '&lt;'), '')
    if (node.auth) lines.push(`Authorization: ${inline(node.auth)}`, '')
    if (node.parameters.length) {
      lines.push('| In | Name | Example | Description |', '|---|---|---|---|')
      for (const p of node.parameters) {
        lines.push(
          `| ${p.in} | ${inline(p.name)} | ${inline(p.value)} | ${inline(p.description)} |`,
        )
      }
      lines.push('')
    }
    if (node.body) lines.push(`Body (${node.body.type}):`, '', fence(node.body.text), '')
    for (const item of node.examples) {
      lines.push(`**Example: ${inline(item.name)}** — ${item.status}`, '')
      if (item.body) lines.push(fence(item.body), '')
    }
    node.children.forEach((child) => write(child, depth + 1))
  }
  write(root, 1)
  return `${lines.join('\n').trimEnd()}\n`
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function contents(node: DocNode): string {
  const nested = node.children.length ? `<ul>${node.children.map(contents).join('')}</ul>` : ''
  return `<li><a href="#${node.anchor}">${escape(node.name)}</a>${nested}</li>`
}

function parameterTable(node: DocNode): string {
  if (!node.parameters.length) return ''
  const rows = node.parameters.map((p) => {
    const cells = [p.in, p.name, p.value, p.description].map((text) => `<td>${escape(text)}</td>`)
    return `<tr>${cells.join('')}</tr>`
  })
  return `<table><tr><th>In</th><th>Name</th><th>Example</th><th>Description</th></tr>${rows.join('')}</table>`
}

function section(node: DocNode, depth: number): string {
  const level = Math.min(depth, 6)
  const examples = node.examples.map(
    (item) =>
      `<p><strong>Example: ${escape(item.name)}</strong> — ${item.status}</p>${item.body ? `<pre>${escape(item.body)}</pre>` : ''}`,
  )
  return `<section id="${node.anchor}"><h${level}>${escape(node.name)}</h${level}>
${node.method ? `<p><code>${escape(node.method)} ${escape(node.url ?? '')}</code></p>` : ''}
${node.description ? `<p class="text">${escape(node.description)}</p>` : ''}
${node.auth ? `<p>Authorization: ${escape(node.auth)}</p>` : ''}${parameterTable(node)}
${node.body ? `<p>Body (${node.body.type})</p><pre>${escape(node.body.text)}</pre>` : ''}
${examples.join('')}
</section>
${node.children.map((child) => section(child, depth + 1)).join('\n')}`
}

export function toHtml(root: DocNode): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escape(root.name)} — API documentation</title>
<style>body{font:14px system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}
.text{white-space:pre-wrap}pre{background:#f4f4f4;padding:.5rem;overflow:auto;white-space:pre-wrap}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:.25rem .5rem;text-align:left}</style></head><body>
<nav><ul>${contents(root)}</ul></nav>
${section(root, 1)}
</body></html>
`
}

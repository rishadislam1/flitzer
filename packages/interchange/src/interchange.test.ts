import type { CollectionTree } from '@flitzer/contracts'
import { describe, expect, it } from 'vitest'
import { documentation, exportTree, importText, toHtml, toMarkdown } from './index'

const openapi = `
openapi: 3.0.3
info: { title: Shop API, version: 2.1.0, description: Sells things. }
servers: [{ url: 'https://api.shop.test/v1' }]
tags: [{ name: Orders, description: Order work }]
security: [{ key: [] }]
components:
  securitySchemes:
    key: { type: apiKey, in: header, name: X-Api-Key }
  schemas:
    Order:
      type: object
      properties:
        id: { type: integer, example: 7 }
        note: { type: string }
paths:
  /orders/{orderId}:
    parameters:
      - { name: orderId, in: path, required: true, schema: { type: string }, example: A1 }
    get:
      tags: [Orders]
      summary: Read an order
      parameters:
        - { name: expand, in: query, schema: { type: string }, description: What to include }
      responses:
        '200':
          description: Found
          headers: { X-Trace: { schema: { type: string }, example: abc } }
          content:
            application/json: { schema: { $ref: '#/components/schemas/Order' } }
        '404': { description: Missing }
  /orders:
    post:
      tags: [Orders]
      requestBody:
        content:
          application/json: { schema: { $ref: '#/components/schemas/Order' } }
      responses:
        '201': { description: Made }
`

const requests = (tree: CollectionTree): CollectionTree[] =>
  tree.kind === 'request' ? [tree] : (tree.children ?? []).flatMap(requests)
const named = (tree: CollectionTree, name: string) =>
  requests(tree).find((node) => node.name === name)!.definition!

describe('OpenAPI 3 import', () => {
  const { tree, format, warnings } = importText(openapi)

  it('builds folders, requests, variables and examples', () => {
    expect(format).toBe('openapi')
    expect(warnings).toEqual([])
    expect(tree.name).toBe('Shop API')
    expect(tree.children![0]).toMatchObject({ kind: 'folder', name: 'Orders' })
    expect(tree.variables!.map((v) => [v.key, v.value, v.secret])).toEqual([
      ['baseUrl', 'https://api.shop.test/v1', false],
      ['orderId', 'A1', false],
      ['apiKey', '', true],
    ])
    const read = named(tree, 'Read an order')
    expect(read.url).toBe('{{baseUrl}}/orders/{{orderId}}')
    expect(read.auth).toMatchObject({
      type: 'apikey',
      keyName: 'X-Api-Key',
      keyValue: '{{apiKey}}',
    })
    expect(read.params[0]).toMatchObject({ key: 'expand', enabled: false })
    expect(read.examples!.map((e) => [e.name, e.status])).toEqual([
      ['200 Found', 200],
      ['404 Missing', 404],
    ])
    expect(JSON.parse(read.examples![0]!.body)).toEqual({ id: 7, note: 'string' })
    const made = named(tree, 'POST /orders')
    expect(made.body.type).toBe('json')
    expect(JSON.parse(made.body.text)).toEqual({ id: 7, note: 'string' })
  })

  it('writes the same API back, keeping schemas, references and servers', () => {
    const written = exportTree(tree, 'openapi-yaml')
    const again = importText(written.text)
    const document = JSON.parse(exportTree(tree, 'openapi-json').text)
    expect(document.servers).toEqual([{ url: 'https://api.shop.test/v1' }])
    expect(document.components.schemas.Order.properties.id.example).toBe(7)
    const get = document.paths['/orders/{orderId}'].get
    expect(get.tags).toEqual(['Orders'])
    expect(get.responses['200'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/Order',
    })
    expect(Object.keys(document.paths)).toEqual(['/orders/{orderId}', '/orders'])
    expect(requests(again.tree).map((r) => [r.name, r.definition!.url])).toEqual(
      requests(tree).map((r) => [r.name, r.definition!.url]),
    )
    expect(named(again.tree, 'Read an order').examples!.map((e) => e.status)).toEqual([200, 404])
  })

  it('reports what it cannot use and never follows outside references', () => {
    const result = importText(
      JSON.stringify({
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        webhooks: {},
        security: [{ o: [] }],
        components: { securitySchemes: { o: { type: 'oauth2' } } },
        paths: {
          '/a': {
            trace: {},
            get: {
              callbacks: {},
              parameters: [
                { $ref: 'https://evil.test/p.json' },
                { name: 'c', in: 'cookie' },
                { $ref: '#/components/parameters/__proto__' },
              ],
            },
          },
        },
      }),
    )
    expect(result.warnings.join('\n')).toMatch(/External reference not followed/)
    expect(result.warnings.join('\n')).toMatch(/Cookie parameters/)
    expect(result.warnings.join('\n')).toMatch(/TRACE \/a: the method is not supported/)
    expect(result.warnings.join('\n')).toMatch(/oauth2\) is not supported/)
    expect(result.warnings.join('\n')).toMatch(/Webhooks/)
    expect(result.warnings.join('\n')).toMatch(/Broken reference/)
  })
})

describe('Swagger 2.0 import', () => {
  const swagger = JSON.stringify({
    swagger: '2.0',
    info: { title: 'Old', version: '1' },
    host: 'old.test',
    basePath: '/api',
    schemes: ['http', 'https'],
    securityDefinitions: { b: { type: 'basic' } },
    security: [{ b: [] }],
    definitions: { User: { type: 'object', properties: { name: { example: 'Ada' } } } },
    paths: {
      '/users': {
        post: {
          parameters: [{ in: 'body', name: 'user', schema: { $ref: '#/definitions/User' } }],
          responses: {
            200: { description: 'ok', schema: { $ref: '#/definitions/User' } },
          },
        },
      },
      '/upload': {
        post: {
          parameters: [{ in: 'formData', name: 'photo', type: 'file' }],
          responses: {},
        },
      },
    },
  })

  it('converts bodies, forms, security and the server address', () => {
    const { tree, format } = importText(swagger)
    expect(format).toBe('swagger')
    expect(tree.variables![0]!.value).toBe('https://old.test/api')
    const post = named(tree, 'POST /users')
    expect(JSON.parse(post.body.text)).toEqual({ name: 'Ada' })
    expect(post.auth.type).toBe('basic')
    expect(JSON.parse(post.examples![0]!.body)).toEqual({ name: 'Ada' })
    expect(named(tree, 'POST /upload').body).toMatchObject({
      type: 'formdata',
      parts: [{ key: 'photo', kind: 'file' }],
    })
    // What comes out is a clean OpenAPI 3 document.
    const out = exportTree(tree, 'openapi-json').text
    expect(out).not.toContain('#/definitions')
    expect(JSON.parse(out).openapi).toBe('3.0.3')
  })
})

const postman = {
  info: {
    name: 'PM',
    description: 'From Postman',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
  variable: [{ key: 'host', value: 'http://pm.test' }],
  event: [{ listen: 'test', script: { exec: ['pm.test("x", () => {})'] } }],
  item: [
    {
      name: 'Folder',
      description: 'Inside',
      item: [
        {
          name: 'Get user',
          protocolProfileBehavior: { disableBodyPruning: true },
          event: [
            { listen: 'prerequest', script: { exec: ['pm.sendRequest("x")'] } },
            { listen: 'test', script: { exec: ['pm.test("ok", () => {})', '// two'] } },
          ],
          request: {
            method: 'PUT',
            description: 'Updates a user',
            header: [{ key: 'X-A', value: '1', disabled: true, description: 'why' }],
            url: {
              raw: '{{host}}/users/:id?full=1',
              query: [{ key: 'full', value: '1' }],
              variable: [{ key: 'id', value: '9' }],
            },
            body: { mode: 'raw', raw: '{"a":1}', options: { raw: { language: 'json' } } },
          },
          response: [
            {
              name: 'Updated',
              code: 200,
              header: [{ key: 'Content-Type', value: 'application/json' }],
              body: '{"ok":true}',
              originalRequest: { url: { query: [{ key: 'full', value: '1' }] } },
            },
          ],
        },
        { name: 'Odd', request: { method: 'PROPFIND', url: 'http://x' } },
        {
          name: 'Signed',
          request: { url: 'http://x', auth: { type: 'awsv4', awsv4: [] } },
        },
      ],
    },
  ],
}

describe('Postman collections', () => {
  const { tree, warnings } = importText(JSON.stringify(postman))

  it('imports folders, scripts, inherited auth, path variables and examples', () => {
    const get = named(tree, 'Get user')
    expect(get.url).toBe('{{host}}/users/{{id}}')
    expect(get.params).toMatchObject([{ key: 'full', value: '1' }])
    expect(get.headers[0]).toMatchObject({ enabled: false, description: 'why' })
    expect(get.auth).toMatchObject({ type: 'bearer', token: '{{token}}' })
    expect(get.scripts.postResponse).toBe('pm.test("ok", () => {})\n// two')
    expect(get.examples![0]).toMatchObject({ name: 'Updated', requestQuery: 'full=1' })
    expect(tree.variables!.map((v) => v.key)).toEqual(['host', 'id'])
    expect(warnings.join('\n')).toMatch(/pm\.sendRequest/)
    expect(warnings.join('\n')).toMatch(/PROPFIND/)
    expect(warnings.join('\n')).toMatch(/awsv4 authorization/)
    expect(warnings.join('\n')).toMatch(/Collection scripts/)
  })

  it('round-trips through export', () => {
    const written = JSON.parse(exportTree(tree, 'postman').text)
    expect(written.event).toEqual(postman.event)
    expect(written.auth).toEqual(postman.auth)
    const item = written.item[0].item[0]
    expect(item.protocolProfileBehavior).toEqual({ disableBodyPruning: true })
    expect(item.request.url.variable).toEqual([{ key: 'id', value: '9' }])
    expect(written.item[0].item[1].request.auth.type).toBe('awsv4')
    const again = importText(JSON.stringify(written))
    for (const name of ['Get user', 'Signed']) {
      const strip = (value: unknown) => JSON.stringify(value, (k, v) => (k === 'id' ? 0 : v))
      expect(strip(named(again.tree, name))).toBe(strip(named(tree, name)))
    }
  })
})

describe('GraphQL in Postman collections', () => {
  it('imports the query and variables as such, and writes them back', () => {
    const graphql = { query: 'query Q { a }', variables: '{"n":1}' }
    const { tree } = importText(
      JSON.stringify({
        info: postman.info,
        item: [
          {
            name: 'Ask',
            request: { method: 'POST', url: 'https://g.test', body: { mode: 'graphql', graphql } },
          },
        ],
      }),
    )
    expect(named(tree, 'Ask').body).toMatchObject({
      type: 'graphql',
      text: graphql.query,
      variables: graphql.variables,
    })
    const written = JSON.parse(exportTree(tree, 'postman').text)
    expect(written.item[0].request.body).toMatchObject({ mode: 'graphql', graphql })
  })
})

describe('invalid files', () => {
  it.each([
    ['not: [closed', /not valid JSON or YAML/],
    ['[1, 2]', /does not describe/],
    ['{"hello": 1}', /not a Flitzer, Postman/],
    ['{"openapi": "2.0"}', /not supported/],
    ['{"openapi": "3.0.0", "info": {}}', /info\.title/],
    ['{"openapi": "3.0.0", "info": {"title": "x"}}', /no paths/],
    ['{"swagger": "1.2"}', /Swagger 1\.2/],
    ['{"info": {"schema": "https://schema.getpostman.com/v1"}}', /v2\.0 and v2\.1/],
  ])('%s', (text, message) => {
    expect(() => importText(text)).toThrow(message)
  })

  it('refuses a YAML alias bomb', () => {
    let text = 'a: &a [x,x,x,x,x,x,x,x,x]\n'
    for (const [from, to] of ['ab', 'bc', 'cd', 'de']) {
      text += `${to}: &${to} [*${from},*${from},*${from},*${from},*${from},*${from},*${from}]\n`
    }
    expect(() => importText(text)).toThrow(/repeats references/)
  })
})

describe('documentation', () => {
  const tree = importText(JSON.stringify(postman)).tree
  tree.description = '<script>alert(1)</script>'
  const get = named(tree, 'Get user')
  get.headers.push({ id: 'h', enabled: true, key: 'Authorization', value: 'Bearer real-secret' })
  get.examples![0]!.body = '```nested fence```'
  const doc = documentation(tree)

  it('escapes markup and hides typed credentials', () => {
    const html = toHtml(doc)
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    const markdown = toMarkdown(doc)
    expect(markdown).not.toContain('<script>')
    expect(markdown).toContain('````')
    for (const output of [html, markdown]) {
      expect(output).not.toContain('real-secret')
      expect(output).toContain('Updates a user')
    }
  })
})

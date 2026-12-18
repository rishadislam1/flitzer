// Runs inside QuickJS, before the user's script. It builds the whole scripting API out of
// plain JavaScript and the input data: the host gives the sandbox no functions at all.
// Evaluates to the function that collects the results.
;(function (input) {
  'use strict'
  const tests = []
  const logs = []
  const changes = []
  const pending = []
  let headersChanged = false
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
  const cut = (text, length) => (text.length > length ? text.slice(0, length - 1) + '…' : text)

  function show(value) {
    if (typeof value === 'string') return value
    if (value instanceof Error) return String(value)
    try {
      const json = JSON.stringify(value)
      return json === undefined ? String(value) : json
    } catch {
      return String(value)
    }
  }
  const quote = (value) => cut(typeof value === 'string' ? JSON.stringify(value) : show(value), 200)

  // Console
  const logger =
    (level) =>
    (...args) => {
      if (logs.length < 200) logs.push({ level, message: cut(args.map(show).join(' '), 4000) })
    }
  const console = {
    log: logger('log'),
    debug: logger('log'),
    info: logger('info'),
    warn: logger('warn'),
    error: logger('error'),
  }

  // Assertions
  const typeOf = (value) =>
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

  function deepEqual(a, b) {
    if (Object.is(a, b)) return true
    if (typeOf(a) !== typeOf(b) || typeof a !== 'object' || a === null) return false
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => has(b, key) && deepEqual(a[key], b[key]))
    )
  }

  function readPath(value, path) {
    const parts = String(path)
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .filter(Boolean)
    let current = value
    for (const part of parts) {
      if (current === null || typeof current !== 'object' || !has(current, part)) {
        return { found: false }
      }
      current = current[part]
    }
    return { found: true, value: current }
  }

  class Assertion {
    constructor(actual, message) {
      this.actual = actual
      this.message = message
      this.negated = false
      this.isDeep = false
    }
    check(passed, expectation) {
      if (Boolean(passed) === this.negated) {
        const not = this.negated ? 'not ' : ''
        const prefix = this.message ? this.message + ': ' : ''
        throw new Error(`${prefix}expected ${quote(this.actual)} ${not}${expectation}`)
      }
      return this
    }
    equal(expected) {
      const same = this.isDeep ? deepEqual(this.actual, expected) : this.actual === expected
      return this.check(same, `to equal ${quote(expected)}`)
    }
    eql(expected) {
      return this.check(deepEqual(this.actual, expected), `to deeply equal ${quote(expected)}`)
    }
    a(type) {
      return this.check(typeOf(this.actual) === String(type).toLowerCase(), `to be a ${type}`)
    }
    include(expected) {
      const actual = this.actual
      let found = false
      if (typeof actual === 'string') found = actual.includes(expected)
      else if (Array.isArray(actual)) {
        found = actual.some((item) =>
          this.isDeep || typeof expected === 'object'
            ? deepEqual(item, expected)
            : item === expected,
        )
      } else if (actual && typeof actual === 'object' && expected && typeof expected === 'object') {
        found = Object.keys(expected).every((key) => deepEqual(actual[key], expected[key]))
      }
      return this.check(found, `to include ${quote(expected)}`)
    }
    property(path, expected) {
      const property = readPath(this.actual, path)
      if (arguments.length < 2) {
        this.check(property.found, `to have property ${quote(path)}`)
      } else {
        this.check(
          property.found && deepEqual(property.value, expected),
          `to have property ${quote(path)} equal to ${quote(expected)}`,
        )
      }
      if (!this.negated && property.found) return new Assertion(property.value, this.message)
      return this
    }
    lengthOf(length) {
      return this.check(this.actual?.length === length, `to have length ${length}`)
    }
    above(limit) {
      return this.check(this.actual > limit, `to be above ${limit}`)
    }
    below(limit) {
      return this.check(this.actual < limit, `to be below ${limit}`)
    }
    least(limit) {
      return this.check(this.actual >= limit, `to be at least ${limit}`)
    }
    most(limit) {
      return this.check(this.actual <= limit, `to be at most ${limit}`)
    }
    within(low, high) {
      return this.check(this.actual >= low && this.actual <= high, `to be within ${low}..${high}`)
    }
    match(pattern) {
      return this.check(pattern.test(this.actual), `to match ${pattern}`)
    }
    oneOf(list) {
      return this.check(
        list.some((item) => deepEqual(item, this.actual)),
        `to be one of ${quote(list)}`,
      )
    }
    keys(...names) {
      const wanted = names.flat()
      return this.check(
        this.actual && wanted.every((key) => has(this.actual, key)),
        `to have keys ${quote(wanted)}`,
      )
    }
  }

  const flag = (name, change) =>
    Object.defineProperty(Assertion.prototype, name, {
      get() {
        change(this)
        return this
      },
    })
  for (const word of 'to be been is that which and has have with at of same'.split(' ')) {
    // `a` and `include` are methods; these only make the sentence read well.
    flag(word, () => {})
  }
  flag('not', (self) => (self.negated = !self.negated))
  flag('deep', (self) => (self.isDeep = true))
  const state = (name, test, expectation) =>
    Object.defineProperty(Assertion.prototype, name, {
      get() {
        return this.check(test(this.actual), expectation)
      },
    })
  state('ok', (v) => v, 'to be truthy')
  state('true', (v) => v === true, 'to be true')
  state('false', (v) => v === false, 'to be false')
  state('null', (v) => v === null, 'to be null')
  state('undefined', (v) => v === undefined, 'to be undefined')
  state('exist', (v) => v !== null && v !== undefined, 'to exist')
  state(
    'empty',
    (v) =>
      typeof v === 'string' || Array.isArray(v) ? v.length === 0 : Object.keys(v).length === 0,
    'to be empty',
  )
  const alias = (name, of) => (Assertion.prototype[name] = Assertion.prototype[of])
  alias('equals', 'equal')
  alias('eq', 'equal')
  alias('eqls', 'eql')
  alias('an', 'a')
  alias('includes', 'include')
  alias('contain', 'include')
  alias('contains', 'include')
  alias('length', 'lengthOf')
  alias('greaterThan', 'above')
  alias('lessThan', 'below')
  alias('gte', 'least')
  alias('lte', 'most')

  const expect = (actual, message) => new Assertion(actual, message)

  // Response
  function responseApi(data) {
    let parsed
    const header = (name) => {
      const wanted = String(name).toLowerCase()
      const values = data.headers.filter(([key]) => key.toLowerCase() === wanted)
      return values.length ? values.map(([, value]) => value).join(', ') : undefined
    }
    const json = () => {
      if (parsed === undefined) {
        try {
          parsed = JSON.parse(data.body)
        } catch {
          throw new Error('The response body is not valid JSON')
        }
      }
      return parsed
    }

    const assertions = (negated) => {
      const check = (passed, expectation) => {
        if (Boolean(passed) === negated) {
          throw new Error(`expected the response ${negated ? 'not ' : ''}${expectation}`)
        }
      }
      const have = {
        status(expected) {
          const actual = typeof expected === 'number' ? data.code : data.status
          check(
            actual === expected,
            `to have status ${quote(expected)}, but it was ${quote(actual)}`,
          )
        },
        header(name, value) {
          const actual = header(name)
          if (arguments.length < 2) check(actual !== undefined, `to have the header ${quote(name)}`)
          else {
            check(
              actual === String(value),
              `to have header ${quote(name)} equal to ${quote(value)}, but it was ${quote(actual)}`,
            )
          }
        },
        body(expected) {
          check(data.body === expected, `to have the body ${quote(expected)}`)
        },
        jsonBody(path, value) {
          if (arguments.length === 0) {
            let valid = true
            try {
              json()
            } catch {
              valid = false
            }
            return check(valid, 'to have a JSON body')
          }
          const found = readPath(json(), path)
          if (arguments.length === 1) return check(found.found, `body to contain ${quote(path)}`)
          check(
            found.found && deepEqual(found.value, value),
            `body ${quote(path)} to equal ${quote(value)}, but it was ${quote(found.value)}`,
          )
        },
      }
      const be = {}
      const kind = (name, test, expectation) =>
        Object.defineProperty(be, name, { get: () => check(test(), expectation) })
      kind('ok', () => data.code === 200, 'to be 200 OK')
      kind('success', () => data.code >= 200 && data.code < 300, 'to be successful')
      kind('clientError', () => data.code >= 400 && data.code < 500, 'to be a client error')
      kind('serverError', () => data.code >= 500, 'to be a server error')
      kind(
        'json',
        () => {
          try {
            json()
            return true
          } catch {
            return false
          }
        },
        'to be JSON',
      )
      return { have, be }
    }

    return Object.freeze({
      code: data.code,
      status: data.status,
      responseTime: data.responseTime,
      responseSize: data.size,
      headers: Object.freeze({
        get: header,
        has: (name) => header(name) !== undefined,
        toObject: () => Object.fromEntries(data.headers),
      }),
      text: () => data.body,
      json,
      get to() {
        const positive = assertions(false)
        return { ...positive, have: positive.have, be: positive.be, not: assertions(true) }
      },
    })
  }

  // Variables
  const text = (value) => (typeof value === 'string' ? value : show(value))
  function scope(name, values) {
    const record = (op, key, value) => {
      if (changes.length >= 1000) throw new Error('Too many variable changes')
      if (typeof key !== 'string' || !key || key.length > 200) {
        throw new Error('A variable needs a name of at most 200 characters')
      }
      changes.push({ scope: name, op, key, value })
    }
    return Object.freeze({
      get: (key) => (has(values, key) ? values[key] : undefined),
      has: (key) => has(values, key),
      toObject: () => ({ ...values }),
      set(key, value) {
        const stored = value === undefined ? '' : text(value)
        if (stored.length > 64000) throw new Error(`The value of "${key}" is too long`)
        record('set', key, stored)
        values[key] = stored
      },
      unset(key) {
        if (!has(values, key)) return
        record('unset', key, '')
        delete values[key]
      },
    })
  }

  const stores = input.variables
  const environment = scope('environment', stores.environment)
  const globals = scope('globals', stores.globals)
  const collectionVariables = scope('collection', stores.collection)
  const local = scope('local', stores.local)
  const iterationData = Object.freeze({
    get: (key) => (has(stores.data, key) ? stores.data[key] : undefined),
    has: (key) => has(stores.data, key),
    toObject: () => ({ ...stores.data }),
  })
  // Strongest first: what a script set, the data row, then the three stored scopes.
  const layers = [local, iterationData, environment, collectionVariables, globals]
  const variables = Object.freeze({
    get: (key) => layers.find((layer) => layer.has(key))?.get(key),
    has: (key) => layers.some((layer) => layer.has(key)),
    set: local.set,
    unset: local.unset,
    replaceIn: (value) =>
      String(value).replace(
        /\{\{\s*([^{}]+?)\s*\}\}/g,
        (match, key) => variables.get(key) ?? match,
      ),
  })

  // Request
  let headers = input.request.headers.map((item) => ({ ...item }))
  const indexOf = (name) =>
    headers.findIndex((item) => item.name.toLowerCase() === String(name).toLowerCase())
  const put = (header, replace) => {
    const name = header?.key ?? header?.name
    if (!name) throw new Error('A header needs a key and a value')
    const item = { name: String(name), value: text(header.value ?? '') }
    const at = replace ? indexOf(item.name) : -1
    if (at >= 0) headers[at] = item
    else headers.push(item)
    if (headers.length > 500) throw new Error('Too many headers')
    headersChanged = true
  }
  const request = Object.freeze({
    method: input.request.method,
    url: input.request.url,
    body: input.request.body,
    headers: Object.freeze({
      get: (name) => headers[indexOf(name)]?.value,
      has: (name) => indexOf(name) >= 0,
      add: (header) => put(header, false),
      upsert: (header) => put(header, true),
      remove(name) {
        const kept = headers.filter(
          (item) => item.name.toLowerCase() !== String(name).toLowerCase(),
        )
        headersChanged ||= kept.length !== headers.length
        headers = kept
      },
    }),
  })

  // Tests
  function record(name, status, error) {
    if (tests.length >= 500) throw new Error('Too many tests')
    tests.push({
      name: cut(String(name), 500),
      status,
      error:
        error === undefined
          ? null
          : cut(error instanceof Error ? error.message : show(error), 2000),
    })
    return tests[tests.length - 1]
  }
  function test(name, run) {
    const result = record(name, 'passed')
    const fail = (error) => {
      result.status = 'failed'
      result.error = cut(error instanceof Error ? error.message : show(error), 2000)
    }
    try {
      let finished = true
      const done = (error) => {
        finished = true
        if (error) fail(error)
      }
      if (run.length > 0) finished = false
      const returned = run(done)
      if (returned && typeof returned.then === 'function') {
        finished = false
        returned.then(
          () => (finished = true),
          (error) => done(error),
        )
      }
      pending.push(() => finished || fail('The test did not finish'))
    } catch (error) {
      fail(error)
    }
  }
  test.skip = (name) => void record(name, 'skipped')

  const api = {
    test,
    expect,
    environment,
    globals,
    collectionVariables,
    variables,
    iterationData,
    request,
    info: Object.freeze({
      requestName: input.info.requestName,
      iteration: input.info.iteration,
      iterationCount: input.info.iterationCount,
      eventName: input.phase,
    }),
    sendRequest() {
      throw new Error('sendRequest is not supported: scripts cannot use the network')
    },
  }
  if (input.response) api.response = responseApi(input.response)

  // Base64 of the characters' low bytes, as browsers do it.
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  globalThis.btoa = (value) => {
    const bytes = String(value)
    let out = ''
    for (let i = 0; i < bytes.length; i += 3) {
      const chunk = [0, 1, 2].map((n) => (i + n < bytes.length ? bytes.charCodeAt(i + n) : 0))
      if (chunk.some((code) => code > 255)) throw new Error('btoa only takes Latin-1 text')
      const bits = (chunk[0] << 16) | (chunk[1] << 8) | chunk[2]
      const used = Math.min(bytes.length - i, 3) + 1
      for (let n = 0; n < 4; n++) out += n < used ? ALPHABET[(bits >> (18 - 6 * n)) & 63] : '='
    }
    return out
  }
  globalThis.atob = (value) => {
    const clean = String(value).replace(/[\s=]/g, '')
    let bits = 0
    let size = 0
    let out = ''
    for (const char of clean) {
      const index = ALPHABET.indexOf(char)
      if (index < 0) throw new Error('atob was given text that is not base64')
      bits = ((bits << 6) | index) & 0xffffff
      size += 6
      if (size >= 8) out += String.fromCharCode((bits >> (size -= 8)) & 255)
    }
    return out
  }

  globalThis.console = console
  globalThis.pm = globalThis.flitzer = Object.freeze(api)

  return function collect(error) {
    for (const settle of pending) settle()
    return JSON.stringify({
      tests,
      logs,
      changes,
      error: error ?? null,
      headers: headersChanged ? headers : null,
    })
  }
})

export const SNIPPETS = {
  preRequest: [
    ['Set a variable', `pm.environment.set('name', 'value')`],
    ['Timestamp variable', `pm.variables.set('timestamp', Date.now())`],
    [
      'Add a header',
      `pm.request.headers.upsert({ key: 'X-Request-Id', value: String(Date.now()) })`,
    ],
    ['Log a variable', `console.log(pm.variables.get('name'))`],
  ],
  postResponse: [
    ['Status is 200', `pm.test('Status is 200', () => {\n  pm.response.to.have.status(200)\n})`],
    [
      'Response time',
      `pm.test('Responds within 500 ms', () => {\n  pm.expect(pm.response.responseTime).to.be.below(500)\n})`,
    ],
    [
      'JSON body value',
      `pm.test('Body has the expected value', () => {\n  const body = pm.response.json()\n  pm.expect(body.id).to.equal(1)\n})`,
    ],
    [
      'Header value',
      `pm.test('Returns JSON', () => {\n  pm.expect(pm.response.headers.get('Content-Type')).to.include('application/json')\n})`,
    ],
    ['Save from response', `pm.environment.set('token', pm.response.json().token)`],
  ],
} as const

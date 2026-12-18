/** A finished run as a summary, and as JSON, JUnit XML or a standalone HTML page. */
import type { ReportFormat } from '@flitzer/contracts'
import type { RequestReport, RunEnd } from '@flitzer/runner'

export interface RunReport {
  name: string
  startedAt: string
  durationMs: number
  end: RunEnd
  results: RequestReport[]
}

export function summarize(results: RequestReport[]) {
  const tests = results.flatMap((result) => result.tests)
  const count = (status: string) => tests.filter((test) => test.status === status).length
  return {
    requests: results.length,
    failedRequests: results.filter((result) => !result.passed).length,
    tests: tests.length,
    passedTests: count('passed'),
    failedTests: count('failed'),
    skippedTests: count('skipped'),
  }
}

const escape = (text: string) =>
  text
    // XML cannot hold most control characters, not even escaped.
    .replace(/(?![\t\n\r])\p{Cc}/gu, '\uFFFD')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

function junit(run: RunReport): string {
  const suites = run.results.map((result) => {
    // A request without tests still counts as one case.
    const cases = result.tests.map((test) => ({
      name: test.name,
      body:
        test.status === 'failed'
          ? `<failure message="${escape(test.error ?? 'Failed')}"/>`
          : test.status === 'skipped'
            ? '<skipped/>'
            : '',
    }))
    if (result.error) {
      cases.push({ name: 'Request', body: `<error message="${escape(result.error)}"/>` })
    } else if (cases.length === 0) cases.push({ name: 'Request', body: '' })
    const title = `${result.name} (iteration ${result.iteration + 1})`
    const failures = cases.filter((item) => item.body.startsWith('<failure')).length
    const errors = cases.filter((item) => item.body.startsWith('<error')).length
    return `  <testsuite name="${escape(title)}" tests="${cases.length}" failures="${failures}" errors="${errors}" time="${(result.durationMs ?? 0) / 1000}">
${cases
  .map(
    (item) =>
      `    <testcase name="${escape(item.name)}" classname="${escape(title)}">${item.body}</testcase>`,
  )
  .join('\n')}
  </testsuite>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="${escape(run.name)}" time="${run.durationMs / 1000}">
${suites.join('\n')}
</testsuites>
`
}

function html(run: RunReport): string {
  const totals = summarize(run.results)
  const rows = run.results
    .map((result) => {
      const tests = result.tests
        .map(
          (test) =>
            `<li class="${test.status}">${escape(test.status)}: ${escape(test.name)}${test.error ? ` — ${escape(test.error)}` : ''}</li>`,
        )
        .join('')
      const logs = result.logs.map((log) => `${log.level}: ${log.message}`).join('\n')
      return `<section>
<h2 class="${result.passed ? 'passed' : 'failed'}">${result.passed ? 'Passed' : 'Failed'} · ${escape(result.name)} <small>#${result.iteration + 1}</small></h2>
<p><code>${escape(result.method)} ${escape(result.url)}</code> · ${result.httpStatus ?? 'no response'} · ${result.durationMs ?? '–'} ms</p>
${result.error ? `<p class="failed">${escape(result.error)}</p>` : ''}<ul>${tests}</ul>
${logs ? `<h3>Log</h3><pre>${escape(logs)}</pre>` : ''}${result.responseExcerpt ? `<h3>Response</h3><pre>${escape(result.responseExcerpt)}</pre>` : ''}
</section>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escape(run.name)} — test report</title>
<style>body{font:14px system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}
section{border-top:1px solid #ddd}h2{font-size:1rem}.passed{color:#137333}.failed{color:#b3261e}
pre{background:#f4f4f4;padding:.5rem;overflow:auto;white-space:pre-wrap}</style></head><body>
<h1>${escape(run.name)}</h1>
<p>${escape(run.startedAt)} · ${escape(run.end)} · ${run.durationMs} ms</p>
<p>${totals.requests} requests (${totals.failedRequests} failed) · ${totals.tests} tests: ${totals.passedTests} passed, ${totals.failedTests} failed, ${totals.skippedTests} skipped</p>
${rows}
</body></html>
`
}

export function formatReport(run: RunReport, format: ReportFormat): string {
  if (format === 'xml') return junit(run)
  if (format === 'html') return html(run)
  return JSON.stringify({ ...run, summary: summarize(run.results) }, null, 2)
}

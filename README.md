<p align="center"><img src="assets/logowithletter.jpg" alt="Flitzer" width="480"></p>

# Flitzer Desktop (`flitzer`)

A local-first desktop app for building, testing, debugging and documenting APIs, with optional collaboration for teams of up to 5. All features are free.

> **Status: GraphQL, WebSocket, Socket.IO, Server-Sent Events and gRPC are complete**, alongside HTTP requests, collections, tests, specifications, documentation and local mock servers. No account is needed.

Backend: [flitzerAPI](https://github.com/rishadislam1/flitzerAPI)

## Download

<p>
  <a href="https://github.com/rishadislam1/flitzer/releases/latest"><img src="https://img.shields.io/badge/Download-Flitzer%20for%20Windows-0078D4?style=for-the-badge" alt="Download Flitzer for Windows"></a>
</p>

Windows 10 or 11, 64-bit. On the release page, download `Flitzer-Setup-<version>-x64.exe` and run it. The installer is not code-signed yet, so Windows may show "Windows protected your PC": choose **More info**, then **Run anyway**. See [Installation](docs/INSTALLATION.md). There are no macOS or Linux downloads yet.

## Stack

In use: Electron, React (with the React Compiler), TypeScript, Vite via electron-vite, Tailwind CSS, shadcn/ui-style components on Radix, Zustand, react-resizable-panels, Zod, Electron Builder, Vitest, React Testing Library, Playwright, ESLint, Prettier. Also Monaco Editor and SQLite (Node's built-in `node:sqlite`), and QuickJS compiled to WebAssembly for scripts.

## Getting started

Requires Node.js 22.12 or newer. `npm install` also downloads the Electron runtime.

```bash
npm install
npm run dev           # app with hot reload
npm run build         # type check and production build into apps/desktop/out
npm start             # run the production build
npm run package:win   # Windows installer in apps/desktop/release
npm run package:dir   # unpacked app only
```

## Checks

```bash
npm test              # unit and component tests
npm run test:e2e      # launches the built app; run `npm run build` first
npm run typecheck
npm run lint
npm run format:check  # `npm run format` to fix
```

CI runs all of these on Windows.

## Layout

```
apps/desktop/src/main       window, hardening, app:// protocol, IPC, logging, config
apps/desktop/src/preload    the window.flitzer bridge
apps/desktop/src/renderer   React UI
  components/ui             reusable components
  features/<name>           layout, request, response, collections, environments,
                            variables, history, testing, runner, developer, dialogs,
                            commands, theme
  store                     Zustand stores
  index.css                 design tokens
apps/desktop/e2e            Playwright tests
packages/contracts          IPC channels, schemas and types
packages/engine             HTTP execution, independent of Electron
packages/storage            SQLite migrations and repositories, independent of Electron
packages/sandbox            runs user scripts in QuickJS
packages/interchange        OpenAPI, Swagger, Postman and documentation converters
packages/mock               the local mock server
packages/protocols          WebSocket, Socket.IO, SSE and gRPC clients, independent of Electron
packages/versioning         collection changes, version numbers, line and response comparison
packages/ai                 the AI client, redaction and prompts
apps/runner                 the cloud monitoring worker
apps/cli                    the flitzer command for terminals and CI
```

## Keyboard shortcuts

On macOS, Cmd replaces Ctrl.

| Keys | Action |
|---|---|
| Ctrl+K | Command palette |
| Ctrl+T / Ctrl+W | New tab / close tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+L | Focus URL |
| Ctrl+Enter | Send |
| Ctrl+S | Save request |
| Ctrl+B | Toggle sidebar |
| Ctrl+\\ | Response below or beside |
| Ctrl+Shift+L | Switch theme |
| Ctrl+, | Settings |

Add an action in `features/commands/commands.ts`; it gets the shortcut and a palette entry.

## UI rules

The interface uses **Exo 2** (SIL Open Font License, shipped in `licenses/`), bundled so it works offline. Code, JSON and addresses stay monospaced.

Use the color tokens from `index.css`, not raw colors. The packaged CSP forbids injected `<style>` tags, so keep Radix menus non-modal and use the native `<dialog>` for modals.

## Using the app

1. `Ctrl+T` opens a request tab. Pick a method and type a URL.
2. Fill in Params, Auth (Bearer, Basic or API key), Headers and Body (JSON, XML, text, form-data, URL-encoded or binary file).
3. `Ctrl+Enter` or Send. Cancel stops a request in flight.
4. Read the response as formatted text, a JSON tree, raw text or a preview, with its headers, cookies, status, time and size.

## Saving and organizing

- **Save** (`Ctrl+S`) puts a request in a collection or folder. The "⋯" menu on each item renames, duplicates, reorders, moves, exports or deletes it.
- **Variables:** write `{{name}}` in the URL, parameters, headers, authorization or body. The active environment wins over the collection, which wins over the globals. A request with an undefined variable is not sent; the message names it.
- **History** keeps the last 1,000 sends and can be searched and filtered. It stores the request as typed, without responses.
- **Open tabs** come back after a restart, including unsaved edits. Closing a tab with unsaved changes asks first.
- **Export** writes one collection to a JSON file with credentials removed; **Import** always adds a new collection. This is Flitzer's own format, not Postman's or OpenAPI. Check a file before sharing it: a credential under an unusual name can remain.

Data lives in `flitzer.db` in Electron's user data folder (`%APPDATA%\Flitzer` on Windows). Everything you type into it is encrypted with the operating system's key store; names and HTTP methods stay readable. A copied database cannot be opened by another user or computer, so use Export to move collections.

Uploads are limited to 100 MB, and the response view shows the first 1 MB of larger bodies.

## Scripts and tests

Each request has a pre-request and a post-response script, in the **Scripts** tab. The API follows Postman's; `pm` and `flitzer` are the same object.

```js
pm.test('returns the user', () => {
  pm.response.to.have.status(200)
  pm.expect(pm.response.responseTime).to.be.below(500)
  pm.expect(pm.response.headers.get('Content-Type')).to.include('application/json')
  pm.expect(pm.response.json()).to.have.property('id', 1)
})
pm.environment.set('token', pm.response.json().token)
```

Available: `pm.test` (and `.skip`), `pm.expect` (a subset of Chai), `pm.response`, `pm.request.headers`, `pm.environment`, `pm.globals`, `pm.collectionVariables`, `pm.variables`, `pm.iterationData`, `pm.info`, `console`, `btoa` and `atob`. Not supported: `pm.sendRequest`, `require`, timers, JSON schema, cookies and Postman's bundled libraries.

**Collection runner:** "⋯" → Run on a collection or folder. Choose requests, iterations, delay and stop-on-failure, optionally with a CSV or JSON data file (one row per iteration). **Stop** finishes the current request; **Cancel** aborts it. A request fails if it cannot be sent, a script errors or a test fails; a 4xx or 5xx status alone does not. Reports export as HTML, JSON or JUnit XML, with secret variable values masked.

**Safety:** a script runs in its own thread inside a QuickJS interpreter with no file system, network, process or Electron access. It is limited to 5 seconds, 64 MB and 5 MB of response body. Scripts in an imported collection do not run until you trust them. A script you run can read your variables and change the request, so read scripts you did not write.

## Specifications, documentation and mocks

**Import** (one button, the format is recognised): Flitzer, Postman Collection v2.0/v2.1, OpenAPI 3.x and Swagger 2.0, as JSON or YAML, up to 20 MB. After importing another tool's file, a report lists what is not supported. References to other files or addresses are never fetched.

**Export** (collection menu): Flitzer, Postman v2.1, or OpenAPI as JSON or YAML. Credentials are left out, including sensitive values in example headers and JSON bodies. Request body text is written as typed.

What a round trip keeps:

- Postman: folders, requests, variables, scripts, examples, descriptions, and (for export only) authorization types Flitzer cannot send yet and collection or folder scripts.
- OpenAPI 3: components, `$ref` schemas, servers, tags and unknown operation fields. Nested folders become one tag each.
- Swagger 2.0 is converted; it is exported as OpenAPI 3.

**Examples and descriptions:** the request's **Docs** tab, or **Save as example** on a response. The collection or folder menu's **Documentation** shows the generated pages and saves them as HTML or Markdown.

**Mock server** (collection menu): answers from the saved examples. `{id}` segments match any value and fill `{{id}}` in the body. Send `x-mock-response-name` or `x-mock-response-code` to choose an example; otherwise the example whose query matches wins, then the first successful one. An example's own delay replaces the server's. It binds to `127.0.0.1` only, checks the `Host` header, keeps CORS off unless you turn it on, can require an `x-mock-key` header, runs no scripts and stops when Flitzer closes.

## Protocols

**GraphQL** is a body type of an ordinary request: choose **Body → GraphQL** (or "New GraphQL request" in the palette), write the query or mutation and its variables, and send. Headers, authorization, history, scripts, saving and the collection runner work as for any request. The **GraphQL** tab of the response lists errors and shows the data.

**WebSocket, Socket.IO, Server-Sent Events and gRPC** open in their own tabs, from the plug button next to the tabs or the command palette. Each tab has authorization, headers, settings and a connection log you can filter.

| Protocol | What is supported |
|---|---|
| WebSocket | `ws` and `wss`, subprotocols, text messages; binary messages are shown as base64 |
| Socket.IO | Server 3.x and 4.x, namespaces (the URL path), server path, events, acknowledgements, `auth` payload |
| SSE | Event names and ids, reconnection with `Last-Event-ID` and the server's `retry` |
| gRPC | Reflection (v1 and v1alpha) or a `.proto` file; unary, server, client and bidirectional streaming; metadata; `grpc://` and `grpcs://` |

**History → Connections** lists past connections and opens them again. What was typed is stored encrypted; messages are never stored.

Limits: connections cannot be saved into collections or run by the collection runner; they use global and environment variables; the cookie jar and redirects of the HTTP engine do not apply, and gRPC does not use the app's proxy; client certificates, GraphQL subscriptions and schema browsing, binary sending and gRPC-Web are not supported. A log keeps 1,000 events and shows the first 256 KB of a message.

## HTTP engine

```ts
const result = await window.flitzer.http.execute({
  executionId: crypto.randomUUID(),
  method: 'GET',
  url: 'https://localhost:7071/weatherforecast',
  query: [],
  headers: [],
  body: { type: 'none' },
  settings: {
    timeoutMs: 30_000, followRedirects: true, maxRedirects: 10,
    verifyTls: true, useCookies: true, proxyUrl: null,
  },
})
```

`result.data` is either `{ status: 'completed', response }` or `{ status: 'failed', error }`. A 4xx or 5xx is a completed response with `httpError` set. Also available: `http.cancel`, `http.readBody`, `http.onProgress`, `cookies.list` and `cookies.clear`.

Requests use this computer's proxy unless **Settings → Proxy** or the request says otherwise. Not supported yet: HTTP/2, client certificates and SOCKS proxies.

## Adding an IPC operation

1. Add the channel to `packages/contracts/src/channels.ts` and its request and response schemas to `ipc.ts`, and extend `FlitzerApi`.
2. Add the handler in `apps/desktop/src/main/ipc/handlers.ts`.
3. Add one function in `apps/desktop/src/preload/index.ts`.

The type checker fails if a handler or bridge function is missing.

## Team work (optional)

Everything above works without an account. To share, open **Team** in the sidebar, keep the hosted server address or enter your own ([flitzerAPI](https://github.com/rishadislam1/flitzerAPI)) and sign in or create an account.

- Create a workspace and invite people by email address. No email is sent: pass on the code shown, and they choose **Join**. A workspace has at most 5 members, owner included.
- Share a collection from its menu, or an environment from the Environments view. Owners and editors change shared items; viewers only receive them.
- Changes made offline are sent later. If two people changed the same item, **Review changes** lets you keep yours or use theirs.
- Version history (menu of a shared item) restores an earlier version. Activity shows who did what.
- Requests are always sent from your own computer. Passwords, tokens and secret variable values are not uploaded; each person fills in their own. Text typed into bodies, scripts and descriptions is uploaded.

Not shared: global variables, history, cookies, uploaded files, mock settings and connections.

The two-person end-to-end test needs a running server: set `FLITZER_CLOUD_URL` and run `npm run test:e2e`.

## Cloud monitoring (optional)

A workspace can have the server check an API on a schedule: **Team**, then the heart icon next to a workspace. A monitor sends one request or runs a shared collection with its tests, records history and reports, and emails members when it goes down or recovers. Checks run on the server's workers (`apps/runner`), never on your computer; sending requests and the collection runner do not depend on them. Workers reach public addresses only. Deployment is described in the [flitzerAPI](https://github.com/rishadislam1/flitzerAPI) README.

Monitor secrets are a deliberate upload: stored encrypted, never shown again, and sent only to the hosts listed on the monitor. Scripts in a monitored collection run in the worker's sandbox. A collection monitor uses the shared collection's requests and variables and one shared environment; global variables, cookies from earlier runs and uploaded files are not available.

The end-to-end test needs a server with a runner key: set `FLITZER_CLOUD_URL` and `FLITZER_RUNNER_KEY`, build the worker, and run `npm run test:e2e`.

## Versions, Git and comparison

The menu of a collection has **Versions and changes** and **Git**.

- A version is a kept copy of the collection. Flitzer suggests the next number from what changed: a removed request or a changed method or path is a major version. Compare any two, save the changelog, or restore one as a new collection (the current one is never overwritten).
- Git uses the `git` installed on your computer. Choose a folder; Flitzer writes the collection there as `<name>.flitzer.json` without credentials and commits only that file. Pull is fast-forward only. A file changed by someone else is not overwritten unless you say so. Repository hooks do not run. Link only repositories you trust: other settings in a repository's Git configuration still apply.

In the response panel, **Set baseline** and **Compare** show how two answers differ, the **Debug** tab shows the timeline, sent headers, redirects and certificate, and **Export** copies the request as cURL or fetch, or saves HAR or JSON. Credentials are left out unless you tick the box. Redaction recognises common names and shapes, not every secret: read before you share.

## Command line and CI

```
npm run build -w @flitzer/cli
node apps/cli/dist/flitzer.mjs run shop.flitzer.json --env staging.json --secret token=API_TOKEN --report junit=results.xml
node apps/cli/dist/flitzer.mjs diff old.flitzer.json new.flitzer.json --fail-on-breaking
```

`run` accepts Flitzer, Postman and OpenAPI files. `--help` lists every option. Exit code 0 means passed, 1 failed, 2 could not run. Pass secrets with `--secret name=ENV_VARIABLE`, not `--var`, so that they stay out of the command line. The CLI is one file, `apps/cli/dist/flitzer.mjs`, that needs only Node 24; it is not published to npm.

A GitHub Actions step for a repository that holds a collection and a copy of that file:

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 24
- run: node tools/flitzer.mjs run api/shop.flitzer.json --secret token=API_TOKEN --report junit=results.xml
  env:
    API_TOKEN: ${{ secrets.API_TOKEN }}
```

(Copy `apps/cli/dist/flitzer.mjs` to `tools/flitzer.mjs`.)

## AI assistance (optional)

Off until you turn it on under **AI settings** (Ctrl+K) with your own Anthropic API key, which is encrypted on your computer. It drafts a request from a description, tests for a response and documentation for a collection. Every time, you first see the exact text that would go to `api.anthropic.com` and nothing leaves until you press Send. Known secrets and credential-shaped values are removed, but check the preview. Drafts are never sent or run by themselves. A declined request may be answered by another of Anthropic's models. Anthropic bills your account.

## Configuration and logs

Copy `apps/desktop/.env.example` to `apps/desktop/.env.local` to set the log level. Values are compiled into the app, so never put secrets there. Logs are written to `main.log` in Electron's logs folder (`%APPDATA%\Flitzer\logs` on Windows).

Installers are unsigned, so Windows SmartScreen will warn.

## Screenshots

Development screenshots are kept in [screenshot/](screenshot).

## Documentation

| Document | Contents |
|---|---|
| [User guide](docs/USER_GUIDE.md) | Using the app, settings, proxy, teams |
| [Installation](docs/INSTALLATION.md) | Install, update, uninstall, recover |
| [Development](docs/DEVELOPMENT.md) | Setup, tests, release build |
| [Security guide](docs/SECURITY_GUIDE.md) | Advice and the pre-release review |
| [Known limitations](docs/KNOWN_LIMITATIONS.md) | What does not work yet |
| [Release checklist](docs/RELEASE_CHECKLIST.md) | Steps before distributing |
| [Project specification](docs/PROJECT_SPECIFICATION.md) | Requirements and UI direction |
| [System architecture](docs/SYSTEM_ARCHITECTURE.md) | Modules, execution engine, data ownership, folder layout |
| [Database design](docs/DATABASE_DESIGN.md) | SQLite and PostgreSQL schemas |
| [Security architecture](docs/SECURITY_ARCHITECTURE.md) | Electron, IPC, credentials, authentication |
| [Development roadmap](docs/DEVELOPMENT_ROADMAP.md) | Phases, testing, risks, decisions |
| [Feature matrix](docs/FEATURE_MATRIX.md) | Feature to phase mapping |

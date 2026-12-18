<p align="center"><img src="assets/logowithletter.jpg" alt="Flitzer" width="480"></p>

# Flitzer Desktop (`flitzer`)

A local-first desktop app for building, testing, debugging and documenting APIs, with optional collaboration for teams of up to 5. All features are free.

> **Status: request builder and response viewer are complete.** You can build, send, cancel and inspect HTTP requests. Nothing is saved between launches yet.

Backend: [flitzerAPI](https://github.com/rishadislam1/flitzerAPI)

## Stack

In use: Electron, React (with the React Compiler), TypeScript, Vite via electron-vite, Tailwind CSS, shadcn/ui-style components on Radix, Zustand, react-resizable-panels, Zod, Electron Builder, Vitest, React Testing Library, Playwright, ESLint, Prettier. Planned: Monaco Editor, SQLite.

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
  features/<name>           layout, request, response, collections, commands, theme
  store                     Zustand stores
  index.css                 design tokens
apps/desktop/e2e            Playwright tests
packages/contracts          IPC channels, schemas and types
packages/engine             HTTP execution, independent of Electron
```

## Keyboard shortcuts

On macOS, Cmd replaces Ctrl.

| Keys | Action |
|---|---|
| Ctrl+K | Command palette |
| Ctrl+T / Ctrl+W | New tab / close tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+L | Focus URL |
| Ctrl+Enter | Send (not functional yet) |
| Ctrl+B | Toggle sidebar |
| Ctrl+\\ | Response below or beside |
| Ctrl+Shift+L | Switch theme |

Add an action in `features/commands/commands.ts`; it gets the shortcut and a palette entry.

## UI rules

Use the color tokens from `index.css`, not raw colors. The packaged CSP forbids injected `<style>` tags, so keep Radix menus non-modal and use the native `<dialog>` for modals.

## Using the app

1. `Ctrl+T` opens a request tab. Pick a method and type a URL.
2. Fill in Params, Auth (Bearer, Basic or API key), Headers and Body (JSON, XML, text, form-data, URL-encoded or binary file).
3. `Ctrl+Enter` or Send. Cancel stops a request in flight.
4. Read the response as formatted text, a JSON tree, raw text or a preview, with its headers, cookies, status, time and size.

Uploads are limited to 100 MB, and the response view shows the first 1 MB of larger bodies.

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

Not supported yet: HTTP/2, client certificates, SOCKS proxies and automatic system proxy detection.

## Adding an IPC operation

1. Add the channel to `packages/contracts/src/channels.ts` and its request and response schemas to `ipc.ts`, and extend `FlitzerApi`.
2. Add the handler in `apps/desktop/src/main/ipc/handlers.ts`.
3. Add one function in `apps/desktop/src/preload/index.ts`.

The type checker fails if a handler or bridge function is missing.

## Configuration and logs

Copy `apps/desktop/.env.example` to `apps/desktop/.env.local` to set the log level. Values are compiled into the app, so never put secrets there. Logs are written to `main.log` in Electron's logs folder (`%APPDATA%\Flitzer\logs` on Windows).

Installers are unsigned, so Windows SmartScreen will warn.

## Screenshots

Development screenshots are kept in [screenshot/](screenshot).

## Documentation

| Document | Contents |
|---|---|
| [Project specification](docs/PROJECT_SPECIFICATION.md) | Requirements and UI direction |
| [System architecture](docs/SYSTEM_ARCHITECTURE.md) | Modules, execution engine, data ownership, folder layout |
| [Database design](docs/DATABASE_DESIGN.md) | SQLite and PostgreSQL schemas |
| [Security architecture](docs/SECURITY_ARCHITECTURE.md) | Electron, IPC, credentials, authentication |
| [Development roadmap](docs/DEVELOPMENT_ROADMAP.md) | Phases, testing, risks, decisions |
| [Feature matrix](docs/FEATURE_MATRIX.md) | Feature to phase mapping |

[CLAUDE.md](CLAUDE.md) holds the project instructions. Development is phase by phase.

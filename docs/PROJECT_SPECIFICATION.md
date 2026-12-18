# Flitzer — Project Specification

Status: the shell, interface, execution engine, request builder, response viewer, local persistence, collections, history, variables, scripting, assertions, collection runner, specification import and export, documentation, local mock servers and the GraphQL, WebSocket, Socket.IO, Server-Sent Events and gRPC clients are complete (the project owner's Phases 01–08), as is the cloud backend foundation in `flitzerAPI` (Phase 09: accounts, workspaces, invitations, roles), and team collaboration with cloud synchronization (Phase 10) cloud monitoring with scheduled runs (Phase 11), and developer productivity (Phase 12: collection versions, Git, the CLI, response comparison, debugging, export and optional AI assistance). See the roadmap for what remains.

Related: [Architecture](SYSTEM_ARCHITECTURE.md) · [Database](DATABASE_DESIGN.md) · [Security](SECURITY_ARCHITECTURE.md) · [Roadmap](DEVELOPMENT_ROADMAP.md) · [Feature matrix](FEATURE_MATRIX.md)

The master instructions (`CLAUDE.md`) win over this document if they disagree.

## 1. Product

Flitzer is a local-first desktop application for building, running, debugging, testing and documenting APIs, with optional cloud collaboration.

**Users:** backend and frontend developers, QA engineers, and small teams of up to 5.

**Principles**

1. The core client works offline and without an account.
2. Data is local unless the user opts in to cloud sync.
3. Secrets stay on the device by default.
4. Every feature is free. There are no tiers, subscriptions or feature quotas.
5. The only product limit is 5 members per workspace, owner included.
6. Windows ships first; nothing may block macOS or Linux.

Operational protections (rate limiting, maximum payload size, retention windows on the cloud service) are abuse and cost controls, not tiers. They apply equally to everyone and are listed as decision D-09 in the roadmap.

## 2. Current state of the repository

| Folder | Contents | Git |
|---|---|---|
| `flitzer/` | npm workspaces: hardened Electron shell (`apps/desktop`), IPC contracts (`packages/contracts`), tests and Windows packaging. Tailwind UI shell with Zustand state, and an HTTP engine (`packages/engine`) connected to a request builder and response viewer with Monaco. Local data in SQLite; optional team sync with `flitzerAPI`. Holds these documents in `docs/`. | `github.com/rishadislam1/flitzer` (public) |
| `flitzerAPI/` | ASP.NET Core `net10.0` cloud backend (`Flitzer.*` projects) on PostgreSQL: accounts, workspaces of at most 5, roles, synchronization of shared collections and environments with version history and change notifications, audit and rate limits. | `github.com/rishadislam1/flitzerAPI` (public) |

No `AGENTS.md` exists, although the master workflow refers to it.

## 3. Glossary

| Term | Meaning |
|---|---|
| Workspace | Container for collections and environments. Local by default; can be made a cloud (shared) workspace. |
| Collection | Ordered tree of folders and requests, with its own variables, auth and scripts. |
| Environment | Named set of variables selected at run time. |
| Initial value | Variable value that may be shared or synced. |
| Current value | Device-local override; never synced. |
| Run | One execution of a collection or folder by the runner. |
| Engine | The host-independent package that executes requests. |

## 4. Functional requirements

Each ID appears once in the feature matrix, which assigns it a roadmap phase.

### 4.1 Request building and execution
- **REQ-01** HTTP/HTTPS requests with GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS and custom methods.
- **REQ-02** Editable headers and query parameters, each row enable/disable; URL and parameter table stay in sync; path variables (`:id`).
- **REQ-03** Bodies: none, JSON, XML, raw text, `x-www-form-urlencoded`.
- **REQ-04** Multipart form-data, binary body and file uploads, streamed from disk.
- **REQ-05** Per-request settings: timeout, redirects, TLS verification, proxy, client certificate, HTTP version.
- **REQ-06** Cancel an in-flight request.
- **REQ-07** Response viewer: status, time, size, headers, cookies, pretty/raw/preview, JSON and XML highlighting, search, save to file. Large bodies are truncated in the view and remain saveable in full.
- **REQ-08** Cookie jar with view, edit, delete and per-request disable.
- **REQ-09** Request history with search, replay and clear.
- **REQ-10** Debugging console and timing breakdown (DNS, connect, TLS, first byte, download), redirect chain, sent headers.
- **REQ-11** Side-by-side comparison of two responses.

### 4.2 Organization and variables
- **ORG-01** Collections and nested folders: create, rename, move, duplicate, reorder, delete.
- **ORG-02** Local environments with a selector.
- **ORG-03** Global and collection variables with `{{name}}` substitution. Precedence, lowest to highest: global, collection, environment, data row, script-local.
- **ORG-04** Secret variables, masked in the UI and stored encrypted.

### 4.3 Authentication
- **AUTH-01** Bearer token, Basic Auth, API Key (header or query); inheritance from folder and collection.
- **AUTH-02** OAuth 2.0: authorization code with PKCE, client credentials, refresh. Password and implicit grants are legacy and excluded unless requested (D-10).
- **AUTH-03** JWT creation and signing (HS, RS, ES families) and decoding.

### 4.4 Automation and testing
- **TEST-01** Pre-request scripts in a sandbox.
- **TEST-02** Post-response scripts in the same sandbox.
- **TEST-03** Assertions on status, headers, timing, body and JSON schema.
- **TEST-04** Collection runner: order, iterations, delay, stop-on-failure.
- **TEST-05** Data-driven runs from CSV and JSON.
- **TEST-06** Run reports exported as HTML, JSON and JUnit XML.

### 4.5 Interchange and documentation
- **IO-01** OpenAPI 3.x and Swagger 2.0 import; OpenAPI 3.x export.
- **IO-02** Postman Collection v2.1 and environment import and export. Unsupported script APIs are reported per item, never dropped silently.
- **IO-03** API documentation generated from collections, exportable as HTML and Markdown.
- **IO-04** API versioning: snapshot a collection, list versions, diff, restore.
- **IO-05** Git integration: deterministic text export of a collection, commit, pull, diff. Secrets are never written.
- **IO-06** CI/CD: headless CLI that runs collections and sets exit codes.

### 4.6 Protocols and mocking
- **PROTO-01** GraphQL with schema introspection and variables.
- **PROTO-02** WebSocket.
- **PROTO-03** Server-Sent Events.
- **PROTO-04** Socket.IO.
- **PROTO-05** gRPC: unary and streaming, from `.proto` files or server reflection.
- **MOCK-01** Local mock server from saved examples, bound to loopback by default.
- **MOCK-02** Cloud-hosted mock server, opt-in.

### 4.7 Cloud and collaboration (all optional, account required)
- **CLD-01** Registration, sign-in, sign-out, password reset, session list and revocation.
- **CLD-02** Team workspaces with invitations and a hard limit of 5 members.
- **CLD-03** Roles and permissions: Owner, Editor, Viewer.
- **CLD-04** Cloud sync with offline queue and explicit conflict resolution.
- **CLD-05** Shared collections.
- **CLD-06** Shared environments (secret values excluded by default).
- **CLD-07** Real-time presence and live change propagation.
- **CLD-08** Scheduled tests executed in the cloud.
- **CLD-09** Cloud monitoring: results history, uptime, alerts.

### 4.8 AI assistance
- **AI-01** Generate a request from a natural-language description.
- **AI-02** Draft tests from a request and response. Output is always reviewed before saving; nothing is sent to a provider without consent.

### 4.9 Interface
- **UI-01** Dark and light themes, following the OS by default.
- **UI-02** Sidebar, collection explorer, tabbed workspace, resizable panels, environment selector.
- **UI-03** Request tabs: Params, Auth, Headers, Body, Scripts, Settings. Monaco for editors.
- **UI-04** Keyboard shortcuts and command palette.
- **UI-05** Designed empty, loading, success and error states.
- **UI-06** Motion system and pointer effects that reflect real state (for example, a send pulse along the URL bar).
- **UI-07** Three.js accent scenes on welcome and empty states only.

## 5. Non-functional requirements

Targets to verify on a mid-range Windows laptop; they are proposals until measured.

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Cold start to usable window | under 3 s |
| NFR-02 | Engine overhead per request | under 20 ms above network time |
| NFR-03 | Render a 5 MB JSON response | under 1.5 s, UI stays responsive |
| NFR-04 | Workspace with 5,000 requests | tree scroll and search stay smooth |
| NFR-05 | No data loss | committed edits survive a crash |
| NFR-06 | Accessibility | full keyboard use, WCAG 2.1 AA contrast, `prefers-reduced-motion` honored |
| NFR-07 | Offline | every non-cloud feature works, except those that inherently need the target network |
| NFR-08 | Telemetry | none unless the user opts in (D-11) |

## 6. UI direction

A dense, calm developer tool: near-black and paper-white themes, one electric accent, monospace for data, color reserved for method and status meaning (always paired with a text label). No dashboard cards, hero banners or decorative charts in working views.

Animation budget: transitions of 120–220 ms; nothing may delay input or a response. Three.js is loaded lazily, paused when hidden, and replaced by a still image under reduced motion or without WebGL.

## 7. Out of scope

Paid plans; web or mobile clients; on-premises backend distribution; load testing at scale; API gateway or proxy hosting.

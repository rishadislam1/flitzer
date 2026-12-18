# Flitzer — System Architecture

Decision numbers (D-xx) refer to the register in [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

## 1. Overview

```
┌──────────────────────── Desktop (Electron) ─────────────────────────┐
│ Renderer (sandboxed)          React · Zustand · Monaco        │
│        │ window.flitzer (typed, validated)                            │
│ Preload (contextBridge)                                             │
│        │ IPC                                                        │
│ Main: windows · IPC router · persistence · secrets · sync client    │
│        │ MessagePort                                                │
│ Engine host (utilityProcess): engine · script sandbox · runner ·    │
│                               mock server                           │
└──────────┬──────────────────────────────────────────┬───────────────┘
           │ user's requests, direct                  │ optional HTTPS / WSS
           ▼                                          ▼
      Target APIs                       ASP.NET Core API + SignalR
           ▲                                  │            │
           │                             PostgreSQL     Hangfire
           └──────────── Cloud runner (Node, same engine) ──┘   (apps/runner)
```

The user's interactive requests never pass through the Flitzer backend.

## 2. Responsibilities

| Component | Owns | Must not |
|---|---|---|
| Renderer | UI, view state, editor buffers | Use Node, open sockets, touch files or the database, hold cloud tokens |
| Preload | A fixed, typed list of functions | Expose `ipcRenderer` or generic channels |
| Main process | Window lifecycle, IPC validation, SQLite, secret storage, file dialogs, OAuth browser flow, Git, sync client, updates | Run user scripts; do long CPU work |
| Engine host | Variable resolution, auth signing, protocol transports, script sandbox, runner, mock server | Read the database or secret store directly; it receives a resolved execution plan |
| Persistence package | Schema, migrations, repositories | Know about IPC, React or the cloud |
| Backend | Accounts, workspaces, membership, sync, real-time, schedules, monitoring | Be required for local use; execute interactive requests |
| Cloud runner | Scheduled and monitor execution | Reach private networks; hold secrets the user did not opt to upload |

## 3. API execution engine

A plain TypeScript package with no Electron or React imports, so the desktop, CLI and cloud runner behave identically.

**Input:** an `ExecutionPlan` (request, resolved auth inheritance, variables with needed secrets, settings, cookie snapshot).
**Output:** a stream of events: `started`, `log`, `redirect`, `responseHeaders`, `bodyChunk`, `scriptResult`, `completed`, `failed`, `cancelled`.

Pipeline: load variables → pre-request script → substitute → apply auth → serialize body → send → collect response and timings → post-response script and assertions → emit result and state changes (variables, cookies). The main process persists those changes; the engine never writes.

- **Transport:** one adapter interface per protocol. HTTP uses Node `http`/`https` for control over raw headers, timings and TLS (D-05). HTTP/2 is not implemented yet.
- **Host:** the engine currently runs in the main process (all its work is asynchronous I/O). It moves to a utility process when user scripts arrive (D-20), without changing its interface.
- **Implemented today:** an `execute` call returns one result and reports advisory progress events; the response body is read back in slices. Variables are substituted in the renderer before the call. Scripts run through a separate IPC operation in a worker thread (`packages/sandbox`), and the renderer orchestrates the steps for single sends and collection runs.
- **Renderer flow:** a tab's draft becomes an `HttpRequest` in `features/request/buildRequest.ts`; `store/execution.ts` holds each tab's loading or finished state. Uploaded files are referenced by id and read by the engine when the request is sent.
- **Sandbox:** QuickJS compiled to WebAssembly, with CPU, memory and time limits and an explicit API (`flitzer.*`, plus a documented `pm.*` subset). Node's `vm` module is not a security boundary and is not used (D-03).
- **Large bodies:** streamed to temporary files; the renderer receives a bounded preview and pages the rest.

- **Converters and mocks:** `packages/interchange` turns other formats into a collection tree and back and builds the documentation; it has no Node or Electron access, so the renderer uses it for the documentation view. `packages/mock` is a small `node:http` server that the main process gives routes read from storage.

## 4. Persistence

SQLite through `node:sqlite` (`packages/storage`), plain SQL in repositories, numbered migrations tracked with `PRAGMA user_version` (D-04). WAL mode, foreign keys on. Large response bodies are files referenced from rows. Access runs in the main process; if profiling shows input lag, move the package to its own utility process (its interface stays the same). See [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

## 5. Backend

A modular monolith with one project per concern:

| Project | Contents |
|---|---|
| Api | Controllers, SignalR hubs, auth setup, middleware, OpenAPI |
| Application | Use cases, authorization policies, validation |
| Domain | Entities and rules, including the 5-seat rule |
| Infrastructure | EF Core, Identity stores, email, Hangfire |

Modules: Identity, Workspaces, Sync, Realtime, Monitoring, Mocks. REST is versioned under `/api/v1`, errors use RFC 9457 problem details, and TypeScript client types are generated from the OpenAPI document so both sides share one contract.

## 6. Data ownership

| Data | Local workspace | Cloud workspace | Never leaves the device |
|---|---|---|---|
| Collections, folders, requests | Device is authoritative | Server is authoritative; device holds a replica and pending changes | |
| Environment names, variable keys, initial values | Device | Server, replicated | |
| Current values, secret values | Device | Device | Yes (D-06) |
| Credentials, OAuth tokens, client certificates | Device | Device | Yes |
| Cookies, history, response bodies | Device | Device | Yes |
| UI preferences, open tabs, drafts | Device | Device | Yes |
| Accounts, membership, roles, invitations | — | Server | |
| Monitor definitions and results | — | Server; secrets only by explicit opt-in | |
| Git export files | User's repository | User's repository | Secrets excluded |

Leaving or being removed from a cloud workspace stops sync. The user is asked whether to delete the local replica; data already copied or exported cannot be recalled.

## 7. Sync model (built in the owner's Phase 10)

- The server keeps one change sequence per workspace and a table of shared items (collections, folders, requests, environments) with earlier versions.
- Each device keeps, for every shared item, the version and content it last agreed with the server. An offline change is found by comparing local data with that copy, so there is no outbox to lose and editing needs no account.
- Push sends a change with its base version. A stale base is reported as a conflict, never overwritten; sending the same change twice is harmless.
- Pull reads changes after the last sequence number the device has seen.
- Conflicts are put to the user: keep mine or use theirs.
- SignalR only says that something changed. A pull is the source of truth, and it also runs after local edits, every 20 seconds and on reconnection, so a missed message only delays.
- A removed member stops receiving changes; the copy on their computer stays as ordinary local data (there is no prompt to delete it).
- No presence, CRDT or keystroke-level co-editing (D-08).

## 8. Folder structure

Target layout. It keeps the two existing folders as two repositories. Created phase by phase: so far `apps/desktop` and the packages `contracts`, `engine`, `storage`, `sandbox`, `interchange`, `mock`, `protocols`, `runner`, `versioning` and `ai` exist, with `apps/runner` and `apps/cli`. The protocol clients are one package, `packages/protocols`, not folders of the engine; they run in the main process.

```
Flitzer (Postman)/
├── flitzer/                        # desktop repository (npm workspaces)
│   ├── CLAUDE.md
│   ├── docs/
│   ├── package.json
│   ├── apps/
│   │   ├── desktop/
│   │   │   ├── electron-builder.yml
│   │   │   └── src/
│   │   │       ├── main/           # windows/ ipc/ secrets/ oauth/ git/ sync/ updater/
│   │   │       ├── preload/
│   │   │       ├── engine-host/    # utilityProcess entry
│   │   │       └── renderer/       # app/ features/<feature>/ components/ui/ store/ styles/
│   │   ├── runner/                 # cloud worker (@flitzer/cloud-runner)
│   │   └── cli/                    # Phase 17
│   ├── packages/
│   │   ├── contracts/              # IPC schemas, domain types, generated API types
│   │   ├── engine/                 # core/ http/ graphql/ websocket/ sse/ socketio/ grpc/
│   │   ├── sandbox/
│   │   ├── runner/
│   │   ├── storage/                # migrations, repositories, import/export
│   │   ├── interchange/            # openapi/ postman/ docs/
│   │   └── mock-server/
│   └── tests/                      # integration/ e2e/ fixtures/test-server/
└── flitzerAPI/                     # backend repository
    ├── Flitzer.slnx
    ├── src/
    │   ├── Flitzer.Api/
    │   ├── Flitzer.Application/
    │   ├── Flitzer.Domain/
    │   └── Flitzer.Infrastructure/
    └── tests/
        ├── Flitzer.UnitTests/
        └── Flitzer.IntegrationTests/
```

Dependency rules: `contracts` depends on nothing; `engine` and `persistence` depend only on `contracts`; the renderer imports only `contracts`; nothing imports from `apps/`. These are enforced by lint rules from Phase 1.

## 9. Cross-platform

Use Electron and Node path APIs, `Ctrl`/`Cmd` abstraction in shortcuts, per-platform secret-storage checks, and no Windows-only native code. Build macOS and Linux packages on their own CI runners (Phase 26).

# Flitzer — Development Roadmap

Each phase starts only when the project owner asks for it. Listing a phase does not authorize it.

**Every phase ends with:** tests written and passing, type check, lint and build passing, documentation updated, commit and push to GitHub, a report, then stop.

## 1. Phases

| # | Phase | Depends on | Delivers | Exit check |
|---|---|---|---|---|
| 0 | Foundation documentation | — | These six documents | Cross-references consistent |
| 1 | Repository and secure desktop shell | 0; D-01, D-15 | npm workspaces, Electron around existing Vite app, hardening, typed IPC skeleton, Vitest, Playwright, CI | Window opens; security tests pass (**done**) |
| 2 | Design system and layout | 1 | Tailwind, shadcn/ui, Zustand, themes, panels, tabs, shortcuts, UI states | Layout works by keyboard in both themes (**done**) |
| 3 | Execution engine core | 1 | Engine package, typed IPC, HTTP and HTTPS, cancel, timeouts, redirects, proxy, cookie jar, timings, local test servers | Integration tests over HTTP and HTTPS (**done**) |
| 4 | Local persistence | 1 | SQLite, migrations, repositories, settings | Migration and CRUD tests (**done**) |
| 5 | Request builder and response viewer | 2, 3 | First usable client, Monaco, params, headers, text bodies | End-to-end: send and read a response (**done**, with form-data, file uploads and Bearer, Basic and API key auth) |
| 6 | Collections and history | 4, 5 | Tree, save, drafts, examples, history | Data survives restart (**done**, except drafts as a separate store and response examples) |
| 7 | Environments, variables, secrets | 6 | Scopes, substitution, `safeStorage` | No plaintext secret on disk (**done**, except current-versus-initial values and reveal) |
| 8 | Advanced HTTP and debugging | 7 | Client certificates, cookie and proxy settings UI, HTTP/2, console | Protocol test matrix |
| 9 | Request authentication | 7, 8 | OAuth 2.0 and JWT (Bearer, Basic and API key arrived in Phase 5) | Tests against a mock identity provider |
| 10 | Scripting and assertions | 7 | QuickJS sandbox, script editors, `flitzer.*` and `pm.*` | Escape and limit tests (**done**, except `sendRequest`) |
| 11 | Runner, data-driven, reports, comparison | 6, 10 | Runner, CSV/JSON data, reports, response diff | Deterministic run results (**done**, except response comparison) |
| 12 | Import and export | 9, 10 | OpenAPI, Swagger, Postman v2.1 | Round-trip fixtures |
| 13 | Documentation and versioning | 6, 12 | Generated docs, snapshots, diffs | Restore test |
| 14 | Local mock servers | 6 | Loopback mocks from examples | Integration tests |
| 15 | GraphQL, WebSocket, SSE, Socket.IO | 9 | Four protocol adapters and views | Per-protocol test servers |
| 16 | gRPC | 9 | Unary and streaming, proto and reflection | gRPC test server |
| 17 | Git integration and CLI | 11 | Text format, Git actions, headless runner | CI run returns correct exit codes |
| 18 | Packaging and first release | 5–17 as chosen; D-14 | Electron Builder installers, signing, updates, crash-safe upgrades | Clean-machine install test |
| 19 | Backend foundation and accounts | 1, 7; D-16 | Solution restructure, PostgreSQL, EF Core, Identity, JWT; remove template sample | xUnit and integration tests |
| 20 | Workspaces, invitations, roles | 19 | Seats, permissions, invitation email | Concurrent sixth-member test fails correctly |
| 21 | Cloud sync and sharing | 7, 20 | Outbox, pull/push, conflicts, shared collections and environments | Two-client offline and conflict tests |
| 22 | Real-time collaboration | 21 | SignalR presence and change notices | Reconnect and revocation tests |
| 23 | Scheduled tests, monitoring, cloud mocks | 11, 14, 21; D-12 | Hangfire, cloud runner, alerts, cloud mocks | SSRF test suite |
| 24 | AI assistance | 9, 10; D-07 | Provider interface, request and test drafting | Redaction tests |
| 25 | Visual polish | 5; best after 18 | Motion, pointer effects, Three.js scenes | Performance and reduced-motion checks |
| 26 | macOS and Linux | 18 | Signed or packaged builds | Platform test pass |

Phase 18 can be pulled forward to release a smaller 1.0 once Phase 7 or later is complete. Phase 19 onwards only needs the desktop phases listed, so backend work can start earlier if wanted.

The project owner's Phase 07 delivered row 12, the documentation half of row 13 and row 14. Versioning (IO-04) and Postman environment files were not part of it.

The project owner's Phase 08 delivered rows 15 and 16. The clients live in one package, `packages/protocols`; GraphQL is a body type of the HTTP request. GraphQL subscriptions and schema browsing were not part of it.

The project owner's Phase 09 delivered rows 19 and 20 in `flitzerAPI`, without invitation email, password reset or two-factor sign-in, which wait on D-13 and D-16.

The project owner's Phase 10 delivered row 21 and the live change notifications of row 22, with the desktop sign-in and team screens. Presence was not part of it.

The project owner's Phase 11 delivered row 23 without cloud mocks: monitors, the worker (`apps/runner`), run history and email alerts, with desktop screens. The collection runner moved to `packages/runner`, shared by both.

## 2. Testing strategy

| Level | Tool | Covers |
|---|---|---|
| Unit (TS) | Vitest | Engine, variables, auth signing, parsers, stores, redaction |
| Component | React Testing Library | Editors, viewers, tree, keyboard behavior |
| Integration (desktop) | Vitest | Engine against a local HTTP/TLS/proxy test server; repositories and migrations on real SQLite; IPC handlers with invalid input |
| End-to-end | Playwright (Electron) | Send, save, restart, environments, runner, two-client sync |
| Unit (.NET) | xUnit | Domain rules, authorization policies |
| Integration (.NET) | xUnit + `WebApplicationFactory` + real PostgreSQL in a container | Auth flows, permissions, seats, sync, hubs |
| Contract | Generated OpenAPI types | Desktop and backend agree |
| Security | Automated | Electron flags and CSP, sandbox escapes, access-control matrix, SSRF |
| Accessibility and performance | axe, scripted benchmarks | NFR-01 to NFR-06 |

Rules: no tests depend on public internet services; every bug fix adds a test; target 80% line coverage for engine, sandbox and domain packages, with no coverage target for styling. Testing Library, containers and axe are dev dependencies added in the phase that first needs them.

## 3. Technical risks

| ID | Risk | Impact | Mitigation |
|---|---|---|---|
| R-01 | Scope is very large for the team | Never ships | Usable client at Phase 5; early release option |
| R-02 | Script sandbox escape | Code execution on user machine | QuickJS, minimal API, trust prompt, tests |
| R-03 | `node:sqlite` is still marked experimental in Node 24 | API changes on an Electron upgrade | All use is inside `packages/storage`, covered by tests |
| R-04 | Node cannot expose all timing or HTTP details | Weaker debugging | Confirmed in Phase 3 for HTTP/1.1; HTTP/2 to be checked in Phase 8 |
| R-05 | Postman script compatibility is open-ended | Imports behave differently | Publish supported subset; report unsupported calls |
| R-06 | Sync conflicts and data loss | Lost team work | Version checks, keep-both, soft delete, two-client tests |
| R-07 | Free cloud features have real running cost | Unsustainable service | Limits on abuse, retention, BYO-key AI; decide before Phase 23 |
| R-08 | Cloud runner used for attacks | Legal and security exposure | Egress filtering, rate limits, confirmed email |
| R-09 | Large responses freeze the UI | Poor experience | Streaming, bounded preview, virtualization |
| R-10 | Very new toolchain (React 19 compiler, Vite 8, TypeScript 6) with Electron and Monaco | Integration friction | Verify in Phase 1; pin versions |
| R-11 | Unsigned installers are blocked or warned | Users cannot install | Budget certificates before Phase 18 |
| R-12 | Product or code names resemble "Postman" | Trademark complaint | Settle D-01 before release |

## 4. Decision register

**Proposed** = used by these documents until you say otherwise. **Open** = needs your answer.

| ID | Decision | Status | Proposal | Needed by |
|---|---|---|---|---|
| D-01 | Product name and logo | Decided | "Flitzer", with the logo in `assets/` (`com.flitzer.desktop`, packages `@flitzer/*`); rename `PostManAPI` to `Flitzer.*` at Phase 19 | 19 |
| D-02 | Do pending invitations count toward 5? | Proposed | Yes | 20 |
| D-03 | Script sandbox | Decided | QuickJS WebAssembly, in a worker thread | 10 |
| D-04 | SQLite access | Decided | Node's built-in `node:sqlite` with plain SQL: no native module to rebuild | — |
| D-05 | HTTP transport | Decided | Node `http`/`https`, own CONNECT tunnel, `tough-cookie` for cookie rules; HTTP/1.1 only so far | — |
| D-06 | Sharing secret values with a team | Open | Do not sync; end-to-end encryption later if required | 21 |
| D-07 | Who pays for and hosts AI | Decided: the user's own Anthropic key; local models not included | | 24 |
| D-08 | Meaning of "real-time collaboration" | Proposed | Presence and live updates, not co-typing | 22 |
| D-09 | Cloud rate, size and retention limits | Open | Generous uniform limits; 90-day change history | 21 |
| D-10 | OAuth password and implicit grants | Proposed | Exclude | 9 |
| D-11 | Telemetry and crash reporting | Open | Opt-in only, or none | 18 |
| D-12 | Cloud execution runtime | Decided | Node worker reusing the engine, taking runs from a PostgreSQL queue filled by a .NET background service (no Hangfire) | 23 |
| D-13 | Two-factor authentication | Open | Add in Phase 19 | 19 |
| D-14 | Code-signing certificates and update hosting | Open | GitHub Releases for updates; certificates purchased by owner | 18 |
| D-15 | Git layout | Decided | Two repositories (`flitzer`, `flitzerAPI`); `docs/` lives in `flitzer` | — |
| D-16 | Backend hosting, database hosting, email provider | Open | Decide at Phase 19 | 19 |
| D-17 | Product licence (open or closed source) | Open | Owner's choice | 18 |
| D-18 | Repository visibility: both are currently public | Open | Confirm this is intended | Now |
| D-19 | UI state library | Decided | Zustand (owner, Phase 2); replaces Redux named in the original requirements | — |
| D-20 | Where the engine runs | Decided | The engine stays in the main process; each script runs in its own worker thread | — |

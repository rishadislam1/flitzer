# Flitzer — Security Architecture

## 1. Threat model

| Untrusted input | Main threat |
|---|---|
| API responses | Script injection into the UI, then abuse of IPC |
| Imported collections, Git pulls, shared workspaces | Malicious scripts, secret exfiltration through variables |
| User scripts | Sandbox escape, resource exhaustion |
| Network | Interception of cloud traffic or OAuth codes |
| Cloud clients | Broken access control, exceeding the seat limit, abuse |
| Stolen device or copied database | Credential disclosure |

Flitzer is allowed to call localhost and private addresses from the desktop: that is its job. The same freedom is forbidden in the cloud runner.

**Not protected against:** malware already running as the same OS user.

## 2. Security boundaries

1. Renderer ↔ main: validated IPC.
2. Main ↔ engine host: typed messages; engine host gets only the data for one execution.
3. Engine host ↔ script sandbox: QuickJS with no host objects beyond the defined API.
4. Desktop ↔ cloud: TLS, JWT, server-side authorization.
5. Cloud runner ↔ internet: egress filtering.

## 3. Electron hardening (Phase 1, tested from then on)

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` (also in workers and subframes), `webSecurity: true`, no `remote` module.
- Renderer loaded from a custom `app://` protocol, not `file://`.
- Strict CSP in packaged builds: `default-src 'none'`, `'self'` for scripts and connections, and no `unsafe-eval`. Styles also allow `'unsafe-inline'`, because Monaco creates them at runtime; this weakens protection against injected CSS, not injected script. No remote scripts. The development server gets a looser policy for hot reload. Monaco is bundled locally.
- Block navigation and new windows; open external links in the system browser after allowing only `https`/`http`.
- Deny all permission requests (camera, geolocation and so on).
- Electron fuses: disable `RunAsNode`, Node CLI inspect arguments; enable ASAR integrity.
- DevTools disabled in production builds. Keep Electron on a supported release.
- HTML response preview renders in a sandboxed iframe with no scripts and no remote loads.

## 4. IPC rules

1. One named channel per operation (`request:execute`, `collection:create`). No pass-through channels.
2. Schemas live in `packages/contracts`; main validates every payload and rejects unknown fields.
3. Main checks that the sender is the app's own top frame and origin.
4. Renderer never passes raw file paths to read or write. It asks main to open a dialog and receives an opaque handle.
5. Secret values are write-only from the renderer, except an explicit user "reveal" of a single value.
6. Cloud tokens are never sent to the renderer.
7. Errors returned to the renderer contain no stack traces or secrets.

### Request execution (implemented in Phase 3)

- The page may ask the main process to call any HTTP or HTTPS address, including local ones. That is the product; it also means a compromised renderer could too, which is why the renderer controls in §3 matter.
- Certificates are checked against Node's root list plus the operating system's store. Verification can be turned off per request, and the response then says the certificate is not trusted.
- On a redirect to another origin, `Authorization`, `Cookie`, `Proxy-Authorization` and `Host` set by the user are dropped. Other custom headers, which may hold API keys, are still sent.
- File uploads go through the system file dialog. The page receives an id and the file name, never a path, and cannot ask the engine to read a file the user did not choose.
- HTML responses are previewed in an `iframe` with an empty `sandbox`, under the same CSP: no scripts, forms or remote resources.
- Authorization values typed in a tab stay in memory and are not saved.
- Cookies live in memory only. Large response bodies are written unencrypted to a temporary folder in the app's data directory and deleted on exit and at startup.
- Only the request id and outcome are logged, never URLs, headers or bodies.

### Protocol connections (implemented in Phase 8)

- Sockets are opened by the main process (`packages/protocols`). The page only names a connection id; every payload is validated, and at most 20 connections are open.
- TLS certificates are verified unless the tab turns it off. A bare gRPC address uses TLS unless it is this computer. WebSocket redirects are not followed, so credentials are not handed to another host.
- A server cannot exhaust the app: messages are limited to 16 MB, shown up to 256 KB, delivered in batches that drop the excess of a flood, and the log keeps 1,000 events. Server text is rendered as text, never as HTML.
- A `.proto` file is chosen through the system dialog and referred to by id. Its imports are resolved from its own folder.
- Connection history is encrypted and holds what was typed (variables unresolved), never messages.
- Connections close when their tab, the window or the app closes.

## 5. Credential storage

**Implemented (Phase 05):** all user content in the database is encrypted with `safeStorage`, not only fields marked secret; the app refuses to start without a real key store. Two points differ from the design below, until a later phase: the renderer receives secret values (it substitutes variables and edits them in masked fields), and history stores requests as typed rather than redacted, encrypted like everything else. Exports remove secret variables and values under credential-like names.

- Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret/KWallet on Linux) encrypts each secret before it is stored in SQLite.
- On Linux, if the backend is `basic_text`, Flitzer warns and keeps secrets in memory only until the user accepts the risk.
- DPAPI protects against other users and offline copies, not other programs run by the same user. State this in user documentation.
- A copied database cannot be decrypted on another machine; export of secrets, if ever offered, needs a passphrase.
- Secrets are redacted from history, logs, console, reports, crash data, Git export and sync payloads. Redaction is best-effort for values a script or server transforms or echoes; reports warn before export.

## 6. Scripts and imports

**Implemented (Phase 06):** each script runs in QuickJS (WebAssembly) in its own worker thread, given only JSON data; the host adds no functions to the interpreter, and the result is validated before use. Limits: 5 s, 64 MB, 512 KB stack, 200 log lines, 500 tests; the thread is terminated on cancel or after 12 s. Imported collections containing scripts need consent before they run. Not yet implemented: network requests from scripts, and asking again when a shared source changes a script (there is no shared source yet). Secret values are readable by scripts, and are masked in runner results and reports, not in the script log of a single send.

- Sandbox limits: execution time, memory, output size. No file system, process or module access. Outbound requests from scripts go through the engine, are logged, and follow the same settings.
- Scripts from imported or shared sources do not run until the user trusts that collection; a later remote change to a script asks again.
- Parsers for OpenAPI, Postman, XML and CSV have size and depth limits; XML external entities are disabled; remote `$ref` fetching asks first.

### Specifications and mock servers (implemented in Phase 7)

- Imported files are data: size (20 MB), depth, operation count and YAML alias expansion are bounded, the result is validated against the same schema as stored collections, and external `$ref`s are never fetched.
- Scripts that arrive in a Postman file are held until the user trusts the collection.
- Exports remove credentials from auth, sensitive headers, query values, variables, imported authorization settings, and sensitive keys of JSON example bodies. A request body typed as text is exported as written.
- Generated HTML escapes all content and carries a `default-src 'none'` policy.
- The mock server runs in the main process, listens on `127.0.0.1` only, refuses other `Host` names (DNS rebinding), sends no CORS headers unless enabled, can require an access key compared in constant time, reads no request body and logs only method, path and status. Secret variables are never filled into answers.

## 7. OAuth 2.0 (user's APIs)

Authorization code with PKCE in the **system browser**, redirect to a random loopback port, `state` verified, listener closed after one callback (RFC 8252). No embedded webview login.

## 8. Cloud authentication and authorization

- ASP.NET Core Identity for users and password hashing; email confirmation; lockout; generic responses that do not reveal whether an account exists.
- JWT access tokens (about 15 minutes, asymmetric signing, issuer and audience validated).
- Opaque refresh tokens: stored hashed on the server, rotated on every use; reuse revokes the whole family.
- Desktop keeps the refresh token encrypted with `safeStorage`, access token in main-process memory only.
- Every workspace endpoint and hub method checks membership and role on the server. The role in a token is never trusted for this.
- SignalR uses the same JWT; removed members are disconnected from workspace groups immediately.
- Rate limiting on sign-in, invitation and sync; request size limits; HTTPS only; no permissive CORS.
- Server secrets come from environment or a secret manager, never from committed `appsettings` files.
- Two-factor authentication: Identity supports TOTP; scheduling is D-13.

Phase 10, desktop side: the server address must be `https` unless it is this computer; redirects are refused; the refresh token is stored encrypted and the renderer cannot read it; the password is not stored. Before upload, passwords, tokens, API keys, sensitive header and parameter values and secret variable values are blanked (values written as `{{variable}}` are kept), and each device keeps its own. This is best effort: a secret typed into a body, script, URL path or description is uploaded as written. Scripts that arrive from a teammate do not run until the user trusts the collection. TLS verification cannot be switched off for a teammate by a shared request.

Implemented in Phase 9: ES256 access tokens checked against the session on every request, single-use refresh tokens, lockout after 5 failures, rate limits, 1 MB request limit. Not yet: email verification, password reset, two-factor sign-in (D-13), and forwarded-header setup for a proxy.

## 9. Team collaboration model

Maximum **5 members per workspace including the owner**. Enforced by the database (see [DATABASE_DESIGN.md](DATABASE_DESIGN.md) §4); the client only displays it.

| Action | Owner | Editor | Viewer |
|---|---|---|---|
| View and run shared requests | ✓ | ✓ | ✓ |
| Create, edit, delete collections and environments | ✓ | ✓ | |
| Manage monitors and cloud mocks | ✓ | ✓ | |
| Invite, remove, change roles | ✓ | | |
| Rename or delete workspace, transfer ownership | ✓ | | |
| Leave workspace | after transfer | ✓ | ✓ |

Viewers may run requests with their own local values; they cannot push changes.

**Invitations:** email-bound, single-use, hashed token, expire after 7 days, revocable. A pending invitation reserves a seat; expired ones are released before a new seat is assigned. There is no limit on how many workspaces a user may own or join.

## 10. Cloud runner and mocks (Phase 23)

- Block loopback, private, link-local and metadata addresses, checking the resolved IP at connect time and on every redirect (SSRF and DNS rebinding).
- Isolate each run; enforce time, memory and response limits.
- Secrets reach the cloud only when the user opts in per monitor; encrypted at rest with versioned keys held outside the database.
- Cloud mocks use a separate domain from the API and require an access key unless made public deliberately.

Built in the owner's Phase 11 (mocks were not): the guard checks the URL and every resolved address, the socket connects to the checked answer (no rebinding), proxies are refused and TLS verification cannot be disabled. Each run has its own thread with a time and memory limit and no environment. The worker holds only the runner key: no database, no signing key, no secret key. Secrets are AES-256-GCM, bound to their monitor, write-only, and only sent to the monitor's listed hosts; changing those hosts requires entering them again. Reports redact secret values, but a script or server that transforms one can still reveal it to members who can read reports.

## 11. AI

Off by default. Before the first send, show the provider and exactly what will be sent. Strip secrets and auth headers. Treat model output as untrusted text: never auto-execute requests or scripts.

As built: the key is kept in encrypted settings and never returned to the page; a send needs the id of a preview, and one preview allows one send; the host is fixed to `api.anthropic.com`. Redaction is best-effort, so the preview is the control.

## Git

Git runs without a shell on a folder the user chose, adds only the collection file (written without credentials), and has hooks and the file-system monitor disabled. Other settings in that repository's configuration, such as filters or an SSH command, still apply, so only trusted repositories should be linked.

## 12. Supply chain and release

Lockfiles committed, `npm ci`, dependency and secret scanning in CI, signed installers and signed updates (certificate needed, D-14). `.env`, user-specific files and `.vs/` must not be committed.

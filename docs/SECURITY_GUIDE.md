# Security guide

The design is in [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md). This is what users and operators need, and the result of the pre-release review.

## For users

- **Read scripts before trusting an imported or shared collection.** A script runs in a sandbox with no files or network, but it can read your variables and change the request, including where it goes.
- Verify TLS stays on unless you are testing your own server.
- Credentials are removed from exports, Git files and uploads by name and shape. Check before sharing: a secret under an unusual name, or typed into a body, can remain.
- Your data is protected by your Windows account, not against software already running as you.
- A proxy sees the address of everything sent through it, and the content of plain HTTP.

## For server operators

- Serve only over HTTPS. Behind a reverse proxy, list it in `ReverseProxy:KnownProxies`, or rate limits treat everyone as one caller.
- Keep `Jwt:PrivateKeyPem`, monitor secret keys, the Google client secret and database passwords out of the repository.
- Set `AllowedHosts` to your host name (the default accepts any).
- Keep PostgreSQL backups, and run monitor workers where they cannot reach your internal network.
- Email addresses are not verified for password accounts, and registration reveals whether an address is taken (rate limited). For a public server, add verification first.

## Pre-release review

| Area | Result |
|---|---|
| Electron | Context isolation, renderer sandbox, no Node integration, strict CSP, navigation, windows and permissions blocked, hardened fuses. No change needed |
| IPC | Only the app's own top frame; every payload validated; secrets are write-only. New proxy and notification operations follow this |
| Script sandbox | QuickJS in a worker with an empty environment; time, memory and size limits. No change needed |
| Credentials | Encrypted with the OS key store; refuses to run without it. Proxy password added to the encrypted settings |
| Server authentication and authorization | Every endpoint requires a session unless marked anonymous; role checks in the services; refresh-token reuse revokes the session |
| Team limit and sync | 5-seat limit enforced under a lock; conflicts are detected by revision. Covered by tests |
| Cloud execution | Public addresses only, checked at connect time; metadata and private ranges refused |
| Fixed | Rate limiting behind a reverse proxy; app proxy support for requests and live connections; updated a vulnerable build tool (`tar`) |
| Open | Dependency advisories below |

### Open dependency advisories

- **DOMPurify inside Monaco (high).** Monaco 0.58, the latest, ships its own copy (3.4.17). The reported bypasses need the `SAFE_FOR_TEMPLATES` option, which Monaco's sanitizer does not use, and the CSP blocks injected scripts. Update Monaco when it ships a fixed copy.
- **electron-builder's dependencies (moderate).** Build time only. The suggested fix downgrades electron-builder.

This was an internal review, not an independent penetration test.

# Release checklist

Nothing is published or distributed without the owner's approval.

## Before building
- [ ] Version set in `apps/desktop/package.json`
- [ ] `npm ci`, `format:check`, `lint`, `typecheck`, `test`, `build`, `test:e2e` (with a server)
- [ ] `dotnet test` in flitzerAPI
- [ ] `npm audit` and `dotnet list package --vulnerable --include-transitive` reviewed
- [ ] CI green on `main` in both repositories

## Build and verify
- [ ] `npm run package:win`
- [ ] Install on a clean Windows machine
- [ ] Upgrade over the previous version; data is still there
- [ ] Uninstall
- [ ] Send a request offline to a local server; check a proxy
- [ ] Sign in with a real Google OAuth client

## Before distributing
- [ ] Code-signing certificate configured and the installer signed
- [ ] License and third-party notices decided
- [ ] Known limitations updated
- [ ] SHA-256 of the installer recorded
- [ ] Server: HTTPS, secrets, known proxies, allowed hosts, backups
- [ ] Owner approval

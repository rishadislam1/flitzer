# Development guide

## Set up

Node.js 22.12 or newer. For the server: .NET 10 SDK and PostgreSQL.

```bash
npm install
npm run dev          # the app with hot reload
```

Server, in the `flitzerAPI` repository:

```bash
dotnet user-secrets set "ConnectionStrings:Flitzer" "Host=localhost;Database=flitzer;Username=flitzer;Password=..." --project src/Flitzer.Api
dotnet ef database update --project src/Flitzer.Infrastructure --startup-project src/Flitzer.Api
dotnet run --project src/Flitzer.Api
```

## Test

```bash
npm run format:check && npm run lint && npm run typecheck && npm test
npm run build && npm run test:e2e
```

The team and monitoring end-to-end tests are skipped unless `FLITZER_CLOUD_URL` (and `FLITZER_RUNNER_KEY`) point at a running server. Raise its rate limits for tests (`RateLimits__AuthPerMinute`, `RateLimits__RequestsPerMinute`). They rewrite screenshots of earlier phases; `git checkout -- screenshot` restores them.

Server tests need `FLITZER_TEST_DB`, a PostgreSQL connection string without a database name for a user that may create databases: `dotnet test`. After a deliberate API change, run with `UPDATE_OPENAPI=1` and commit `docs/openapi.v1.json`.

## Layout and conventions

See the [README](../README.md#layout). To add an IPC operation, add it to `packages/contracts`, handle it in the main process; the preload builds the bridge from the operation lists. The end-to-end test that lists the bridge must be updated.

All npm dependencies are development dependencies because everything is bundled into the build. `npm audit --omit=dev` therefore reports nothing; use `npm audit`.

## Release build

```bash
npm ci
npm run build
npm run package:win   # apps/desktop/release
```

`apps/desktop/electron-builder.yml` hardens the executable with Electron fuses and has `publish: null`, so building never uploads anything. Set the version in `apps/desktop/package.json`. Follow the [release checklist](RELEASE_CHECKLIST.md).

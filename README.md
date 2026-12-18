# APIForge Desktop (`flitzer`)

A local-first desktop app for building, testing, debugging and documenting APIs, with optional collaboration for teams of up to 5. All features are free.

> **Status: Phase 0 (documentation) is complete. No product features exist yet.** The code is the unmodified Vite + React + TypeScript starter.

Backend: [flitzerAPI](https://github.com/rishadislam1/flitzerAPI)

## Planned stack

Electron, React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Redux, Monaco Editor, SQLite, Electron Builder. Today only React 19, TypeScript and Vite (with the React Compiler) are installed.

## Getting started

Requires Node.js 22.12 or newer.

```bash
npm install
npm run dev       # development server
npm run build     # type check and production build
npm run lint
npm run preview   # serve the production build
```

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

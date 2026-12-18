Most importantly every project both backend and frontend have git setup. So in every step you need to push on github. 
1. git add .
2. git commit -m"relavent commit"
3. git push. 
you can create multiple branches.

Product requirements
# APIForge — Master Project Instructions

## Project Overview

Build a professional, modern desktop API development and testing platform inspired by Postman, Insomnia, and Bruno.

The product should support API development, request execution, debugging, automated testing, API documentation, mock servers, collaboration, and advanced developer workflows.

All product features are FREE during the initial product lifecycle.

Team collaboration is limited to a maximum of 5 members per workspace, including the workspace owner. Do not implement paid tiers, subscription restrictions, or artificial feature limitations.

## Technology Stack

### Desktop
- Electron
- React
- TypeScript
- Vite
- Tailwind CSS
- shadcn/ui
- Redux
- Monaco Editor
- Electron Builder

### Local Data
- SQLite
- Secure credential storage
- Local-first architecture

### Backend
- ASP.NET Core Web API
- PostgreSQL
- Entity Framework Core
- ASP.NET Core Identity
- JWT authentication
- SignalR for real-time collaboration
- Hangfire for scheduled background jobs when required

### Testing
- Vitest
- React Testing Library
- Playwright
- xUnit
- Integration testing

## Architecture Requirements

1. Keep frontend, desktop runtime, API execution engine, local persistence, and backend modules clearly separated.
2. Use Electron main process for privileged operations and networking that requires desktop capabilities.
3. Use secure IPC between Electron main and renderer processes.
4. Never expose unrestricted Node.js access to the renderer.
5. Use context isolation and disable renderer Node integration.
6. Store API requests and collections locally by default.
7. Users must be able to use the core API client without creating an account.
8. Cloud synchronization and collaboration must be optional.
9. Cloud services must never be required for basic request execution.
10. Keep API execution separate from the collaboration backend.
11. Design for future Windows, macOS, and Linux support.
12. Build modular, testable, maintainable software.

## Product Features

Eventually implement:

- HTTP/HTTPS request builder
- All major HTTP methods
- Headers, query parameters, body editors
- JSON, XML, raw, form-data, URL-encoded, binary body
- File uploads
- Authentication management
- Bearer token, Basic Auth, API Key, OAuth 2.0, JWT
- Cookies
- Request history
- Collections and folders
- Local and shared environments
- Global and collection variables
- Pre-request scripts
- Post-response scripts
- Automated assertions
- Collection runner
- Data-driven testing
- OpenAPI/Swagger import and export
- Postman collection compatibility
- API documentation
- Mock servers
- WebSocket
- GraphQL
- gRPC
- Socket.IO
- Server-Sent Events
- Request debugging
- Response comparison
- API versioning
- Git integration
- CI/CD integration
- Cloud monitoring
- Scheduled tests
- Team workspaces
- Shared collections
- Shared environments
- Real-time collaboration
- Permissions and invitations
- Cloud sync
- Maximum 5 team members per workspace
- AI-assisted request generation and test writing
- Secure credential storage
- Professional reporting

## UI Requirements

Build a premium developer-focused desktop interface.

Use:
- Dark and light themes
- Sidebar navigation
- Tabbed request workspace
- Collection explorer
- Environment selector
- Request method selector
- URL input
- Headers, Params, Auth, Body, Scripts, and Settings tabs
- Response viewer
- JSON syntax highlighting
- Status code, response time, and size indicators
- Monaco Editor
- Resizable panels
- Keyboard shortcuts
- Responsive desktop layouts
- Professional empty states
- Loading, success, and error states
- Some threejs things
- Greate Animations
- Modern eye catche theme
- Pointer make modern api like things

Avoid generic admin dashboard designs. The application should look and feel like a serious developer tool.

## Development Rules

IMPORTANT: The AI coding agent must operate under strict manual phase control.

1. Never implement multiple roadmap phases in one execution.
2. Never decide the next phase autonomously.
3. Never automatically continue to the next development step.
4. Never implement future features just because they appear in the roadmap.
5. Never skip the requested phase.
6. Never rewrite the entire project unless explicitly instructed.
7. Inspect the existing codebase before making changes.
8. Preserve completed features and existing architecture.
9. Reuse existing components and services whenever appropriate.
10. Do not introduce unnecessary dependencies.
11. Do not create placeholder implementations for features that are supposed to work.
13. If the current phase depends on missing prerequisites, explain the blocker and stop.
14. Ask for clarification if a critical architectural decision is missing.
15. Do not automatically install, migrate, deploy, publish, or release without explicit permission.

## Required Workflow For Every Phase

When I provide a phase prompt:

1. Read AGENTS.md and the project specification.
2. Inspect the existing project and completed phases.
3. Identify the exact scope of the requested phase.
4. Create a short implementation plan for that phase only.
5. Implement only the requested phase.
6. Write or update relevant tests.
7. Run applicable tests, type checks, and builds.
8. Fix errors caused by the implementation.
9. Update relevant documentation.
10. Report completed features, changed files, tests, and any remaining limitations.

Do not begin another phase after reporting completion.

## Definition of Done

A phase is complete only when:
- Its requested functionality is implemented.
- Code is organized and maintainable.
- Relevant tests are written and pass.
- The project builds successfully when applicable.
- No known regressions are introduced.
- Documentation is updated.
- Any incomplete requirements are explicitly reported.

After completion, STOP and WAIT for my next prompt. And tell me which step you just finish.

I am the project owner and will manually authorize each development phase.

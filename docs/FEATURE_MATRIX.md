# Flitzer — Feature Matrix

Requirement text is in [PROJECT_SPECIFICATION.md](PROJECT_SPECIFICATION.md); phases are defined in [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

- **Where:** D = desktop only, C = needs the cloud backend, D+C = both.
- **Account:** whether sign-in is required.
- **Status:** Done, Engine (works through the engine and IPC, no interface yet), Partial, Shell (interface exists, feature not functional) or Planned.

| ID | Feature | Module | Where | Account | Phase | Status |
|---|---|---|---|---|---|---|
| REQ-01 | HTTP/HTTPS, all methods | engine | D | No | 3 | Done |
| REQ-02 | Headers, query and path params | engine, renderer | D | No | 5 | Partial |
| REQ-03 | JSON, XML, raw, URL-encoded bodies | engine, renderer | D | No | 5 | Done |
| REQ-04 | Form-data, binary, file uploads | engine | D | No | 8 | Done |
| REQ-05 | Timeout, redirect, TLS, proxy, certificates | engine | D | No | 8 | Partial |
| REQ-06 | Cancel request | engine | D | No | 3 | Done |
| REQ-07 | Response viewer, status/time/size | renderer | D | No | 5 | Done |
| REQ-08 | Cookies | engine, persistence | D | No | 8 | Partial |
| REQ-09 | Request history | persistence | D | No | 6 | Done |
| REQ-10 | Request debugging and timings | engine, renderer | D | No | 8 | Partial |
| REQ-11 | Response comparison | renderer | D | No | 11 | Planned |
| ORG-01 | Collections and folders | persistence, renderer | D | No | 6 | Done |
| ORG-02 | Local environments | persistence, renderer | D | No | 7 | Done |
| ORG-03 | Global and collection variables | engine | D | No | 7 | Done |
| ORG-04 | Secure credential and secret storage | secrets | D | No | 7 | Partial |
| AUTH-01 | Bearer, Basic, API Key | engine | D | No | 9 | Done |
| AUTH-02 | OAuth 2.0 | engine, main | D | No | 9 | Planned |
| AUTH-03 | JWT | engine | D | No | 9 | Planned |
| TEST-01 | Pre-request scripts | sandbox | D | No | 10 | Done |
| TEST-02 | Post-response scripts | sandbox | D | No | 10 | Done |
| TEST-03 | Automated assertions | sandbox | D | No | 10 | Partial |
| TEST-04 | Collection runner | runner | D | No | 11 | Done |
| TEST-05 | Data-driven testing | runner | D | No | 11 | Done |
| TEST-06 | Professional reporting | runner | D | No | 11 | Done |
| IO-01 | OpenAPI/Swagger import and export | interchange | D | No | 12 | Done |
| IO-02 | Postman compatibility | interchange | D | No | 12 | Partial |
| IO-03 | API documentation | interchange | D | No | 13 | Done |
| IO-04 | API versioning | persistence | D | No | 13 | Planned |
| IO-05 | Git integration | main, interchange | D | No | 17 | Planned |
| IO-06 | CI/CD CLI | cli | D | No | 17 | Planned |
| MOCK-01 | Local mock server | mock | D | No | 14 | Done |
| PROTO-01 | GraphQL | engine | D | No | 15 | Done |
| PROTO-02 | WebSocket | engine | D | No | 15 | Done |
| PROTO-03 | Server-Sent Events | engine | D | No | 15 | Done |
| PROTO-04 | Socket.IO | engine | D | No | 15 | Done |
| PROTO-05 | gRPC | engine | D | No | 16 | Done |
| CLD-01 | Accounts and sessions | backend Identity | D+C | Yes | 19 | Done, except password reset |
| CLD-02 | Team workspaces, invitations, max 5 | backend Workspaces | D+C | Yes | 20 | Done; invitation codes are passed on by hand (no email) |
| CLD-03 | Roles and permissions | backend Workspaces | D+C | Yes | 20 | Done |
| CLD-04 | Cloud sync | sync, backend Sync | D+C | Yes | 21 | Done; secrets and uploaded files stay local |
| CLD-05 | Shared collections | backend Sync | D+C | Yes | 21 | Done |
| CLD-06 | Shared environments | backend Sync | D+C | Yes | 21 | Done; secret values are not shared |
| CLD-07 | Real-time collaboration | SignalR | D+C | Yes | 22 | Live changes done; no presence |
| CLD-08 | Scheduled tests | backend queue, cloud runner | C | Yes | 23 | Done |
| CLD-09 | Cloud monitoring and alerts | backend Monitoring | C | Yes | 23 | Done; email alerts only |
| MOCK-02 | Cloud mock server | backend Mocks | C | Yes | 23 | Planned |
| AI-01 | AI request generation | ai | D | No* | 24 | Planned |
| AI-02 | AI test writing | ai | D | No* | 24 | Planned |
| UI-01 | Dark and light themes | renderer | D | No | 2 | Done |
| UI-02 | Layout: sidebar, tabs, panels | renderer | D | No | 2 | Done |
| UI-03 | Request editor tabs, Monaco | renderer | D | No | 5 | Done |
| UI-04 | Keyboard shortcuts, command palette | renderer | D | No | 2 | Done |
| UI-05 | Empty, loading, success, error states | renderer | D | No | 2 | Done |
| UI-06 | Motion and pointer effects | renderer | D | No | 25 | Planned |
| UI-07 | Three.js accent scenes | renderer | D | No | 25 | Planned |

\* Assumes bring-your-own-key or a local model (D-07).

**Cross-cutting:** UI-05 and NFR-06 apply to every phase that adds a screen. macOS and Linux delivery is Phase 26.

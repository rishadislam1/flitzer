# Known limitations (0.1.0)

## Distribution
- Windows x64 only. macOS and Linux are not built or tested.
- The installer is not code-signed; SmartScreen warns.
- No automatic updates and no update check.

## Requests
- No HTTP/2, client certificates or SOCKS proxies.
- gRPC and Git do not use the app's proxy settings; gRPC reads the `https_proxy` variable.
- A proxy that needs a password works for requests and live connections. Cloud sync and AI calls through such a proxy are not supported.
- Response bodies are kept up to 512 MB; the view shows the first 1 MB.
- Live connections cannot be saved in collections; no GraphQL subscriptions or binary sending.
- Scripts have no `pm.sendRequest`, `require`, timers or cookies.

## Accounts and teams
- Google sign-in needs the server operator to create a Google OAuth client. It has been tested against a stand-in, not against Google.
- Notifications are built from workspace activity on the desktop, so they arrive only while the app is open.
- No email verification, password reset or account deletion.
- Invitations are codes you pass on yourself.

## Server
- Not load tested. Run one instance: real-time notices are not shared between instances.

## Testing gaps
- Automatic proxy configuration (PAC) and authenticated proxies were not tested against real corporate proxies.
- Installation and upgrade were tested on the development computer, not on a clean machine.

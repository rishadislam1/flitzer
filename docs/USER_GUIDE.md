# Flitzer user guide

No account is needed to send requests. Every feature is free.

## Send a request

1. `Ctrl+T` opens a tab. Choose a method and type the address.
2. Add query parameters, authorization, headers and a body in the tabs below.
3. `Ctrl+Enter` sends. The response shows status, time, size, body, headers and cookies.

`Ctrl+K` opens the command palette, which lists every action.

## Keep your work

- `Ctrl+S` saves a request into a collection.
- Write `{{name}}` anywhere to use a variable from the environment, collection or globals.
- **History** keeps your last 1,000 sends.
- **Import** reads Flitzer, Postman v2.0/v2.1, OpenAPI 3 and Swagger 2.0 files. **Export** is in a collection's menu.

## Test and automate

Write checks in a request's **Scripts** tab, run a whole collection from its menu, and export the report. The same collection runs in CI with the command line tool (see the [README](../README.md#command-line-and-ci)).

## Settings

The gear in the header, or `Ctrl+,`.

| Tab | What it holds |
|---|---|
| General | Theme, response position, and the timeout, redirect and TLS settings new requests start with |
| Proxy | This computer's proxy (default), a proxy of your choice, or none |
| Account | Sign in with Google, connect Google to your account, sign out |
| Notifications | Team notifications, in the app and on the desktop |
| AI | Optional assistance with your own Anthropic API key |
| Shortcuts | Keyboard shortcuts |
| About | Version |

### Proxy

By default Flitzer uses the proxy configured in Windows, including automatic configuration scripts. To use another, choose **Use the proxy below**, enter `host:port`, and optionally addresses to bypass and a user name and password. **Check route** shows how an address will be reached. A proxy set on a single request wins. Addresses on your own computer are never proxied.

## Work as a team

Open **Team** in the sidebar, keep the hosted server address or enter your own, and sign in, create an account, or **Sign in with Google**.

- Create a workspace. **Invite** in the header creates an invitation. If the server has email set up, the code is emailed to your teammate; otherwise send it yourself. They create an account with the invited address and choose **Join**. A workspace has at most 5 members, the owner included.
- Share collections and environments from their menus. Passwords, tokens and secret values are not uploaded.
- The bell in the header lists what teammates changed. It is checked while Flitzer is open.
- If two people changed the same item, **Review changes** lets you choose.

On Windows, notifications are shown under the name Flitzer with its logo.

## Your data

Everything is in `%APPDATA%\Flitzer`, encrypted with your Windows account. To move to another computer, export your collections: a copied database cannot be opened elsewhere.

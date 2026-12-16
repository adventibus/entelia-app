# The MVP: one system, installed locally and deployed on a server

**Status:** the maintainer's goal of 2026-12-17: finish the MVP of the Entelia system, with the full
SEL features, and the app for local installation and server deployment. It brings the app forward:
the app is built beside the rest of Phase I of `production.md`, not after it. It changes no gate:
the Phase I qualification, the 72-hour run and a release still need their own evidence and approval.

## 1. Done means

| | Criterion | Shown by |
|---|---|---|
| M1 | Engine, SDK, SEL-03, SEL-04, packages and conformance work merged into `develop` of their repositories, their suites passing on the combined revision | the suites' results |
| M2 | **Local:** one Linux installer; on a machine (a clean container) without Python, Node.js or Docker and with no network during installation, it installs and starts; the person sets a model in the app and holds a conversation that uses tools | `tests/` on the built installer |
| M3 | **Server:** images, Compose and a Helm chart; sign-in through an external OIDC provider; two users who cannot see each other's data | Compose and `kind` runs |
| M4 | **The app, in both:** conversations (streamed, stopped, continued after a restart), questions and approvals, files, skills, agents' activity, settings | end-to-end tests in a browser and in Electron |
| M5 | A Worker, the Engine and the app killed during a task: the work resumes; an uncertain effect is shown as uncertain | end-to-end tests |
| M6 | Data kept across an upgrade; backup and restore written down and tried | the same |

Not in the MVP: signed macOS and Windows installers (certificates and machines are needed,
`production.md` §6), a package marketplace, a workflow builder, a bundled model.

## 2. How the parts meet

One origin serves the UI and the User API, in both deployments (`common/runtime`,
`entelia_runtime.web`). The UI holds no secret of the system and knows nothing of the deployment but
this:

| Path | Answer |
|---|---|
| `GET /config.json` | `{"auth": {"kind": "token"}}`, or `{"auth": {"kind": "oidc", "issuer", "client_id", "scope"}}`; `"settings": true` where the local settings API is served |
| `/v1/…` | the gateway's User API, unchanged (`entelia-sel` `docs/spec/user-api.md`) |
| `GET /v1/me` | `{principal, home}`: who the credential names, and their folder in the Workspace |
| `GET /v1/sessions` | `{sessions: [{session, ready, ended}]}`: the caller's own |
| `GET`, `PUT /local/settings` | local only: the model, MCP servers and Sandbox of this installation. A secret is written and never read back: `{"model": {"driver", "model", "endpoint", "has_key", "state"}, "mcp_servers": {name: {"command"\|"url", "env", "has_key", "state"}}, "sandbox", "sandboxes": {runtime: available}}`. `state` is what was last found: a model's `{"ok": true}` or `{"error"}`, a server's `{"tools": n, "left_out": […]}` or `{"error"}`, `null` before its first use. `PUT` takes any of `model`, `mcp_servers`, `sandbox`, with `key` to set a secret (`null` removes it; it is also dropped when the address changes), and answers 400 `{"error": "settings", "detail"}` if unusable. It restarts the Workers |
| `GET /local/status` | local only: `{state: "starting" \| "settings" \| "ready" \| "error", error?}` |
| any other path | the UI bundle |

**Local credential.** The installation's one person, `me`, has a bearer token made at the first
start. The app opens `http://127.0.0.1:<port>/#token=<token>`: a fragment is not sent in requests
or logged. The UI keeps it for the tab and removes it from the address. `/local/…` needs it too, and
the host answers only for its own `Host` and `Origin`, so another web page cannot use it.

**Server credential.** OIDC Authorization Code with PKCE, a public client; the gateway checks the
token's issuer, audience and signature. Tokens stay in the tab's memory.

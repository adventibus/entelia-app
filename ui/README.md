# User interface (`ui/`)

The one frontend both deployments ship: conversations with agents, **Needs you** (prompts waiting
for the person), files, skills and settings. Hosted by Electron on the desktop and by the web part
on servers, with the same bundle.

It speaks the SEL User API (`entelia-sel` `docs/spec/user-api.md`), OIDC, and on a local
installation `/local/*` ([`docs/plans/mvp.md`](../docs/plans/mvp.md) §2): never the Engine's Admin
API, never the journal. It sends nothing anywhere but to its own origin and the OIDC issuer.

| `src/` | |
|---|---|
| `api/` | HTTP, sign-in (token, OIDC), the session client (lanes, numbers, release), the stream |
| `store/` | `core.ts` does everything that talks to the system; `state.ts` is what the screens show |
| `lib/` | transcripts, prompts (by their `kind`), streamed text, exact numbers, files, routes, drafts |
| `chat/` `interaction/` `workspaces/` `skills/` `settings/` `shell/` | the screens |
| `components/` `styles/` | controls and tokens |

A few rules the code keeps:

- A prompt is shown by its `kind`, never by its words: those may be the model's.
- Numbers are shown as they were written (`lib/exact.ts`); JavaScript's own would round long ones.
- A request refused for want of room (`quota`) keeps its number: sending it again cannot count twice.
- A large file goes up and comes down in parts, and is never held whole by the page. An upload's id is
  remembered, so after a failure, a restart or a reload it goes on where the storage stands
  (`store/uploads.ts`); a download is of one `version` of the file, or begins again.
- An action whose outcome is lost stays in view until the server takes the person's word on it. The app
  never repeats it and never settles it by itself.

**Run it.** `npm ci`, `npm run build`, then
`python -m entelia_runtime local --home DIR --server BIN --definition FILE --ui ui/dist` prints the
link to open. For work on the UI, `ENTELIA_HOST_URL=http://127.0.0.1:PORT npm run dev` serves the
sources and passes the API on to that installation; add its `#token=…` to the address.

**Tests.** `npm test` runs the units and the screens against a small gateway in memory
(`src/test/gateway.ts`). `npm run build && npm run e2e` runs the built bundle in Chrome against the
real system: Engine, Workers, gateway and web host from `common/runtime`, and for sign-in the server
deployment's parts with Keycloak in Docker (skipped without its image). Only the model is scripted
(`tests/e2e/model.ts`). `UI_SHOTS=1` also takes pictures of every screen.

The end-to-end tests find the Engine and the SEL packages beside this repository; these say otherwise:
`ENTELIA_ROOT`, `ENTELIA_SEL`, `ENTELIA_PYTHON`, `ENTELIA_SERVER_BIN`, `ENTELIA_DEFINITION`, and
`UI_CACHE` for where they write (`~/.cache/entelia-ui`).

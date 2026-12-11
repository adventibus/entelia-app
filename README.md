# entelia-app

The Entelia product for the people who use an agent system: the user frontend and its two
deployments.

| Path | What |
|---|---|
| `web/` | the user frontend, one web bundle: chat, agents, workspaces, workflows, skills, Needs You |
| `desktop/` | the personal deployment: Electron shell, local supervisor, bundled runtime, offline installer |
| `server/` | the organizational deployment: container images, Helm, Compose, integrations |
| `lock/` | the verified combination of components per deployment and release |

The deployments ship the whole system, not only the frontend: the Engine (`entelia-server`
from [`adventibus/entelia`](https://github.com/adventibus/entelia)) and the SEL Worker pools
([`adventibus/entelia-sel`](https://github.com/adventibus/entelia-sel)), taken as released
artifacts. They differ in identity (local OIDC or external), storage, model endpoint and process
management. Inference is outside Entelia: a model server behind an OpenAI-compatible API, or a
hosted model.

Developer and administrator tooling is a different product:
[`adventibus/entelia-console`](https://github.com/adventibus/entelia-console).

Boundaries between the repositories: [`entelia` `docs/plans/platform-design.md` §12](https://github.com/adventibus/entelia/blob/develop/docs/plans/platform-design.md).

## Status

Created 2026-12-11. No code yet, no release: work stays on `develop`.

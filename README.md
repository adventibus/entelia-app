# entelia-app

The Entelia product for the people who use an agent system: one frontend and its deployments, in
one repository because they change together (frontend and gateway compatibility, versions,
integration tests). Each deployment is still built and shipped on its own: the desktop installer
holds nothing of Kubernetes, the server images nothing of Electron.

| Path | What |
|---|---|
| `ui/` | the shared frontend: chat, agents, workspaces, workflows, skills, interaction, settings |
| `common/` | runtime, package manager, configuration, platform adapter interface |
| `desktop/` | Electron, local supervisor, bundled runtime, installers |
| `server/` | web hosting, OCI images, Helm, Compose |
| `profiles/` | `desktop`, `standalone`, `kubernetes` |
| `tests/` | integration and end-to-end tests per profile |
| `docs/` | releases and `release.lock` |

| | Desktop | Server |
|---|---|---|
| Frontend, SEL User API, Agent System, package and runtime configuration formats | shared | shared |
| Identity | local OIDC | external OIDC |
| Workspace | local filesystem | PVC, S3, … |
| Process supervision | built-in supervisor | Kubernetes, systemd |
| UI hosting | Electron | web server |
| Format | offline installer | OCI, Helm |

The deployments ship the whole system: the Engine (`entelia-server` from
[`adventibus/entelia`](https://github.com/adventibus/entelia)) and the SEL Worker pools
([`adventibus/entelia-sel`](https://github.com/adventibus/entelia-sel)), as released artifacts.
The generic package loader and manifest format stay in the `entelia` SDK; this repository adds
only product-level installation. Inference is outside Entelia.

Developer and administrator tooling is a separate product,
[`adventibus/entelia-console`](https://github.com/adventibus/entelia-console); the app may offer
administrators a way into it.

Boundaries between the repositories: [`entelia` `docs/plans/platform-design.md` §12](https://github.com/adventibus/entelia/blob/develop/docs/plans/platform-design.md).

## Status

Created 2026-12-11. No code yet, no release: work stays on `develop`. Production plan, for the desktop
and server profiles: [`docs/plans/production.md`](docs/plans/production.md); the desktop, the first
profile to be released: [`docs/plans/desktop-production.md`](docs/plans/desktop-production.md).

# entelia-app

The user's frontend of Entelia: one web bundle.

Chat, agents, workspaces, workflows, skills and **Needs You** (prompts waiting for the user), for
the people who use an Entelia agent system.

- It speaks only the SEL User API (`entelia-sel` `docs/spec/user-api.md`) and OIDC. It never uses
  the Engine's Admin API and never reads the journal: user-facing observation follows SEL7.3 and
  the applicable authorization contracts.
- The same bundle ships in both distributions, `entelia-desktop` and `entelia-server`.
- Developer and administrator tooling is a different product: `entelia-console`.

Boundaries between the repositories: [`entelia` `docs/plans/platform-design.md` §12](https://github.com/adventibus/entelia/blob/develop/docs/plans/platform-design.md).

## Status

Created 2026-12-11. No code yet, no release: work stays on `develop`.

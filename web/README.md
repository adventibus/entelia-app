# User frontend (`web/`)

One web bundle: chat, agents, workspaces, workflows, skills and **Needs You** (prompts waiting
for the user). Both deployments (`desktop/`, `server/`) ship this same bundle.

It speaks only the SEL User API (`entelia-sel` `docs/spec/user-api.md`) and OIDC: never the
Engine's Admin API, never the journal. User-facing observation follows SEL7.3 and the applicable
authorization contracts.

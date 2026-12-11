# User interface (`ui/`)

The one frontend both deployments ship: chat, agents, workspaces, workflows, skills,
interaction (**Needs You**: prompts waiting for the user), settings, and `api/`, the client of
the SEL User API.

```
ui/src/{chat,agents,workspaces,workflows,skills,interaction,settings,api}/
ui/package.json
```

It speaks only the SEL User API (`entelia-sel` `docs/spec/user-api.md`) and OIDC: never the
Engine's Admin API, never the journal. User-facing observation follows SEL7.3 and the applicable
authorization contracts. Hosted by Electron on the desktop and by a web server on servers.

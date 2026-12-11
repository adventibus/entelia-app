# Repository rules (`entelia-app`)

The workspace rules in `../CLAUDE.md` also apply (branches, versions, releases). Until the user
says otherwise this repository has no `main`, no tags and no releases: work goes through
`feature/*`, `fix/*`, `docs/*`, `chore/*` into `develop`.

- **User API and OIDC only.** No Admin API, no Engine API, no administrator credential.
- **No SEL logic here.** Programs and contracts live in `entelia-sel`; this is a client of them.

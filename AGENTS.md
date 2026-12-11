# Repository rules (`entelia-app`)

The workspace rules in `../CLAUDE.md` also apply (branches, versions, releases). Until the user
says otherwise this repository has no `main`, no tags and no releases: work goes through
`feature/*`, `fix/*`, `docs/*`, `chore/*` into `develop`.

- **`ui/`: User API and OIDC only.** No Admin API, no Engine API, no administrator credential.
- **No SEL logic here.** Programs and contracts live in `entelia-sel`; this is a client of them.
- **Deployments are packaging, not features.** `desktop/` and `server/` hold packaging,
  configuration and integration tests. Engine changes go to `entelia`, programs to `entelia-sel`.
- **Separate artifacts.** One repository, independent build and deployment units: nothing of
  one deployment ships in another's artifact.
- **Shared code in `common/`.** Platform differences go behind the adapters in
  `common/platform/` and the profiles, not into the UI.
- **Exact combinations.** Every release names in `release.lock` the verified versions and hashes
  of what its artifacts ship.
- **Secrets stay out of the repository**, out of committed data and out of journal payloads.

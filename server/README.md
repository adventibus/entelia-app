# Server deployment (`server/`)

```
server/{hosting,images,helm,compose}/
```

Entelia for an organization: container images, Helm charts and Compose files for the Engine
(`entelia-server`, the binary of `adventibus/entelia`), the Worker pools running the
`entelia-sel` packages, and the `ui/` bundle, with integrations: an external OIDC
provider (Keycloak), object storage, OpenSandbox, a Vault-compatible credential manager.

- This is a deployment repository, not a second server: the Engine's HTTP server binary keeps the
  name `entelia-server`.
- Inference is outside Entelia: model servers behind an OpenAI-compatible API, or hosted models.
- Packaging, configuration and integration tests, little code. Each release of `entelia-app`
  records the exact verified combination in `release.lock` (`docs/`).

Work starts in M2-F (runtime profiles).

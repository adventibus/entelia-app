# Runtime profiles (`profiles/`)

One profile per way of running the same system; they differ only in backend bindings and
platform adapters:

| Profile | Identity | Workspace | Processes | UI hosting |
|---|---|---|---|---|
| `desktop.yaml` | local OIDC | local filesystem | built-in supervisor | Electron |
| `standalone.yaml` | local or external OIDC | local filesystem | built-in supervisor or systemd | web server |
| `kubernetes.yaml` | external OIDC (Keycloak) | PVC, S3-compatible storage | Kubernetes | web server |

Inference is outside Entelia in every profile: a model server behind an OpenAI-compatible API,
or a hosted model.

# Server deployment (`server/`)

One image (`image/`) holds every part; each runs as its own container with one command:

| Part | Does | Keeps |
|---|---|---|
| `engine` | the Engine | the journal (`engine` volume). One only |
| `web` | the app and the User API; builds the system the first time | shares the Engine's folder. One only |
| `serve-worker control`, `agents` | sessions, agents, the model's client | nothing: run as many as needed |
| `serve-worker tools` | files, sandboxes, tool servers | the users' files, and the record of what the tools did outside (`data` volume). One only |

The containers run as a user without privileges, on a read-only root. Put TLS in front of `web`:
the app answers plain HTTP, and people's tokens pass through it. Inference is outside: any
OpenAI-compatible API, or Anthropic's.

## Configuration

`deployment.yaml` (every field: `common/runtime/src/entelia_runtime/server.py` and `config.py`):

```yaml
engine: http://engine:8700
gateway: http://web:8080
oidc: {issuer: https://id.example.com/realms/main, client_id: entelia}
model: {driver: openai-compatible, model: gpt-oss-20b, endpoint: https://models.example.com/v1, secret: model}
sandbox: bwrap        # or off
max_file_mib: 100     # the largest file a person can add; the journal keeps some 4.5 times its size
```

- **Identity provider.** A public client with the authorization code flow and PKCE (S256), the app's
  address as redirect address. Browsers and the `web` container must reach the issuer at the same
  URL. A person's folder is named by the token's `sub`. Another `principal_claim` is safe only if
  the provider never gives its value to another person.
- **Secrets.** One file each in `secrets/`, named by `secret:` above.
- **Who may sign in.** Whoever the provider signs in, or `users: [<sub>, …]`.

## Compose

```sh
cd server/compose          # put deployment.yaml and secrets/ here
ENTELIA_IMAGE=… docker compose up -d
curl http://127.0.0.1:8080/readyz
```

The `tools` container runs without Docker's seccomp and AppArmor profiles and with an unmasked
`/proc`, because bubblewrap makes its own namespaces and `/proc`. It still has no capability and no
root user. With `sandbox: off`, remove its `security_opt` line.

## Kubernetes

```sh
helm install entelia server/helm/entelia -f my-values.yaml
```

`values.yaml` describes each value. `existingSecret` holds your secrets, one key each. The
deployment's own keys are made at the first install. With a tool that renders charts without the
cluster, make that Secret yourself and name it in `existingKeys`: `worker.token`, `admin.token`,
`exposure.token`, `assertion.key`, `stream.key` and `system.namespace`, each a long random text.

## Backup and restore

Stop every part, copy the three volumes (`keys`, `engine`, `data`) together, start again. To restore,
put all three back on an empty deployment and start it. The volumes are one whole: the journal
names files and is readable only with its own keys. A copy made while parts run is not a backup.

A restore takes the system back to the copy. What agents did outside it since then (a tool server's
actions) is not undone and not known to the restored system.

**The record of effects** (`data`: `effects/tools.sqlite` and its `.head` file) is why an action
whose outcome is unknown is never repeated. It is made at the first start. If it is lost or older
than the system, no tool runs and the `tools` log says why (`ledger_unavailable`,
`ledger_incomplete`); it is never replaced by an empty one. `entelia-effects`, in the `tools`
container, recovers it and lists what was done; to restore the `engine` volume alone, keep the
newer record and follow entelia-sel `docs/operations/restore.md`.

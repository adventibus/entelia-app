# Desktop deployment (`desktop/`)

```
desktop/{electron,supervisor,runtime-bundle,packaging}/
```

Entelia on one machine: the Electron shell around the `ui/` bundle, a local supervisor
for the Engine (`entelia-server`) and the Worker pools, and an offline installer.

- **Self-contained:** the installer bundles a standalone Python, `uv`, a wheelhouse, the SEL
  packages, skills and system definitions; offline package bundles (`.entpkg`); one virtual
  environment per dependency set; the application directory separate from user data; old
  runtimes and packages kept for restore.
- **Offline install is not offline inference.** Inference is outside Entelia: a model server
  (llama.cpp, vLLM, Ollama, …) behind an OpenAI-compatible API, or a hosted model; the Model Tool
  is only a client.
- Identity: a small local OIDC provider. Credentials in the OS keychain.
- Packaging, configuration and integration tests, little code. Each release of `entelia-app`
  records the exact verified combination in `release.lock` (`docs/`) (component versions, artifact hashes, OS and architecture, Python
  ABI) in its lock manifest.

Work starts in M2.5; acceptance runs on clean machines.

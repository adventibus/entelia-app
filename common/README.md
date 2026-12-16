# Shared by the deployments (`common/`)

`runtime/` (`entelia_runtime`) runs the system for the app, on one machine or on servers:

- `config`: a deployment's choices and the files the Engine, the Workers and the gateway read;
- `bootstrap`: the standard system built once from the minimal `M0`;
- `web`: the UI, the User API and (local only) the settings API on one origin;
- `local`: the supervisor of a local installation;
- `model`, `mcp_hub`, `sandbox`, `policy`: what the Workers bind. The system's state names a model
  (`default`), a tool server (`tools`) and a Sandbox runtime (`deployment`); which ones those are is
  configuration, so a person changes the model or adds a tool server without changing the system.

No SEL logic is here. Packages are installed and switched by `entelia-sel`'s own tool.

Tests: `tests/runtime` (`ENTELIA_SERVER_BIN`, `ENTELIA_DEFINITION`, and a Python with the SEL packages).

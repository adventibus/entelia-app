# First production release: the Entelia desktop app

**Status:** plan, 2026-12-12. Goal set by the user: a production-level desktop app.
Decided: **Linux, macOS and Windows** at first release; **inference configured by the user** (an
Anthropic key, or an OpenAI-compatible endpoint such as a local vLLM or Ollama), nothing bundled.
Nothing here is implemented yet; this repository has no code.

## 1. What "production" means for the first release

A person installs one signed installer on Linux, macOS or Windows, with no development tools, and:

- talks to a general Agent in persistent conversations and long tasks that survive the app, a
  Worker or the machine stopping, and resume;
- configures Model targets, a Workspace (local folder), a Sandbox, MCP servers (stdio and
  Streamable HTTP, with credentials) and Skills, without editing files;
- approves or answers what the Agent asks, stops a task, sees its files and artifacts;
- adds a trusted Worker Package and uses its tools from the Agent;
- updates the app without losing data, and restores after a failure.

Not in the first release: a public package marketplace, multi-user servers, Kubernetes, a workflow
builder, a bundled model.

## 2. Architecture of the desktop deployment

```
Electron (ui/ + desktop/)          one window; User API only (AGENTS.md)
  └─ local gateway (SEL)           User API, local OIDC: one local principal
desktop supervisor (desktop/)      starts, watches and stops the process group (from entelia-console)
  ├─ entelia-server                Engine, SQLite store in the user-data folder
  ├─ SEL Worker pools              bundled Python runtime + SEL packages
  └─ installed Worker Packages     each in its own environment
external: inference endpoints (the user's), MCP servers, the Sandbox runtime
```

Reused from `entelia-console`: the supervisor, managed processes, orphan reaping, engine-binary
fetch, crash recovery, start progress, and the UI component system. Not reused: the Admin API
client — the app speaks only the User API.

## 3. Per-OS matrix

| | Linux x86_64 | macOS (arm64, x86_64) | Windows x86_64 |
|---|---|---|---|
| Installer | AppImage and `.deb` | signed, notarized `.dmg` | signed NSIS installer |
| Engine | `entelia-server` built per target | same | same |
| Python | bundled standalone CPython | same | same |
| Workspace | local folder | local folder | local folder (path rules: drive letters, case, reserved names) |
| Isolated Sandbox | bubblewrap; else a container runtime | a container runtime in a Linux VM (Docker Desktop, Podman machine, or Apple's container tool) | WSL2 or a container runtime |
| Host execution | only with explicit per-session approval, labelled unisolated | same | same |
| Data folder | `$XDG_DATA_HOME/entelia` | `~/Library/Application Support/Entelia` | `%APPDATA%\Entelia` |

An isolated Sandbox needs a runtime the user installs, which the app detects. Without one, the
Sandbox is unavailable or runs on the host with explicit approval. It never falls back silently.

**Needs from the user** (blockers outside the code): code-signing identities (an Apple Developer ID
for notarization; a Windows code-signing certificate), and a Mac and a Windows machine, or CI
runners, for builds and the hand tests that CLAUDE.md requires before every release.

## 4. Phases

The order follows the dependencies; P4 and P5 can start once the User API they use is fixed.

| Phase | Work | Where |
|---|---|---|
| **P1 Construction foundation** | R2 (done) and R3–R5: SEL `Std` split into fragments; every standard program with declared graphs; F1, F4 fixed; conformance D–H, H_NR enforced or the non-repeatable effects limited | `entelia`, `entelia-sel` |
| **P2 General Agent** | M2-C0 construction spec; C1 Workspace initialization; C2 Skills; C3 Context and compaction; C4 discovery of native, package and MCP tools; C5 conversations, subagents, Stop; limits (steps, concurrent calls, tokens, time) | `entelia-sel` |
| **P3 Backends** | Model against real APIs (Anthropic, OpenAI-compatible): usage, rate limits, errors, and the cost of re-running a read. Workspace: local folder with stable identity, durability, versioning, no symlink or path escapes on all three OSes. Sandbox: runtime lifecycle, Workspace attachment, per-OS runtime. MCP: stdio and Streamable HTTP, negotiation, schemas, structured results, credentials, OAuth, reconnection. Auth: local OIDC, scoped credentials | `entelia-sel` |
| **P4 Product API and UI** | User API: sessions, conversations, tasks, interaction, Workspace files, Skills, Models, tools and MCP, artifacts. The gateway keeps no Agent state of its own: what the UI shows comes from the User executor's committed data. Streamed Model output is marked as not yet committed, and the UI re-reads after a restore. Screens: conversations, task view, approvals, files, settings (models, MCP, skills, packages) | `entelia-sel` (API), `entelia-app/ui` |
| **P5 Distributable system** | Per-OS builds of the Engine and the bundled Python; Worker Package installer (trusted packages, one environment each, versions, restore compatibility); `release.lock`; supervisor; first-run bootstrap from a minimal `M0` by ordinary execution; data folder, backup, update | `entelia-app/desktop`, `common/` |
| **P6 Qualification** | The release checklist (§5) on clean machines of each OS; security review; long-workload measurement (journal bytes, state size, replay time); failure and restore drills; upgrade from the previous build | all |

## 5. Release checklist

Each item is checked on a clean Linux, macOS and Windows machine, with the installer only:

1. Clean installation and first run, no development tools present.
2. Bootstrap: the standard system built from a minimal `M0` by ordinary execution.
3. Real inference through the user's configured provider.
4. General tools: native, package and MCP tools discovered and used by the Agent, with no
   hardcoded names.
5. Workspace and Skills: files and Skills from the Workspace, with progressive disclosure.
6. Sandbox: an isolated runtime using a scoped Workspace, or a refusal when no runtime is present.
7. Long conversation: bounded state and context; compaction; the transcript stays reachable.
8. Subagents with narrowed authority.
9. Interaction: approvals, answers, Stop, and normal ending.
10. Failure recovery: the Engine, a Worker and the app killed mid-task; work resumes; uncertain
    effects are reported, never silently repeated.
11. Security: secrets never in states, journal or logs; one principal's data only; the
    single-token Worker trust stated (§6).
12. Package extension: a trusted Worker Package installed and configured into the system.
13. Upgrade and restore: the update keeps data; a restore within the supported range is consistent.
14. Operational limits: measured storage growth, replay time and resource use under a long workload
    are within stated bounds.

The 56 gate items of `entelia-sel` `docs/plans/sel-target.md` §13 still apply. This list checks
the product as a whole.

## 6. Known limits to resolve or state

- **Worker trust.** The Engine has one Worker token; a Worker's `classes` filter what it is offered
  but do not restrict it. Any process with the token can acquire any executor. On a single-user
  desktop, every Worker is started by the app from trusted packages, and the token stays in the
  user-data folder. Installing an untrusted package needs per-Worker credentials scoped to types,
  an Engine change planned in `entelia`.
- **H_NR revoke race.** Non-repeatable effects (Sandbox runs, MCP tools without honoured keys)
  are either enforced by P1, or the release limits them to require approval and reports any
  uncertain outcome. Documenting the race does not count as enforcement.
- **Journal growth** is measured in P6 (`entelia` `docs/plans/journal-storage.md`). Delta encoding
  is required only if the measurement needs it.

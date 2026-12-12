# Desktop profile of the production plan

**Status:** approved 2026-12-12 as a deployment plan of Phase II of `production.md`, subordinate to
the Phase I system-readiness gate; it starts only after that gate. `production.md` holds the
system plan, the decisions and the production-wide criteria. This file adds only what is specific
to the desktop: its scope, architecture, per-OS matrix and release checklist. The desktop is the
first profile to be released; it does not set the scope of Entelia. Decided: **Linux, macOS and
Windows**; **inference configured by the user**, nothing bundled.

## 1. What "production" means for the first release

A person installs one signed installer on Linux, macOS or Windows, with no development tools, and:

- talks to a general Agent in persistent conversations and long tasks that survive the app, a
  Worker or the machine stopping, and resume;
- configures Model targets, a Workspace (local folder), a Sandbox, MCP servers (stdio and
  Streamable HTTP, with credentials) and Skills, without editing files;
- approves or answers what the Agent asks, stops a task, sees its files and artifacts;
- adds a trusted Worker Package and uses its tools from the Agent;
- updates the app without losing data, and restores after a failure.

Not in the desktop release: a public package marketplace, a workflow builder, a bundled model.
Multi-user servers and Kubernetes are the other profiles (`production.md`), built on the same
foundations.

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

## 4. Plan

After the Phase I gate of `production.md`: the Electron shell on the parked local runtime, per-OS
builds of the Engine and a bundled Python, signed installers, the shared UI, then this profile's
qualification (§5).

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
  user-data folder. Per-Worker credentials scoped to types are step A5 of `production.md` (Phase I).
- **H_NR revoke race.** Non-repeatable effects (Sandbox runs, MCP tools without honoured keys)
  follow decision 1 of `production.md`: supported operating conditions stated and enforced, paths
  that cannot meet SEL4 restricted. Documenting the race does not count as enforcement.
- **Journal growth** is measured in qualification F (`entelia` `docs/plans/journal-storage.md`). Delta encoding
  is required only if the measurement needs it.

Decisions: `production.md` §6.

# First production release: the Entelia desktop app

**Status:** plan, 2026-12-12, for the user's end-to-end check; implementation starts after it. Goal set by the user: a production-level desktop app.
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

## 4. The plan, in order

Every step lands on the working branches with its tests; nothing goes to `main` and nothing is
released without the CLAUDE.md quality checks and the user's explicit "release". **Order:** A → B →
C → D → E → F. A step starts only when the one before it is done and green: the product is built on
a finished SEL, not beside it. State on 2026-12-12: A1 is partly done (`entelia-sel` `8ded0e5` and
the Session work in progress); everything after it is not started. The parked desktop runtime
(`feature/desktop-app`, `40575c6`) is reused in E.

### A. SEL construction and conformance (P1)

| Step | Delivers | Done when |
|---|---|---|
| A1 R3 | Every standard program built from fragments with declared graphs; `Std` deleted. Session Provider (keyed sessions) and User Session (keyed requests and prompts); Registry (table, members, keyed migrations); Provider (keyed record); Admin; the Tools on one shared record with per-class edges; Interaction on the record and its own prompt graph, not `ToolService`; the present Agent moved onto fragments unchanged in behaviour (it is replaced in B) | no `Std` subclass left; each program's `describe()` reviewed |
| A2 R4 | Per program: control, keyed machines, invariants, rest condition and external hypotheses written in `programs.md`; `translate`-level construction tests: admission reserves, replies in any order, refused, uncertain and late replies, stray and malformed messages, Worker replacement | the tests exist for all 12 programs and pass |
| A3 R5 | Conformance D–H: TableGranted strict and `U` a member of `R`; targets checked by their initialization contract; contract-driven checkers; the SEL-21 premise checker; `docs/verification/conformance.md` with every property marked enforced, trusted assumption, external hypothesis or outstanding. H_NR per decision 1 | the checkers run in every end-to-end test; no property is unclassified |
| A4 | Descriptors without SEL's internal fields, so a package's descriptor does not change when SEL does | `acme.echo.json` stable across an internal-field change |

### B. The General Agent (P2, M2-C)

| Step | Delivers | Done when |
|---|---|---|
| B0 | `docs/spec/agent.md`: the Agent as one C9 program with subgraphs (environment, discovery, context, reasoning, invocation, delegation, recovery, ending), its base graph and refinement, reviewed by you before code | approved |
| B1 | Initialization: registry, required Workspace, Model; `InitReady`; recovery at every boundary | Worker killed at each boundary: it resumes, no inference before ready |
| B2 | Skills from the Workspace with progressive disclosure | many installed skills, only metadata in prompts, one loaded on use |
| B3 | Context: bounded working state, transcript as append-only Workspace data, compaction as its own commits | a 200-turn conversation keeps state and requests bounded; transcript readable |
| B4 | Tool discovery: native, package and MCP tools by description and schema, several calls outstanding (keyed by purpose); basic dynamic MCP | a newly connected MCP server's tools used with no hardcoded names |
| B5 | Conversations (per decision 2), subagents with narrowed authority, Stop, limits (steps, concurrent calls, tokens, time) | follow-up messages, Stop mid-task, a subagent's result, each recovered after a kill |

### C. Backends (P3)

| Step | Delivers | Done when |
|---|---|---|
| C1 Model | Anthropic and OpenAI-compatible against real services: token usage recorded, rate limits and errors mapped, re-running a read counted as cost | a real-key smoke test on each driver (a key you provide) |
| C2 Workspace | Local folder: stable identity, durable writes, versions for transcripts and artifacts, no escape by symlink, `..`, case, drive letters or reserved names on any OS; upload and download | the path-escape suite passes on Linux, macOS and Windows |
| C3 Sandbox | Runtime lifecycle (provision, attach scoped Workspace, run, recover, dispose); Linux: bubblewrap, else a container runtime; macOS and Windows: a container runtime (Docker Desktop or Podman; WSL2 on Windows); host execution only with per-session approval | the same files seen by Workspace and Sandbox; refused cleanly without a runtime |
| C4 MCP | stdio and Streamable HTTP, protocol negotiation, schemas, structured results, configured credentials, OAuth (per decision 4), reconnection | a public MCP server and a local stdio server used by the Agent |
| C5 Auth | Local identity for the one desktop user; scoped credentials with issuer, resource, scope and expiry | secrets never in states, journal or logs (checked by scan) |

### D. User API and UI (P4)

| Step | Delivers | Done when |
|---|---|---|
| D1 User API | Gateway additions, all read from `U`'s committed data: list sessions and conversations; history of a conversation (messages and results); send a follow-up; Stop; prompts and approvals; Workspace files; settings for models, MCP servers, skills and packages. Streamed model output is marked as not yet committed | API tests in `entelia-sel` |
| D2 UI (`ui/`) | First-run settings (model provider and key); conversations; task progress; approvals; files; settings; clear errors | Playwright tests of each screen against a real local system |

### E. Distribution (P5)

| Step | Delivers | Done when |
|---|---|---|
| E1 | The Electron shell on the parked runtime: one window, the local token kept in the main process, IPC bridge, single instance, quit stops everything | runs on Linux from a development checkout |
| E2 | Per-OS builds: `entelia-server` for Linux x86_64, macOS arm64 and x86_64, Windows x86_64; a standalone Python with the SEL packages and `entelia_local`; on Windows a Job Object so no child outlives the app | builds produced by CI (decision 3) |
| E3 | Installers: AppImage and `.deb`; signed and notarized `.dmg`; signed NSIS | install, run, uninstall on clean machines |
| E4 | Trusted Worker Package installer (one environment per package, versions, restore compatibility); `release.lock`; in-app update; backup and restore of the home folder | a package added and used; an update keeps data |

### F. Qualification (P6)

The release checklist (§5) on clean Linux, macOS and Windows machines; a long-workload
measurement (journal bytes per commit, state size, replay time); a security review; failure
drills (Engine, Worker, app killed mid-task); an upgrade from the previous build. Results go to
you, and a release happens only on your explicit "release".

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

## 7. Decisions needed before implementation

1. **H_NR (non-repeatable effects: Sandbox runs, MCP tools without honoured keys).** The revoke/start
   race cannot be closed by SEL alone. Recommended for the first release: such effects need the
   user's approval, and an uncertain outcome is always shown, never retried. The alternative is an
   Engine fencing change before release.
2. **Conversations.** Recommended: one long-lived Agent per conversation, receiving follow-up
   messages (needed for context, compaction and Stop). Today each task gets a new Agent.
3. **CI for macOS and Windows builds.** CI is disabled for cost; E2 needs macOS and Windows runners
   (GitHub Actions, or your own machines).
4. **MCP OAuth in the first release** (needed for most remote MCP servers), or configured
   credentials only at first.
5. **S3 Workspace**: not needed on the desktop; recommended to defer it to the server profile.
6. **What only you can provide:** an Apple Developer ID, a Windows code-signing certificate, Mac
   and Windows test machines (or runners), and API keys for the real-service checks.

# Entelia production plan

**Status:** approved 2026-12-12 (order A → B → C → D → E → F), with the decisions in §6.
Approval of this plan is not approval to release; a release needs the qualification results (F)
and the user's explicit "release".

## 1. Goal

A production-grade Entelia execution platform and, on it, the generalized SEL Agent System,
deployed on a desktop and on servers. **Desktop is one deployment profile, the first to be
released; it is not the boundary of the design.** The architecture and the completion criteria
are production-wide.

| Profile | For | Plan |
|---|---|---|
| Desktop | one person, Linux, macOS and Windows | `desktop-production.md` |
| Standalone | an independent server (Compose, OCI images) | E2 here |
| Cluster | organizations, many users (Kubernetes, Helm) | E3 here |

## 2. One system, several deployments

Every profile runs the same Engine and store contract, SDK and Worker Packages, SEL programs,
General Agent, User API and frontend. The same logical executors and channel contracts hold
everywhere. A profile differs only in:

- **backend adapters** (a local folder or S3 behind the same Workspace contract; bubblewrap, a
  container runtime or a remote runtime behind the same Sandbox contract);
- **Worker configuration** (which pools, on which machines, with which credentials);
- **the system definition** (which services, policies and principals);
- **physical deployment** (installer and supervisor, Compose, Helm).

Not allowed: separate desktop and server Agent Systems; deployment-specific executor types
(`DesktopWorkspace`, `ServerAgent`); centralized backend managers; a workflow runtime; a common
framework not needed by a program.

| Area | Desktop | Server (standalone, cluster) |
|---|---|---|
| Engine | local process, SQLite | its own server; store per profile |
| Workers | the app's supervisor | independent processes, Worker pools on several machines |
| Workspace | local filesystem | filesystem, S3-compatible, PVC |
| Sandbox | bubblewrap, container runtime, host with approval | container runtime, remote execution runtime |
| Model | the user's endpoint or API key | shared inference infrastructure |
| MCP | stdio, Streamable HTTP, OAuth | same |
| Auth | one local identity | OIDC, external identity providers |
| Policy | one person's | organizations, users, tenants |
| Credentials | local secure store | external credential vault |
| UI | the shared frontend in Electron | the shared frontend on the web |
| Deployment | signed installers | Compose, OCI images, Helm |

## 3. The plan, in order

Each step lands on the working branches in separate, reviewable commits with its tests and a
status update. A step starts only when the one before it is done and green.

### A. SEL construction and conformance

| Step | Delivers | Done when |
|---|---|---|
| A1 | Every standard program rebuilt from fragments with declared graphs, and `Std` deleted: Configurator ✓, Session Provider ✓, User Session ✓ (`entelia-sel` `bcdc0a4`); Registry, Provider, Admin, the Tools on one shared record with per-class edges, Interaction on its own prompt graph, the present Agent | no `Std` subclass; each `describe()` reviewed |
| A2 | Per program in `programs.md`: control states, handlers, transitions, observations, invariants, rest condition, external hypotheses; `translate`-level tests: admission reserves, replies in any order, refused, uncertain and late replies, stray and malformed messages, Worker replacement | all 12 programs |
| A3 | Conformance D–H (TableGranted strict, `U` a member of `R`, targets checked by their initialization contract, contract-driven checkers, the SEL-21 premise checker); `conformance.md` with every property enforced, trusted assumption, external hypothesis or outstanding. **H_NR** per decision 1 | checkers in every end-to-end test; nothing unclassified |
| A4 | Public initialization separated from internal state construction: a descriptor gives the public initialization contract and a valid construction of the initial state, so SEL's internal fields can change without changing a package's descriptor, without breaking metadata-only provisioning or initiality | `acme.echo.json` unchanged across an internal-field change; metadata-only provisioning still builds complete initial states |
| A5 | **Worker trust boundaries**: per-Worker credentials scoped to the types (classes) a Worker may acquire, checked by the Engine; a design in `entelia` reviewed before code. On a server, Workers of different trust must not share one token | a Worker refused an executor outside its scope; the desktop keeps working with one scope |

### B. General Agent

B0 is the construction specification (`docs/spec/agent.md`), reviewed and approved before B1–B5.
It defines the subgraphs (environment, discovery, context, reasoning, invocation, delegation,
recovery, ending) and these lifecycles, each distinct:

| Operation | Meaning |
|---|---|
| Follow-up | a new user message to the conversation's existing Agent |
| Stop task | the current work stops; the Agent stays |
| Close conversation | the Agent's normal ending begins |
| End session | the session's authority and resources are settled |
| Worker restart | another Worker runs the same logical Agent |
| App shutdown | processes stop; the conversation stays |

It also defines how a follow-up that arrives during work is admitted (accepted, queued or
changing the current work). B1 initialization; B2 Skills with progressive disclosure; B3 bounded
context (the transcript append-only in the Workspace, never accumulated in state; compaction as
its own commits); B4 tool discovery (native, package, MCP; several calls outstanding); B5
conversations, subagents with narrowed authority, Stop, limits.

**B uses reference backends.** Replacing them with the real ones in C must not change the Agent's
handlers, transitions or request protocol, nor any unrelated program: this is the acceptance test
of backend generalization.

### C. Generalized backends

Each service is checked against real, independent backends, not only the desktop's:

| Step | Backends | Done when |
|---|---|---|
| C1 Model | Anthropic; OpenAI-compatible (vLLM, Ollama, hosted); shared inference | usage recorded, limits and errors mapped; real-service smoke tests (keys supplied outside the repository) |
| C2 Workspace | filesystem (local folder, PVC); S3-compatible | the same contract suite passes on a filesystem and on MinIO; path-escape suite on Linux, macOS, Windows; versions for transcripts and artifacts |
| C3 Sandbox | bubblewrap; container runtime; remote runtime (Kubernetes pod) | the Workspace scope seen in the runtime; refused cleanly without one; host only with approval |
| C4 MCP | stdio; Streamable HTTP; configured credentials; **OAuth** | a general mechanism, no predefined server integrations; OAuth consent through Interaction and tokens through Auth, never in Agent state or the journal |
| C5 Auth and policy | local identity; OIDC; external credential vault; scoped credentials (issuer, resource, scope, expiry); multi-user and tenant policy | one principal's capabilities never reach another's session; secret scan of states, journal and logs |
| C6 Distribution | Workers on several machines sharing one Engine and the same backends | the same type run on different Workers uses the same external resource; Workers and backends replaced independently; work continues when the user's app is closed |

### D. User API and shared frontend

D1: one User API, read from `U`'s committed data (sessions, conversations and their history,
follow-ups, Stop, prompts and approvals, files, settings); streamed model output marked as not yet
committed; administration separated from users. D2: one frontend (`ui/`), the same in Electron and
on the web; Playwright tests against a real system.

### E. Distribution

| Step | Delivers |
|---|---|
| E0 Common | the trusted Worker Package installer (an environment per package, versions, restore compatibility); `release.lock` pinning SDK, SEL, the app and backend versions; update and compatibility checks |
| E1 Desktop | `desktop-production.md`: the Electron shell on the local runtime (parked on `feature/desktop-app`), per-OS builds, signed installers |
| E2 Standalone | OCI images, Compose; TLS; logs, metrics, health; backup and restore |
| E3 Cluster | Helm; Workers as Deployments; shared storage; resource limits; upgrades |

### F. Qualification

Common logical checks, then each profile's: installation, security, performance, recovery.

- The 56 SEL gate items (`entelia-sel` `sel-target.md` §13), each marked **passed**, **excluded
  from this profile** (with the reason) or **outstanding**. An unsupported feature is never
  counted as passed; a profile exclusion is not an SEL criterion met.
- With and without an isolated Sandbox, on every supported OS.
- After a restore, earlier context and artifact references still resolve.
- A package update does not break existing executors or pending operations.
- A long workload measures the growth of Agent state, model requests, tool records and the whole
  journal (`entelia` `journal-storage.md`).
- Server: tenant isolation, Worker trust boundaries, TLS and access control, operational limits,
  backup, recovery and upgrade.
- Failure drills: Engine, Worker, backend and app killed mid-task.
- Exact versions pinned at release (SDK, SEL, app, backends).

The desktop profile may be released first, once A–D are complete and its own qualification passes.

## 4. Order of CI

Routine CI stays bounded (cost): SDK and SEL on Linux. The full Linux, macOS and Windows matrix
runs for platform-specific work and for release candidates. A cross-compile is not a test: path
semantics, process supervision, Sandbox attachment, installation and update are tested on each OS.

## 5. External prerequisites

Supplied by the user when their step needs them, never committed: an Apple Developer ID and a
Windows signing certificate (E1), Mac and Windows machines or runners (E1, F), real-service API
keys (C1, C4). None blocks A or B.

## 6. Decisions (2026-12-12)

1. **H_NR.** The Engine is not changed merely to simplify external effects. User approval is
   authorization; it does not enforce H_NR. A3 states the supported Worker and operating
   conditions (revoke and restore only after the old Worker is known to have stopped) and
   restricts execution paths that cannot meet SEL4. Uncertain outcomes are reported, and an
   uncertain non-repeatable effect is never repeated automatically. A committed result is not
   uncertain.
2. **Conversations.** One long-lived Agent executor per conversation (B0 lifecycles above).
3. **CI.** As in §4.
4. **MCP.** OAuth in the first release, with configured credentials, stdio and Streamable HTTP.
5. **S3.** Not shipped in the desktop distribution, but Workspace is validated on a filesystem and
   on S3 (MinIO). The same holds for Sandbox, Model, MCP and Auth: a profile never narrows SEL.
6. **Prerequisites.** As in §5.

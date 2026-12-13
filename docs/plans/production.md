# Entelia production plan

**Status:** approved 2026-12-12; restructured the same day into Phase I (the system, A–E) and
Phase II (packaging), at the user's direction. Decisions in §7.
Approval of this plan is not approval to release; a release needs the qualification results (Phase I gate, then the profile's)
and the user's explicit "release". Immediate priority: A (SEL construction and conformance);
applications and packaging stay parked until the Phase I gate.
**Standing contract (2026-12-13):** [`implementation-directive.md`](implementation-directive.md) — no
requirement weakened, no Formal change and no checker relaxed to make an implementation pass; evidence in
[`completion-matrix.md`](completion-matrix.md), distinguishing implemented, verified, qualified and released.

## 1. Goal

**A complete, production-grade Entelia system**: the Engine, the SDK, the Worker Package ecosystem,
the SEL programs, the General Agent and real backend integrations, qualified independently of any
user interface or packaging. Desktop apps, standalone distributions and Helm charts are ways of
delivering that system; they do not prove its quality and do not shape its architecture.

Two phases, each with an explicit completion gate:

- **Phase I — system production readiness** (A–E, §3): qualified with CLI clients, APIs,
  integration tests and the existing Console; no new user application is needed.
- **Phase II — product packaging and deployment** (§4), only after the Phase I gate:

| Profile | For | Plan |
|---|---|---|
| Desktop | one person, Linux, macOS and Windows | `desktop-production.md` |
| Standalone | an independent server: web UI, Compose, systemd | §4 |
| Cluster | organizations, many users: OCI images, Helm, Kubernetes | §4 |

If packaging a profile needs large changes to SEL's core programs, Phase I did not validate the
system's generality: the fix goes back to Phase I.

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

## 3. Phase I — system production readiness

Each step lands on the working branches in separate, reviewable commits with its tests and a
status update. A step starts only when the one before it is done and green.

### A. Program construction and conformance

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

### C. Backend integration

Each service is checked against real, independent backends, not only the desktop's:

| Step | Backends | Done when |
|---|---|---|
| C1 Model | Anthropic; OpenAI-compatible (vLLM, Ollama, hosted); shared inference | usage recorded, limits and errors mapped; real-service smoke tests (keys supplied outside the repository) |
| C2 Workspace | filesystem (local folder, PVC); S3-compatible | the same contract suite passes on a filesystem and on MinIO; path-escape suite on Linux, macOS, Windows; versions for transcripts and artifacts |
| C3 Sandbox | bubblewrap; container runtime; remote runtime (Kubernetes pod) | the Workspace scope seen in the runtime; refused cleanly without one; host only with approval |
| C4 MCP | stdio; Streamable HTTP; configured credentials; **OAuth** | a general mechanism, no predefined server integrations; OAuth consent through Interaction and tokens through Auth, never in Agent state or the journal |
| C5 Auth and policy | local identity; OIDC; external credential vault; scoped credentials (issuer, resource, scope, expiry); multi-user and tenant policy | one principal's capabilities never reach another's session; secret scan of states, journal and logs |

For every package, the integration tests demonstrate: one Worker running executors that chose
different backends; several Workers sharing one backend; a replaced Worker reaching the same
resource (stable external resource identity, the target kept in the executor); a new backend
added with no change to another package or the Agent; backend failures handled by the program's
construction (refused, uncertain, late), never by a silent fallback; physical backend access kept
apart from logical channel authority.

Each program is also qualified on: construction (handlers, transitions, control, invariants
explicit); observation (no dependence on unobserved external state); composition through
channels only; authority (dup, transfer, scope, provisioning); refused, uncertain and late
observations; recovery from committed state after a Worker replacement; and conformance (Formal
guarantees kept apart from external hypotheses).

### D. Package and system composition

The Worker Package installation and lifecycle are a system mechanism, not part of an installer:

| Function | Checked |
|---|---|
| Manifest and initialization descriptor | an independent package contract; a type created without its code (A4) |
| Artifacts | real wheels with native dependencies and a lockfile |
| Installation and hosting | each package in its own environment; a Worker runs only the packages selected |
| Discovery | real registry descriptions and operation schemas |
| Provisioning | executors created at run time only from an authorized registry |
| Replacement, upgrade | execution continues across a Worker replacement; an upgrade keeps the meaning of existing types and states and of pending operations |
| Uninstall, restore | an artifact still needed is never removed; a restore checks the package versions and resources it needs |

System composition (definitions, bootstrap from `M0`, dynamic provisioning) and **the User API**
(sessions, conversations and history, follow-ups, Stop, prompts and approvals, files, settings;
read from `U`'s committed data; streamed output marked as not committed; administration apart
from users) are completed here, without an application UI.

**Extensibility check:** an independent developer's package (for example PDF processing), built
with the SDK, installed on another system, hosted by its own Worker and composed into an
authorized registry, is discovered and used by the General Agent, with no change to Entelia or
SEL.

### E. System integration and qualification

A **reference deployment** without UI: Docker Compose or independent processes, with Workers on
more than one machine; no orchestration framework of its own. Independent infrastructure: an
inference API, MinIO, a filesystem, a container runtime, Keycloak (OIDC), MCP servers. Clients:
a test client, the CLI, the gateway, the Console.

Scenarios, each passed on several real backend combinations:

1. Build the standard system from a minimal `M0`.
2. Create a session through real user authentication.
3. The General Agent obtains its Workspace and Model.
4. It discovers Skills in the Workspace.
5. It calls an independently installed package's tool and a remote MCP tool.
6. It uses a Sandbox with a scoped Workspace.
7. It creates a subagent and delegates work.
8. Workers and backends are replaced or killed during execution.
9. Work resumes; uncertain external effects are handled correctly.
10. A long conversation keeps context bounded; the growth of Agent state, model requests, tool
    records and the journal is measured.
11. The supported contracts hold after a package update, an Engine restart and a restore.

Also: security and authority tests (tenant isolation, Worker trust boundaries, secrets never in
states, journal or logs), performance and operational limits, failure injection, backup.

**Phase I gate.** The 56 SEL gate items (`entelia-sel` `sel-target.md` §13) each marked
**passed** or **outstanding** (in Phase I nothing is excluded by a profile), the scenarios above
passing, the versions of SDK, SEL and backends pinned, the results reported to the user. The
system is production-ready only when the user accepts this gate.

## 4. Phase II — product packaging and deployment

Only after the Phase I gate. The same logical programs, package artifacts, service contracts and
construction mechanisms in every profile; packaging automates the configuration and deployment of
the qualified system, it does not build another one.

| Phase I | Phase II |
|---|---|
| Package installation contract | the installer includes the package installer |
| Backend integration | backend configuration per environment |
| System composition | the initial system definition supplied |
| User API | the shared UI (`ui/`) on it, in Electron and on the web |
| Worker lifecycle | the desktop supervisor, systemd, or Kubernetes |
| System recovery | backup and restore per environment |
| Functional qualification | the same checks repeated on the installed product |

- **Desktop**: Electron, bundled runtime, signed installers (`desktop-production.md`; the
  local runtime is parked on `feature/desktop-app`).
- **Standalone**: web UI, Compose, systemd; TLS; logs, metrics, health.
- **Cluster**: OCI images, Helm, Kubernetes; shared storage; resource limits; upgrades.

Each profile's qualification: installation, configuration, operation, update, recovery; every
SEL gate item marked passed, **excluded from this profile** (with the reason) or outstanding. A
profile exclusion is never counted as a criterion met. Desktop may be the first profile released.

## 5. Order of CI

Routine CI stays bounded (cost): SDK and SEL on Linux. The full Linux, macOS and Windows matrix
runs for platform-specific work and for release candidates. A cross-compile is not a test: path
semantics, process supervision, Sandbox attachment, installation and update are tested on each OS.

## 6. External prerequisites

Supplied by the user when their step needs them, never committed: an Apple Developer ID and a
Windows signing certificate (Phase II), Mac and Windows machines or runners (Phase II), real-service
API keys (C1, C4). None blocks A or B.

## 7. Decisions (2026-12-12)

1. **H_NR.** The Engine is not changed merely to simplify external effects. User approval is
   authorization; it does not enforce H_NR. A3 states the supported Worker and operating
   conditions (revoke and restore only after the old Worker is known to have stopped) and
   restricts execution paths that cannot meet SEL4. Uncertain outcomes are reported, and an
   uncertain non-repeatable effect is never repeated automatically. A committed result is not
   uncertain.
2. **Conversations.** One long-lived Agent executor per conversation (B0 lifecycles above).
3. **CI.** As in §5.
4. **MCP.** OAuth in the first release, with configured credentials, stdio and Streamable HTTP.
5. **S3.** Not shipped in the desktop distribution, but Workspace is validated on a filesystem and
   on S3 (MinIO). The same holds for Sandbox, Model, MCP and Auth: a profile never narrows SEL.
6. **Prerequisites.** As in §6.

# Entelia production plan

**Status:** approved 2026-12-12; restructured the same day into Phase I (the system, A–E) and
Phase II (packaging), at the user's direction. Decisions in §7.
Approval of this plan is not approval to release; a release needs the qualification results (Phase I gate, then the profile's)
and the user's explicit "release". Immediate priority: A (SEL construction and conformance);
applications and packaging stay parked until the Phase I gate.
**Standing contract (2026-12-13):** [`implementation-directive.md`](implementation-directive.md) — no
requirement weakened, no Formal change and no checker relaxed to make an implementation pass; evidence in
[`completion-matrix.md`](completion-matrix.md), distinguishing implemented, verified, qualified and released.
**Ecosystem roadmap (2026-12-16):** §8 — four goals, five milestones (Platform v0.1 apart from
Desktop v0.1), and the Formal, Engine, SDK, package, extensibility and scenario criteria added to
the gates.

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

## 8. Ecosystem roadmap (review of 2026-12-16)

The user's ecosystem review of 2026-12-16 extends this plan. Phase I and Phase II stay, refined by
the milestones below. SEL work continues; **SEL complete is not the ecosystem complete**: the SDK
and the Worker Package ecosystem are part of the SEL production gate.

**Four goals.**
1. **Execution platform:** any executor runs faithfully to Formal, efficiently and reliably.
2. **Standard Executor Library:** composing SEL alone gives a practical general-purpose AI Agent
   system.
3. **Executor ecosystem:** third parties develop, distribute and install executors independently,
   and connect them to running systems.
4. **Products:** users install the app or connect to a server, and use the whole system.

The target is a general backend for Codex-, Claude-Code- and ChatGPT-class services, not
compatibility with them.

**Invariants.**
- The Engine knows nothing of Agents, models, MCP, package management or user applications.
- A new executor needs no change to the Engine or to existing SEL packages.
- Package management and SEL are separate layers. Installing a package is distinct from making a
  logical executor and from granting it channels.

### 8.1 Milestones

| # | Milestone | Content | Gate |
|---|---|---|---|
| 1 | Core Production *(in progress)* | Formal, Engine, SDK, SEL correctness | G0–G3; SEL-01…04; SDK P0; integrated conformance |
| 2 | Agent Platform Production | every SEL service and the General Agent mature | G4–G7; real backends; reclamation; 72 h; security and operations; **the minimum package management needed to install, upgrade, restore and remove SEL packages safely** |
| 3 | Open Executor Platform | the package manager and developer toolkit | signed artifacts, catalog, installer, grants, updates, external-developer tests |
| 4 | End-user products | Desktop app, standalone server, CLI, web UI | install, configure, work, add packages, recover |
| 5 | Mature ecosystem | enterprise, multi-node HA, package distribution | community, cluster deployment, long-term compatibility |

Releases are kept apart: **Entelia Platform v0.1** is the single-host production backend
(Compose or systemd, several users, Worker pools and independent packages, restorable). **Entelia
Desktop v0.1** is the installed product that contains a qualified Platform. A UI never gates the
Platform's qualification. Multi-host replicated HA is a later goal: several Engines on one SQLite
file are not HA.

### 8.2 Criteria added

**Formal.**

| ID | Criterion |
|---|---|
| F-01 | traceability: every required contract linked Lean theorem → code → test |
| F-02 | a proof audit that also detects missing required theorems |
| F-03 | ≥ 100 000 Formal-derived execution vectors, checked against the Engine |
| F-04 | external-effect assumptions stated (what external systems cannot guarantee, and who is responsible) |
| F-05 | the SEL10 changes SEL-03 needs (`interaction-lifecycle.md` §5) |
| F-06 | version compatibility: what a Formal change means for the Engine, SDK and SEL |

**Engine.** The performance floor of the directive stays: median of 5 runs, at least
273 / 857 / 1 701 / 986 per second, p95 regression ≤ 20 %, no safety violation.

| ID | Criterion |
|---|---|
| ENG-01 | corruption of records, checkpoints, receipts, inputs and outputs detected; the store stops safely |
| ENG-02 | no committed data lost under a fault at every write and sync |
| ENG-03 | group commit consistent when several commits share one sync |
| ENG-04 | long-running journal: a correct base after forget; storage stabilizes |
| ENG-05 | executors of dead or unresponsive Workers reassigned safely |
| ENG-06 | performance regression gate (above) |
| ENG-07 | backup, restore, upgrade and rollback verified |
| ENG-08 | conformance: Formal oracle and differential tests |

**SDK.** Three APIs: the raw SDK (primitives), the declarative executor SDK, and an **application
client SDK** that hides `seq`, `generation` and lanes from applications.

| ID | Item | Priority |
|---|---|---|
| SDK-01 | purity and external-effect rules of handlers and transitions | P0 |
| SDK-02 | per-activation message, step, byte and time budgets | P0 |
| SDK-03 | a hung activation's Worker slot reclaimed | P0 |
| SDK-04 | state schema versions and compatibility | P0 |
| SDK-05 | retry-later, transient failure and permanent refusal distinguished | P0 |
| SDK-06 | no private API used by SEL | P1 |
| SDK-07 | an executor test driver | P1 |
| SDK-08 | metrics, logging, distributed tracing | P1 |
| SDK-09 | a stable application client SDK | P0 |
| SDK-10 | performance per abstraction layer; initial target: the declarative SDK within 10 % of direct C9 programs on representative workloads | P1 |
| SDK-11 | an executor development and packaging CLI | P1 |

SDK gate:
- every SEL executor written on the public SDK only;
- no new executor needs its own dispatcher or workflow runtime;
- raw and declarative programs proven equal by differential tests;
- no developer-written recovery loop;
- one faulty executor never blocks the others for good;
- executors unit-tested without an Engine, and integration-tested on a real one;
- performance measurable for small and large state, parallel calls and many messages.

**SEL packages.** Each of the nine packages is qualified against its own list in the review of
2026-12-16 (Core, Session, General Agent, Model, Workspace, Sandbox, MCP, Auth, Interaction):
behaviour, security and recovery, with real backends. Points carried here:
- the General Agent stays logically pure: every model call, file access, shell command and
  external call goes through a service executor;
- re-calling a model is a policy distinct from logical recovery (results and costs differ);
- MCP is never claimed exactly-once;
- the Workspace needs diffs and conflict handling for files changed outside;
- the Sandbox never falls back to host execution without approval, and says so when isolation is
  unavailable (desktop without bubblewrap);
- secrets are never in committed state, the journal or logs.

**Packages.**

| ID | Requirement | State (2026-12-16) |
|---|---|---|
| PKG-01 | manifest and descriptor | built |
| PKG-02 | metadata-only discovery | built |
| PKG-03 | an independent Worker environment | demonstrated |
| PKG-04 | reproducible artifact builds | built |
| PKG-05 | a platform installer (not SEL scripts) | open |
| PKG-06 | a signed offline bundle (`.entpkg`) | open |
| PKG-07 | a persistent catalog and store | partial |
| PKG-08 | dependencies and versions | partial |
| PKG-09 | permission isolation, automated | partial |
| PKG-10 | safe live upgrade | partial |
| PKG-11 | state migration | open |
| PKG-12 | uninstall and artifact retention | partial |
| PKG-13 | the packages a restore point needs, restored | partial |
| PKG-14 | developer CLI and test kit | partial |
| PKG-15 | private and public distribution | open |

Findings to verify:
- **Version switch races.** Today the Worker polls the lock and exits on a mismatch. Still to
  check:
  - a lock change while an old Worker runs;
  - a new Worker acquiring at the same time;
  - a switch racing a restore;
  - an unsettled external effect of the old version;
  - nodes seeing the lock at different times.
- **Uninstall safety.** After withdrawal, no creation path may remain: no delayed provisioning
  request, no stale metadata, no restored older generation.
- **Trust and isolation.** Manifest permissions are a request, not a sandbox. Isolation needs:
  - a limited Engine credential;
  - OS process isolation;
  - network policy;
  - per-secret access;
  - CPU and memory limits;
  - artifact signatures and supply-chain checks.
- The generic installer and Worker supervisor move out of SEL (`scripts/artifacts.py`,
  `scripts/packages.py`, `entelia_std/lock.py`) into a platform tool. SEL keeps its logical
  composition policy.

**Extensibility.** `acme/pdf` alone does not pass these.

| ID | Test | Passes when |
|---|---|---|
| EXT-01 | third-party tool executor | installed independently, called by the Agent |
| EXT-02 | third-party stateful executor | resumes from its state after a Worker change |
| EXT-03 | custom Agent | an Agent other than the General Agent works |
| EXT-04 | package composition | several independently made executors used together |
| EXT-05 | dependency conflict | packages with different library versions run at once |
| EXT-06 | package upgrade | a safe switch to a compatible version |
| EXT-07 | package restore | a retained restore point gets the artifacts it needs |
| EXT-08 | malicious package | no access to the system or to other users' data |
| EXT-09 | clean developer environment | developed and distributed without an Entelia source checkout |
| EXT-10 | cross-deployment | one package used on the desktop and on a server |

Examples to build: a simple tool, a long-lived stateful executor, a composite workflow executor,
an alternative Agent, and an external-system integration.

**Product scenarios.** These are acceptance runs. Platform failures are measured apart from model
errors.

| | Scenario | Includes |
|---|---|---|
| A | coding agent: explore, analyse, edit, test, fix, submit a diff | Worker and app killed mid-task, then resumed |
| B | research agent: parallel tools, subagents, synthesis, report and artifacts | partial external failures and timeouts |
| C | general assistant: long conversation, compaction, files, approval, follow-up | reconnecting from desktop, web and CLI to one session |
| D | workflow agent: external request, approval, external effect, check, follow-up | the response lost right after the external success |
| E | custom executor: written, installed, registered, discovered, called, upgraded | no change to the Engine or SEL |

**Quantitative, added to G5.**
- 10 000 sessions accumulated.
- Once the load is steady, none of these grows without bound:
  - resident memory;
  - durable executor state;
  - completed request records;
  - Tool records;
  - channels and endpoints;
  - Worker processes;
  - open file descriptors;
  - journal data outside the retention window.
- Unresolved responsibilities stay until resolved; only reclaimable records are reclaimed.
- An RPO of 15 minutes applies to disaster recovery only. A process crash loses no committed data.

**Console and app.**
- The app is for users: conversations, tasks, files and diffs, tool status, approvals, model
  settings, packages, reconnecting.
- The Console is for developers and operators. It must show at once:
  - why a task waits;
  - unsettled intents;
  - uncertain effects;
  - which Worker holds which right;
  - which package versions run, and which can no longer run;
  - why the journal grows;
  - which restore points remain.

### 8.3 Workstreams

| Priority | Workstream | Work |
|---|---|---|
| P0 | Formal | review and prove the contracts SEL-03 revision 2 needs |
| P0 | Engine | finish G1 qualification; automate performance |
| P0 | Conformance | independent checkers, Formal vectors, mutation tests |
| P0 | SEL | finish SEL-01…04; integrate the latest branches |
| P0 | SDK | activation budgets, hang recovery, retry semantics |
| P0 | Package lifecycle | safe version switch, uninstall, restore |
| P1 | SEL | shared-service reclamation; all nine packages qualified |
| P1 | SDK | public API and developer toolkit |
| P1 | Package platform | installer, catalog, bundle, trust |
| P1 | App client | a stable session client and lifecycle API |
| P1 | Operations | Console, backup, metrics, logs, monitoring |
| P2 | Product | Desktop and standalone server |
| P2 | Ecosystem | external executor examples, documentation, distribution |
| P3 | Enterprise | multi-node HA, Kubernetes |

### 8.4 SEL directive (verbatim, 2026-12-16)

> **Objective.** Complete SEL as a general-purpose, composable and fault-tolerant execution
> library, capable of supporting production-grade coding agents, general assistants,
> long-running workflows and third-party integrations. SEL must remain a collection of ordinary
> Executor Programs built on the public Entelia SDK, not an additional execution framework.
>
> **Mandatory requirements.**
> 1. Complete SEL-01 through SEL-04 without weakening Formal or conformance requirements.
> 2. Qualify every standard Executor and every supported backend against explicit behavioral,
>    security and recovery contracts.
> 3. Ensure that the General Agent remains logically pure and performs external effects
>    exclusively through authorized service Executors.
> 4. Resolve SDK limitations in the generic SDK rather than bypassing them with SEL-specific
>    execution machinery.
> 5. Make all standard and third-party Executor Packages independently buildable, installable,
>    executable, upgradable and recoverable.
> 6. Separate physical package installation from logical provisioning, registration and
>    capability assignment.
> 7. Ensure that no new Executor requires modifications to the Engine, the General Agent or
>    unrelated SEL packages.
> 8. Complete package compatibility, runtime isolation, artifact verification, retention and
>    restore procedures.
> 9. Provide a stable User API and client SDK through which desktop, web, CLI and external
>    applications can use the same logical system.
> 10. Demonstrate bounded resource consumption, deterministic contract enforcement and safe
>     execution recovery under sustained workloads and fault injection.
>
> **Production acceptance.** No release-blocking correctness or security defects may remain. All
> required Formal contracts, integration tests, independent checkers, mutation tests,
> real-backend qualification, package lifecycle tests and operational recovery tests must pass.
> A third-party developer must be able to develop and distribute a new Executor using only the
> published SDK, package contract and documentation. Desktop and server applications must use
> the same qualified Engine, SDK, SEL packages and User API, differing only in physical
> deployment and authorized configuration.

### 8.5 Decisions on the four proposals (2026-12-16)

- **SEL-03 revision 2:** approved.
  - R1–R8, and the direction of the Formal changes in §5. Those changes must preserve legitimate
    reclamation and the meaning of committed observation, never merely weaken proofs.
  - `settled_prompts` is configurable, default 64. The limit never removes an unresolved prompt or
    an unread response.
  - Added tests:
    - I-12: a resolution committed but not yet delivered survives the service ending, a Worker
      failure, a release of the Tool call and the channel's return; it is never shown `withdrawn`;
    - I-13: the asking Agent stopped or closed withdraws its prompts;
    - I-14: `MirrorMonotone` and `RemovedStaysRemoved` hold within one history, apart from a
      restore; a delegate's response records the delegate's identity.
  - SEL-03 is complete when I-01…I-14 pass.
- **SEL-04:** the direction of X1–X6 is approved, including: an `uncertain` answer rather than a
  result reused from an abandoned history; `nonrepeatable` Tool pools on a single host in the
  first release. **Revision 2 before implementation**, which must have:
  - a canonical, namespaced call identity;
  - an atomic durable reservation;
  - fail-closed on a missing, stale or damaged ledger;
  - no abandoned effect inferred from a missing record;
  - resolution by exact call identity, with durable authorization and evidence;
  - no unsafe retry while an earlier invocation may complete;
  - effects fenced during restore and reconciliation;
  - effect-class coverage, ledger retention and DR stated;
  - tests EF-01…EF-11.
- **Package switch:** C1, C3 and C6 approved in principle. C2, C4 and C5 to be revised:
  - a recoverable switch lifecycle;
  - no uninstall race through a direct or delayed spawn;
  - no execution under the wrong version during restore reconciliation.

  E-10 is approved for a separate branch, with these conditions:
  - checked in store transactions;
  - right provenance kept;
  - disabling a credential and revoking its rights atomic;
  - shared by every Engine, and kept across restarts;
  - never revived by a restore;
  - every credential operation defined;
  - SDK, OpenAPI, CLI, Admin and checker updated.

  The package lifecycle gate stays closed until C4 and C5 are revised. No package semantics in
  the Engine.
- **SDK P0:**
  - process-isolated, reusable Worker slots by default in production;
  - the review's budget table as configurable defaults, with scheduling budgets distinct from
    external deadlines, and intake, decoding and fragment costs bounded too;
  - every production program declares a failure contract; refusal transitions stay legal C9
    transitions, and no `FAILED` state is imposed;
  - failure counts in memory, with no global retry limit claimed;
  - no Engine hold;
  - a zombie-cap exit only for supervised standalone Workers;
  - a transient failure never becomes a refusal by elapsed time;
  - `stall_ms`, with `activation_limit_ms` kept as an alias;
  - the external-effect rules settled (SDK-01);
  - raw, C9, declarative, thread and process benchmarked: throughput, p50/p95 and RSS, as a gate
    separate from the Engine floors.
- **Release:** G1 continues; Engine `develop` stays frozen; SDK P0 and E-10 on their own
  branches; no Engine or SEL tag before the gates pass.

### 8.6 Decisions of 2026-12-16 (second round)

Proceed with implementation. The conditions below go into the specs, the code and independent
acceptance tests, with no further full proposal cycle.

- **SEL-04 revision 2:** X1–X7 approved, together with the effect-class table, the 64 KiB result
  body, 90-day audit retention (configurable) and per-Tool call deadlines. The defaults are:
  - an unspecified effect class is `nonrepeatable`;
  - an unavailable ledger fails closed;
  - no multi-host `nonrepeatable` in the first release;
  - no automatic reuse of an abandoned result.

  Required:
  - **Remote effects.** A dead Worker, an expired client timeout or a `failed` row is no proof
    that a remote effect cannot still complete. `not_happened` needs backend evidence: an
    authoritative check by the service, or, for local process effects, the whole process tree
    gone and the external resource checked. Separate the client wait limit from the point after
    which the external operation can no longer complete.
  - **Ledger completeness.** The committed watermark cannot detect a lost uncommitted reservation
    (reserved, invoked, crashed, then the ledger restored to the watermark), nor a loss caused by
    a rollback. Fail closed whenever completeness cannot be established. Backup sets are taken
    with effects stopped and record a consistent Engine and ledger recovery range. With an
    unconfirmed gap, consider effects that a restore removed too. A new empty ledger does not
    restore safety by itself.
  - **Resolution across two stores.** One authoritative decision point; the other side updated
    by a durable outbox, idempotently per resolution id, and reconciled after a failure. No
    dangerous retry until the resolution is settled.
  - **Provenance.** Intent, effect and result provenance reported separately: an intent can
    remain while its result commit is rolled back.
  - **Retention.** A call identity stays while it can become executable again: through a
    supported restore point, or a live executor's retry path. 90 days alone never removes one.
  - **Classes in the ledger.** Per class:
    - `nonrepeatable`: at most one invocation per identity;
    - `deduplicated`: repeats only within the verified service contract and its TTL;
    - `idempotent`: repeats allowed, every attempt recorded with its provenance;
    - `read`: no external change.

    The ledger records attempts apart from the `UNIQUE(call_id)` reservation.
  - **Retained result bodies** are restricted operational data, under a retention and privacy
    policy, and can be disabled per package.
- **Package switch revision 2:** C2, C4 and C5 approved, with these conditions.
  - **C2:**
    - the new credential is issued or handed to Workers only after `fencing` completes;
    - concurrent switches are excluded, with a generation check;
    - a switch completes even when no executor of the new version exists;
    - it resumes even when Core's own Workers (the Configurator's) are replaced mid-switch.
  - **C4:**
    - uninstall does not end executors; `unhostable` executors and their tasks are shown in the
      Console and package tool before removal;
    - purge requires: unreferenced by current executors and supported restore points; not needed
      by retained backups; a quiesced boundary in which no new credential can be added;
    - the quiesced boundary is verified, including the unrestricted `worker_token_file` path.
  - **C5:** a logical restore is distinct from disaster recovery, in which the store, its
    credential table included, returns to a backup. Disaster recovery needs a recovery bootstrap
    that keeps old tokens from becoming valid again.
- **C3: Option A.**
  - Each Provider gets a dedicated administrative capability at creation. Withdraw and allow are
    committed Provider state, accepted only through it, and refused on a service channel.
  - The policy is versioned, with acknowledgements.
  - Dynamically created Providers inherit the current policy.
  - The capability and the policy come back together with a restore.
  - A withdrawal is complete when every managed Provider has acknowledged it. A provisioning
    admitted before that is handled as `unhostable` (C4).
  - No Configurator query on every provisioning.
- **E-10:** continue on its branch, with criteria E10-01…E10-10:
  - disabling a credential and revoking its rights atomic;
  - every race of commit, acquire and renew against disable;
  - one policy seen by every Engine;
  - kept across restarts;
  - never revived by a restore;
  - no other credential can use a right;
  - a name or token hash never reused;
  - no bypass through the unrestricted legacy token;
  - the initial migration;
  - no reuse of an old credential after disaster recovery.

  The Engine stays package-agnostic.
- **G1:** the ENG-03 and E-08 results are accepted.
  - The current measuring machine is the benchmark reference environment. Release candidates are
    re-measured on it with other work stopped. The floors are never lowered for variance.
    `scripts/perf-check.sh` is a required release-qualification step.
  - The remaining store items are to be confirmed: receipt, input/output and WAL corruption, and
    power loss.
  - E-01's status is to be updated (`expected_generation` is required by the API).
- **Engine `develop`:**
  - After the G1 review, the freeze ends: keep the current `develop` commit (`72f87bd`) as a
    reproducible reference point, merge G1, then rebase E-10 and SDK P0 onto it and test them
    in full. Integrated Engine, SDK and SEL qualification follows; a stable tag comes only after
    it.
  - Merging into `develop` is separate from approving a release.

# Entelia Production — Implementation Directive

**Status:** given by the user 2026-12-13 as the standing development contract, applied together
with [`production.md`](production.md) (the master roadmap). Where they differ, the stricter one
applies. Evidence is kept in [`completion-matrix.md`](completion-matrix.md).

**Goal.** Complete, validate, and qualify a production-grade Entelia system, faithful to its formal
distributed state machine model, with generalized SEL programs, independent Worker Packages, and
real backend integrations. Only then package and qualify it for desktop and server deployments.

## 1. Objective

Complete Entelia as a production-grade distributed execution platform and a generalized SEL Agent
System. The primary deliverable is the complete, independently qualified system, not a desktop
application, a Helm chart, or a demonstration. Follow `production.md` as the master roadmap.
Complete Phase I before beginning Phase II.

## 2. Non-negotiable architectural principles

- Preserve Entelia's formal execution model and its physical and logical boundaries: Engine and
  Worker are physical entities; Executor and Channel are logical entities.
- Construct every Program according to Core C9: initial states, control, durable data, admission,
  handlers, transitions, rest conditions, invariants, and refinement.
- Handlers represent admitted observations. Transitions construct legal execution fragments.
  Neither may assume unobserved remote state.
- Treat external requests, observations, effects, failures and recovery as explicit parts of the
  construction.
- Use subgraphs, keyed machines and fragments where warranted by the actual state structure.
- Keep the General Agent pure. All external interaction takes place through authorized services.
- Improve the SDK when concrete Program constructions expose missing expressiveness. Do not work
  around its limitations by introducing another dispatcher, actor framework or workflow runtime.
- Keep SEL-specific semantics out of the generic SDK and Engine.
- Do not introduce centralized backend managers, global logical service registries or
  deployment-specific executor types.
- **Do not silently weaken a requirement, change Formal, or relax a checker to make an
  implementation pass.** The implementation must follow the construction, not the construction
  retroactively follow the implementation.

## 3. Phase I — System production readiness

### A. Close the construction and conformance review

Review the existing SDK and every reconstructed SEL Program. Confirm that the declared graphs,
admission conditions, invariants, observation contracts and ending conditions describe the actual
implementation. Resolve the outstanding review findings:

- Preserve Tool record monotonicity under the current SEL4 contract. Closing a channel does not
  authorize record deletion under the existing specification.
- Distinguish rule-level SDK enforcement from history-checker reachability and external
  implementation hypotheses.
- Validate capability provenance, endpoint ownership, Session membership and confinement.
- Verify scoped Worker credentials and the separation of Worker, user and administrator privileges.
- Document and test the remaining H_NR limitations, including process suspension, lease
  expiration, network interruption, revoke and restore.

Do not claim unconditional safety where the guarantee depends on an external hypothesis. Restrict
unsupported execution paths.

### B. Complete and correct the General Agent

Use the implemented General Agent as the starting point, not as a completed production deliverable.

**Initialization.** Every General Agent, including a subagent, must obtain an authorized Workspace
before becoming ready. Represent capability acquisition and acceptance in the initialization graph.
Require Registry, Workspace, Model and the necessary discovery observations before inference. Do
not make Workspace optional merely to simplify delegation.

**Context and Skills.** Keep conversation state bounded. Archive complete transcript events before
discarding them. Use immutable or versioned artifact identities that remain correct across Worker
replacement and Engine restore. Never overwrite a previous execution's transcript because a
sequence number was reused after restore. Bound the complete Model request, including system
instructions, skills, tool schemas, summary, recent messages and reserved output capacity. Bound
pending messages, results, summaries, outstanding operations and unresolved uncertainty records.
Define explicit backpressure and archive-failure behavior. Discover Skills through Workspace, expose
metadata progressively, and load selected instructions and resources when needed. Support
pagination or search rather than silently ignoring installed Skills.

**Discovery and invocation.** Discover native, third-party and MCP tools from their declared
descriptions and actual schemas. Support rediscovery during a long-lived conversation. Validate
tool identifiers, schema compatibility, response contracts and request grounding. Support multiple
outstanding calls and arbitrary reply order. Distinguish refused, pending, invalid, cancelled and
uncertain outcomes. Never automatically repeat an uncertain non-repeatable effect, including
through an alias or a new request key.

**Conversations and delegation.** Keep one long-lived Agent per conversation. Distinguish Stop
task, Close conversation, End session, Worker replacement and application shutdown. Do not confuse
stopping local work with cancelling an external effect. Preserve late results and report late
uncertainty to the user. Give subagents genuinely narrowed authority; filtering the Model's tool
catalog alone is not capability confinement. Define resource and authority cleanup for successful,
failed, interrupted and partially initialized subagents. Provide explicit limits for inference
steps, tool calls, concurrency, context, resource usage and delegation depth.

**Verification.** Test the construction at every relevant commit boundary, including repeated
computation, replacement Workers, arbitrary observation order, failed initialization, Stop, Close
and uncertain results. Run the planned long-conversation test of at least 200 turns. Measure the
complete durable state and request sizes, not only the Agent's recent event window.

### C. Complete generalized backend integration

Replace reference implementations with actual independent backend implementations. Do not redesign
the Agent or unrelated Programs to accommodate a particular backend.

- **Model:** real Anthropic and OpenAI-compatible services; multiple inference targets in one
  Worker; model capabilities, context limits, usage, costs, rate limits and malformed responses.
- **Workspace:** local filesystem and S3-compatible storage, tested with MinIO; stable resource
  identity, scoped access, durable writes and immutable or versioned artifacts; secure path
  handling and protection against path escapes and filesystem races; backend-specific scoped
  attachment to Sandbox.
- **Sandbox:** local execution explicitly distinguished from isolated execution; Bubblewrap,
  container runtime and independent remote runtime; persistent runtime identity, provisioning,
  attachment, execution, cancellation, observation, recovery and disposal; real shared Workspace
  access; no silent fallback to host execution.
- **MCP:** general stdio and Streamable HTTP support; protocol negotiation, dynamic tool discovery,
  schema handling and structured results; configured credentials and OAuth; reconnection, session
  lifecycle and explicit support boundaries for resources and prompts; effect classes grounded in
  actual backend contracts, not assumed from the presence of an idempotency key.
- **Auth:** local identity and external OIDC; external policy and credential services; multiple
  trust domains and tenant policies; issuer, principal, resource, audience, scope and expiry
  validation; no raw secrets in committed state, messages, journal, transcript or logs.

For every applicable backend, demonstrate: (1) multiple targets served by one Worker; (2) one
external resource shared by multiple Workers; (3) independent deployment and replacement of Workers
and backends; (4) stable resource identity across Worker replacement; (5) authorized dynamic
provisioning; (6) correct failure and effect recovery; (7) no silent fallback; (8) no changes to
unrelated Program implementations or Engine semantics when adding an adapter.

### D. Complete the Worker Package ecosystem and system composition

Worker Packages are independent physical software distribution units, not logical Executors.
Complete: package manifests and public initialization contracts; metadata-only provisioning; actual
package artifacts with locked dependencies and isolated installation environments; generic
installation, hosting, versioning and compatibility checks; artifact retention, upgrades,
uninstall and restore compatibility; scoped Worker credentials and secure secret distribution.

Physical package installation must not implicitly create Executors or register logical services.
Logical composition must use ordinary authorized provisioning and Registry operations.

Demonstrate a separately developed third-party package being built, installed on another machine,
hosted by an independent Worker, composed into an authorized Registry, discovered and invoked by
the General Agent without modifying Entelia or SEL.

Complete system definitions, bootstrap from minimal M0 and the User API, independently of any UI.
The User API must expose committed conversation history, task status, interaction, Stop, files,
artifacts and configuration without introducing a second authoritative application state machine.

### E. Qualify the complete system

Build a UI-independent reference deployment using ordinary processes and infrastructure, with
actual independent services and Workers running on multiple machines. Exercise complete scenarios
covering: authenticated Session creation and tenant isolation; General Agent initialization and
persistent conversations; Skills, native tools, third-party packages and remote MCP; scoped
Workspace and isolated Sandbox execution; subagent provisioning and delegation; concurrent requests
and arbitrary observation order; Worker, Engine and backend failures; network partitions and lease
expiration; uncertain external effects; long-running workloads; package upgrades and replacement;
backup and restore, including external artifact consistency.

Define measurable operational limits before qualification. Measure Agent state, Model requests,
Tool records, User Session records, physical journal growth, replay time, recovery time, memory and
resource usage. Implement lossless physical journal optimization only where measurements justify
it; keep logical journal semantics unchanged. Test authorization failures, malformed messages,
invalid observations and unsupported configurations as seriously as successful execution.

### F. Production hardening: history, lifecycle and scalability

Added 2026-12-14 from the user's review. Complete it before the Phase I gate is accepted.

**Four concerns, kept apart.** No central logical History Manager. The Engine keeps treating
Program data as opaque bytes.

1. *Program working state* (Program, SDK). Audit every standard Program and every growing
   collection. For each, state its purpose, growth bound, retention obligation, reclamation
   condition and recovery behavior.
   - Completed requests, closed sessions, dead capability bindings, settled runs and past
     observations do not accumulate without an explicit contract.
   - Reclamation is ordinary construction: the Program's own handlers and transitions.
   - Pending requests, held authority and unsettled external effects are never removed because
     they are old.
2. *Protocol records* (SEL contract): results, retries, uncertainty, release.
3. *Physical journal encoding* (Store): lossless. Content-defined chunking and deduplication
   exist; block compression comes next, chosen by measurement. Binary delta only if measured
   necessary.
4. *History retention and archival* (Engine, operations). Retention cuts a consistent global
   prefix, never one executor's journal.
   - Moving old segments to an immutable archive that still serves the logical history is a
     change of physical representation.
   - Deleting history so a prefix can no longer be restored changes the restore contract
     (I0′). It needs its own specification and approval.
   - Through any of this, receipts, generations, issued right identities, pending inputs,
     external artifacts and package versions keep their meaning. `outcome()` never reports
     `rolled_back` for an archived record.

**Engine.**
- Replay in bounded batches (records and bytes) under one consistent read, not the whole range
  in memory.
- Checkpoints built from a read snapshot, then compressed and checked, and installed in a short
  transaction that checks generation and prefix. Maintenance is scheduled with backoff.
- Measure the chunk store's I/O: SQL operations per commit, encode and decode time, cache hits,
  WAL growth, writer wait, page amplification.
- A lifecycle for every table: record, receipt, checkpoint, input, output, exposure, chunk.

**SEL defects found by the review.**
- P0: Sandbox write-back must use conditional operations (write and delete only if the stored
  version is the expected one). A backend that cannot do this does not claim concurrent
  write-back.
- P0: Sandbox run identity must not rest on a PID alone: add host or boot identity and the
  process start time, or the backend's own handle.
- P0: Session end distinguishes cleanup settled, refused, uncertain and cleanup required. It never
  reports ok for a refused or uncertain dispose.
- P1: the Sandbox's `seen` and `lost` lists are bounded and keyed by (channel, key).
- P1: stream events carry a monotonic sequence; an old cursor gets an explicit gap; a delta does
  not decode the whole Session state.
- P1: separate a Tool program's exceptions from backend unavailability: diagnose, back off and
  isolate, and never leave one executor blocked forever.
- P1: lock compatibility checks nested constraints, enums and ranges. Uninstall counts executors
  from the Engine, not from the caller.

**Measure before redesigning.**
- Metrics:
  - Engine commit latency (p50, p95, p99);
  - acquire latency and contention;
  - writer wait and bytes per record;
  - State size and mailbox size;
  - activation duration, retries, CPU and RSS;
  - backend latency;
  - active and archived bytes, replay time;
  - checkpoint, garbage-collection and archive cost.
- SQLite stays until measurements show its limit.

**Qualification at scale.**
- Workloads, mostly deterministic (scripted Model), apart from real-backend runs:
  - 10,000 turns for one Agent;
  - 1,000 sessions created, used and ended;
  - 100 concurrent sessions;
  - 1,000,000 journal records with checkpoint, archive and restore;
  - a 24-hour soak with Worker and backend failures.
- The pass line: once work is done and the retention period has passed, working state and
  active storage converge to their configured bounds.

## 4. Phase I completion gate

Phase I is complete only when: every required SEL completion criterion has been satisfied within
its explicitly stated contract; no known release-blocking correctness or security defect remains;
the generalized backend tests pass against actual implementations; independent Worker Package
installation and extension have been demonstrated; distributed integration, failure, recovery,
upgrade and security tests pass; long-running workloads remain within documented operational
bounds; supported external hypotheses and operational restrictions are explicit and tested where
possible; unsupported behavior is refused rather than silently accepted; exact component versions,
package artifacts and test configurations are recorded.

A passing test suite alone is not proof of production readiness. Present the qualification
evidence for explicit approval before beginning Phase II.

## 5. Phase II — Packaging and deployment

Only after Phase I qualification: build the shared user-facing application against the completed
User API; package the system into desktop distributions for Linux, macOS and Windows; provide
standalone server distributions; provide OCI images and Helm charts for Kubernetes; qualify
installation, configuration, security, operation, upgrades and recovery for each profile. Reuse
the same qualified Engine, SDK, Worker Packages, SEL Programs and logical contracts. Desktop and
server differences belong in deployment, configuration, infrastructure and backend selection. If
packaging exposes a missing system capability, resolve it in the common system rather than
introducing a deployment-specific workaround. Release requires explicit authorization.

## 6. Development discipline

For each milestone: (1) read the relevant Formal contracts, SDK specification and existing
implementation; (2) define the construction and acceptance conditions before implementing; (3)
implement the smallest coherent solution; (4) add positive, negative, recovery and integration
tests; (5) run the relevant suites and inspect failures; (6) review the implementation against the
original requirements; (7) update the specifications and status documents accurately; (8) commit
and push a coherent, independently reviewable change.

Do not stop after merely writing a plan or passing a narrow unit test. Do not repeatedly ask for
approval on routine implementation decisions; continue autonomously within the approved
architecture and requirements. Request a decision only when a material architectural change,
formal contract change, security trade-off, external prerequisite or explicit qualification gate
requires it. Never claim a milestone is complete while silently moving its acceptance conditions
to a later milestone.

## 7. Reporting

Maintain one authoritative production roadmap (`production.md`) and an evidence-backed completion
matrix (`completion-matrix.md`). Report what is implemented, what has actually been tested, which
contracts are enforced, which guarantees depend on trusted assumptions or external hypotheses,
which requirements remain outstanding, exact commit references and test results, and the next
unfinished milestone. Distinguish **implemented**, **verified**, **qualified** and **released**.

**Order from the current state:** A–B review closure → C real backend integration → D Worker
Packages and system composition → E system qualification → Phase I gate (evidence, approval) →
Phase II profiles → release (explicit approval).

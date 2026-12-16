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

### F. Production readiness: history lifecycle, scalability and code quality

The user's directive, 2026-12-14, from a review of entelia 07d286b and entelia-sel 79f2b4a. It is
part of Phase I. The amended goal: *Complete a formally faithful, extensible, bounded-resource,
recoverable and production-grade Entelia system, with independently deployable Worker Packages,
real backend integrations, durable history lifecycle management and verified operational
scalability. Package it for desktop and server only after system qualification.*

The existing functional integration results are not sufficient to pass Phase I. Production requires
bounded live state, manageable persistent history, predictable recovery costs, robust backend
concurrency, and maintainable implementations.

#### F.1 History lifecycle is mandatory

Treat the following as distinct contracts: Program working state; logical request and effect
records; physical journal encoding; journal archival and retention; external artifact lifecycle.
Complete all five before the system-production gate.

*Engine and Store.*
- Implement a bounded-memory, paginated or streaming journal reader. Replay, verification, export
  and archival must not load the entire journal into memory.
- Complete and qualify the lossless chunk-deduplication branch. Measure compression and binary
  deltas before adding further encoding complexity.
- Implement journal segmentation, verified immutable archives, checkpoint management, archive
  manifests, checksums and crash-safe garbage collection. Support local archives and independent
  archival storage without introducing SEL-specific semantics into the Engine.
- Initially preserve the complete logical history through lossless archival.
- Design a separate bounded-retention contract for permanent prefix removal. It specifies the
  earliest supported restore point and the behavior of older journal queries, receipts and input
  statuses. Do not change the existing Formal restore contract without approval.
- Never renumber identities or reuse issued right identifiers when compacting history. Preserve
  generation semantics, restore behavior, commit outcome resolution, live references and external
  artifact compatibility.

*Program state lifecycle.*
- Audit every standard Program for unbounded state: Session Provider sessions, User Session
  requests and conversations, Tool records and release bounds, Workspace scopes, Auth bindings,
  Sandbox runs, Registry records and Configurator history (entelia-sel
  docs/plans/state-lifecycle.md).
- Define explicit release, archival, compaction and termination rules. Do not implement generic
  deletion of Program fields in the Engine or SDK.
- Complete T0′ formal integration. Resolve I0′ ingress retention with explicit client retry and
  acknowledgment semantics. Ensure a released or expired request cannot silently execute again.
- Complete legal Session and service ending, capability return, channel closure and runtime
  disposal.

*Artifact lifecycle.*
- Retain every artifact and package version required by the supported restore horizon.
- Archive before discarding authoritative working data.
- Coordinate artifact garbage collection with live references, retained history, backups and
  restore points.
- Never assume Engine restore rolls back external effects or external storage.

#### F.2 Correct the implementation findings

Each fix needs negative, concurrency, failure-injection and recovery tests. Status as of this
writing (updated 2026-12-14; "built" items verified at entelia-sel 16d58d7 by the full suite and both reference deployments):

| # | Finding | Status |
|---|---|---|
| 1 | Sandbox write-back check-then-write race: use a real conditional update | built: conditional writes (filesystem under the writers' lock, S3 `If-Match`/`If-None-Match`); MinIO ignores conditional DELETE, so deletes on such a target are reported `not_deleted`, never done blind. Race test on both |
| 2 | Sandbox liveness and cancellation rest on a reusable PID: use stable execution identity per driver | built: boot id plus process start time (local, bwrap), start time inside the container; a reused PID is never taken for the run (test). Also found by the reference run: a container left by an earlier deployment for the same runtime id was adopted; containers are now named by their home's creation mark and removed with their deployment |
| 3 | Stale Workers acting on external resources outside the activation contract; remaining H_NR assumptions | built: the activation is checked again right before a Sandbox process starts (every driver, synchronous and asynchronous) and before its write-back (50ef492). Fault injection: a Worker paused (SIGSTOP) between its check and the start, its lease expired, a replacement answering uncertain, then resumed: it starts nothing and writes nothing, the oracle finds the history conforming; without the new check the resumed Worker started the command (test_a_paused_worker_resumed_after_its_lease_starts_nothing_and_writes_nothing). The remaining window (last check to process start or conditional write, bounded by the lease against clock rates) is in conformance.md H_NR; exactly-once not claimed. Network partition (SEL 8f0f9b2): the Sandbox Worker cut off from the Engine by a proxy that passes nothing; it assumes the right lost after a whole lease, starts nothing, writes nothing, commits nothing stale once healed (test_a_partitioned_worker_healed_after_its_lease_starts_nothing_and_writes_nothing) |
| 4 | Gateway streaming ids: a monotonic sequence apart from buffer positions; explicit gap and reconnect | built: per-session sequence, `gap` event naming the missing range; the session's existence read at most every 5 s |
| 5 | User Session termination and settled-record retention; no live executor kept forever | partial: session end reports each cleanup (`cleanup_required`) and re-asks only refused ones; settled-record release by I0′: built (entelia-sel c2e10eb), U flat at 2.6 KB over 200 turns. Still open: an idle session's executors are not ended by a timeout. And the 200-turn history (643 MB, linear from the Agent's and the Model's whole state in every step) is beyond the oracle (out of memory at 10 GB) |
| 6 | Permanent errors, transient failures, uncertain effects and defects told apart; no poison request blocks a shared service | built for repeatable Tools: transient (429, 5xx, timeouts, connections) retried with backoff, never counted; a defect tried 3 times, then `refused(program_error)` with its traceback logged; `NotHere` never answered; nonrepeatable unchanged (uncertain) |
| 7 | Conservative package compatibility: no schema narrowing, nor unverified state, protocol or effect compatibility | built: nested schemas, enums, ranges, items, additional properties, unknown keywords (unchanged or refused); `interop` and each type's effect class locked |
| 8 | Disabling provisioning, uninstalling a Worker environment and deleting retained artifacts kept separate | built (entelia-sel acb0c2d): withdraw/allow (providers refuse new executors of a withdrawn package, existing ones keep serving); uninstall refused before a withdrawal, with the executor count read by the operator's tool from the Engine (`scripts/packages.py`); `artifacts.py prune` deletes only wheels no given lock (current and retained backups') names |
| 9 | Stable external resource identity | built after the reviewed commit: the storage's identity entry (gate 42); suite passed, reference runs pending |
| 10 | Bound process output, request sizes, pending messages, caches, streams, runtime files and concurrent operations | built (entelia-sel 9df7755): process output read as it comes, last 8 KB kept (all drivers and the async waiter); gateway bodies over 1 MiB refused 413 unread, at most 64 requests at once (503 busy); stream state dropped for idle sessions and ended ones; a runtime keeps its last 256 finished runs; the Agent's started runs kept to 32. Already bounded: the Agent (inbox, uncertain, subagents, request size), Tool failure counts, Sandbox observations |
| — | Found by the reference run (s8): an uncertain Sandbox command repeated through `start` with an extra empty `dir` | built: the effect digest is over the request with schema defaults removed; s8 passes on both deployments |
| — | Session end reported ok whatever the closers answered | built (see 5) |

#### F.3 Code quality and construction

- Review actual source code, not just documentation and test counts. Preserve the Entelia C9
  programming model throughout.
- Make each Program's admission, observations, handlers, transitions, invariants, resource
  ownership and ending conditions explicit.
- Organize substantial Programs by their real construction boundaries:
  - the Agent's subgraphs into coherent modules;
  - the Session Provider, the User Session and runtime lifecycle concerns apart.
- Keep pure decisions, physical backend adapters and logical state transitions distinct.
- Avoid new dispatchers, centralized managers, generic workflow frameworks and speculative
  abstractions.
- Audit shared mutable state, exception handling, unbounded collections, repeated full scans,
  blocking I/O, secret handling and platform-specific assumptions.

#### F.4 Scalability qualification

Define measurable operational limits before the final qualification run.

Workloads, at least:
- a 10,000-turn scripted conversation;
- repeated creation and termination of 10,000 sessions;
- a synthetic workload with one million committed records;
- increasing concurrent session counts (8, 32, 128);
- a sustained 24–72 hour workload;
- large journal archives and bounded-memory verification;
- Worker replacement, network partition, suspension and backend loss;
- crashes during checkpoint creation, archive publication and garbage collection;
- backup, restore and upgrade across retained history segments.

Use scripted workloads for deterministic system tests, and actual external services for
integration validation.

Measure:
- live executor and channel counts;
- state bytes, journal growth, archive size and receipt growth;
- commit throughput and p50, p95 and p99 latency;
- replay time and restore time;
- peak memory and disk usage.

Measure bottlenecks before changing the Engine or Store architecture. Evaluate added Workers against
actual capacity and contention.

#### F.5 Completion gate

- History lifecycle, resource lifecycle, scalability and code quality are part of Phase I, not
  application packaging.
- No known correctness or security blocker may remain.
- Report:
  - exact commits;
  - test configurations;
  - actual measurements;
  - supported operational limits;
  - outstanding findings;
  - formal assumptions.
- Do not mark the system qualified solely because the existing integration scenarios pass.
- Only after the complete system is qualified and approved may Desktop, Standalone and Helm
  packaging proceed.

#### F.6 Lifecycle completion (directive of 2026-12-15, after the review of be0236e, 8f0f9b2, 4e25edd)

The directive, as given:

> Proceed with bounded journal retention as a required production capability, subject to explicit
> restore-horizon and verification contracts.
>
> Keep lossless archival as the default. Support operator-configured automatic retention only when
> the retention checkpoint, receipt and input/output semantics, artifact dependencies, backups and
> crash-safe reclamation have been verified.
>
> Complete the lifecycle of all standard Program state, including closed-end Tool records, release
> watermarks, terminated Session identities, prompts, provider records and runtime records. Do not
> introduce generic state deletion.
>
> Strengthen I0′ for multiple clients, delegated principals, sequence allocation, released
> requests and restore. Do not allow legacy unsequenced requests to cause unlimited production
> state growth.
>
> Make replay and export genuinely byte-bounded. Complete checkpoint retention, physical disk
> reclamation and archive lifecycle management.
>
> Resolve authoritative package uninstall checks, artifact retention and stable external resource
> identity.
>
> Integrate T0′ and I0′ into the formal specifications and verification model.
>
> Repeat the scalability workloads after the lifecycle fixes. Complete the 10,000-turn,
> 10,000-session, million-record, concurrency and sustained-operation qualification with explicit
> operational limits.
>
> No application packaging until these requirements and the remaining Phase I gates are satisfied.

Review points carried with it:
- **Retention.** An abstraction relation between the abstract history (with the deleted prefix)
  and the retained representation. A horizon guard over active rights: `H ≤ min j_r`. The base
  holds identities, ownership, payloads, last declarations, absolute index and generation.
  Receipts beyond the horizon answer `beyond_retention`, with an SDK retry contract that never
  re-executes. External artifacts are kept for the supported horizon by the Workspace and the
  deployment, never by the Engine.
- **Record deletion.** Never because an end is merely not held: only once the channel is closed
  and its identity can never be reused (SEL4 T0″, proposed). Restore brings back the records and
  watermarks of its prefix.
- **I0′.** `unknown` with a watermark is never "not executed".
- **Byte-bounded.** Batches stop on bytes actually read, not on an estimate. The admin journal
  export and the snapshot API are bounded the same way.
- **Archive.** Disk reclamation (SQLite free pages); checkpoint retention; segments cut off by a
  restore; an object-storage archive; GC with readers, backups and restore running at once.
- **Measure the whole system.** Logical and physical bytes per new information, encoded and
  transferred bytes per commit, and p95/p99. An optimisation of one executor that moves the
  growth elsewhere does not count (the 648 MB → 1.67 GB lesson).
- **Executor lifetime** (SEL16 one-shot patterns) is a lever without a Formal change; weigh it
  before record deletion.

#### F.7 Production v0.1 gates (directive of 2026-12-16)

The review of 2026-12-16 sets the acceptance criteria for the first production release,
**Entelia Production v0.1**. Its scope is a single-host server: Formal 0.1.2, the Engine on SQLite,
the Python SDK, the nine SEL packages, the Console (GUI, CLI or admin API) and a reproducible
deployment. The App is optional. Later releases may add a distributed store, multi-node
availability, the Desktop product, Kubernetes automation and further Formal theory.

Several Engines over one SQLite file give safety and replacement. They are not multi-node
availability, and the release must not claim that.

F.7 sets the acceptance gates and the order of work. F.1–F.6 still apply. Every gate G0–G7 must
pass. A safety failure cannot be outweighed by results elsewhere.

**Absolute blockers.** A single occurrence of any of these stops the release:
1. corrupted logical state;
2. loss of committed data;
3. loss of an unsettled external-call responsibility;
4. re-registration of a retired request identity;
5. a dangerous duplicate of an external effect;
6. unauthorized access, or a bypassed approval;
7. a restore or forget of the wrong generation;
8. a sustained runtime resource leak;
9. a deployment or recovery that cannot be reproduced;
10. a confirmed mismatch between a required Formal contract and the implementation.

##### Where things stand (checked 2026-12-16)

**Formal 0.1.2.** Released: tag `v0.1.2`, final commit `1912d7b`, which replaces the preliminary
`a2ff65c`. Complete and frozen for the first production system: it changes only for a demonstrated
and approved mathematical deficiency. The SEL contracts now carry the changes F.6 asked for:
- **T0′ (key release):** a `done` result may be removed once its key is released. An `intent` is
  never removed. A released key takes no new entry (SEL-3 item 6).
- **T0″ (closed ends):** settled results may be removed once the end's channel is closed. A
  closed end takes no new entry (item 7). This uses `ClosesChannel` with `close_realized_actual`.
- **I0′ (retirement):** a key is retired only by the principal's acknowledgement. A retired key is
  never dispatched (`retired_never_dispatched`).
- **Release and retire bounds:** `releaseBound_monotone` and `retireBound_monotone`.
- **New theory:** D13 (forget, horizon, base) and D14–D15 (commutation, locality, distributed
  segments).

The final release adds the SEL10 and SEL11 contracts over a whole life (SEL-18, observed
resolutions), a coverage audit (`audit/coverage.py`, G0 F-02) and a generator of execution vectors
(`lean/Vectors.lean`, G0 F-05). Its release notes report: `lake build` (218 jobs), 1,065 axiom reports
showing only `propext` and `Quot.sound`, and `leanchecker` exit 0. Known limit: a released key's
unsettled `intent` is kept, and reclaiming it would need a contract that is not in 0.1.2.

**Engine 0.1.2.** Draft on `feature/v0.1.2`, at `8dbfe0f`. It includes `feature/bounded-history`.
- forget as a horizon, against D13, D-R5 and D-R6;
- `beyond_retention`, output acknowledgement, and SQLite schema 5 with an upgrade;
- group commit;
- several Engines over one store;
- a forget replays its base from the verified history before it deletes, and restore and
  `state_at` check the base digest;
- an indeterminate commit is decided across instances;
- fault and kill tests across instances.

Measured (`docs/plans/v0.1.2-measurements.md`, one run each, in activations/s):

| Workers | Engines | Throughput |
|---|---|---|
| 1 | 1 | 304 |
| 4 | 1 | 953 |
| 16 | 1 | 1 890 |
| 16 | 3 | 1 096 |

There is no horizon guard; `journal-retention-proposal.md` §11 explains why. Forget runs only on
request.

**Confirmed open defects:**
- **SEL-01, Tool (T0 violation; release blocker).** `take_release`
  (`std/src/entelia_std/tool.py` ~152–163) moves `intent` and `uncertain` entries to ABSENT. The
  checker `tool_records` (`conformance/.../checks.py` ~138) allows any entry below `low` to be
  removed. Both read T0 the same wrong way, which is the case C-05 must catch. T0″ for closed ends
  is not implemented in SEL.
- **SEL-02, Session I0 (identity split; release blocker).** `user.py` deduplicates by `key` but
  retires by the `seq` watermark. Requests without a `seq` are never retired, so they grow without
  limit. A released `key` sent again without a `seq`, or with `seq ≥ low`, makes a new entry. That
  violates "a retired key takes no new entry".
- **E-01, forget generation (P0).** `forget(before)` has no `expected_generation`. A restore just
  before it makes it delete, for good, history of a generation its operator never saw.
- **E-08, performance regression (P1).** The figures are single runs. No automated five-run median
  exists yet.

##### Gate list, mapped to the work

| Gate | Required | Status |
|---|---|---|
| G0 Formal | F-01 merge and tag 0.1.2 (a release, so the user decides); F-02 audit that detects missing theorems; F-03 production contract table (contract → Lean name → component → code → test, with allowed and forbidden transitions); F-04 external hypotheses and guarantees; F-05 execution vectors | draft; T0′, T0″ and I0′ are in |
| G1 Engine and store | E-01 forget with `expected_generation`, checked in the forget transaction; E-02 tampered-checkpoint and wrong-base tests; E-03 a crash at every store point; E-04 horizon, restore and right consistency; E-05 corruption detection and safe stop, including disk full and write failure; E-06 schema versioning (5 exists); E-07 revoke and reassignment; E-08 automated performance check | most built in 0.1.2; E-01 done (merged, `c87f4cc`); E-08 built on `feature/g1-qualification` (`e0b593a`, all four floors pass), with ENG-03 (`83d2372`); open: receipt, input/output and WAL corruption, and power loss, still to be confirmed |
| G2 Conformance | C-01 vectors from Formal, ≥100 000; C-02 Engine against the oracle on them; C-03 SDK capability, observation and execution contracts; C-04 checkers with independent expectations; C-05 mutation tests, every required mutation caught; C-06 failures reproducible from seed and history | the oracle and differential driver exist; C-01 and C-05 open |
| G3 SEL correctness | SEL-01 T0 and T0″; SEL-02 I0 identity; SEL-03 Interaction responses in the request lifecycle (raised to P0); SEL-04 external-effect classes and recovery | blockers confirmed |
| G4 SEL services | per-package criteria for the nine packages; Agent faults (7.1); real backends (model, MinIO, OIDC, OpenBao, sandbox, a controllable MCP server); unverified backends marked experimental; Golden Scenario ×100 under normal conditions and ×100 under faults | partly covered by E and F.4 |
| G5 Longevity | L-01…L-10 (§8 of the review); 10 000 turns; 10 000 sessions; 1 M records; 32 concurrent sessions; 72 h; 1 000 Worker kills; 100 Engine kills; 1 000 forget/restore races; resource stabilization | F.6; earlier runs were small |
| G6 Security and operations | S-01…S-08; Console and observability (unsettled intents, pending approvals, horizon, reclamation); backup and DR (RPO ≤ 15 min, RTO ≤ 60 min, Engine back within 60 s) | partly covered by E |
| G7 Release | R-01…R-08; a production manifest that pins component commits, package hashes, image digests, schema and config versions; clean install, upgrade and rollback | not started |

Engine performance bar (G1), on the same machine and workload, as the median of five runs. Each
minimum is 90 % of the measured figure.

| Workers | Engines | Measured | Minimum |
|---|---|---|---|
| 1 | 1 | 304 | 273 |
| 4 | 1 | 953 | 857 |
| 16 | 1 | 1 890 | 1 701 |
| 16 | 3 | 1 096 | 986 |

Also required: p95 latency regression at most 20 %, and no safety violation during the runs. The
measurement doc records 853 activations/s for 16 Workers through 3 Engines after the hardening.
Two later runs of that workload gave 1 045 and 1 042. The
five-run median decides.

##### Order of work

T0 and I0 come before any reclamation: garbage collection on a wrong contract removes live
responsibilities faster.
1. **Phase 1, G0.** Contract table F-03. Regression tests for SEL-01 and SEL-02 that fail today.
2. **Phase 2, G1 and G2.** E-01 forget generation; E-02, E-03 and E-05 tests; E-08 harness;
   vectors and mutation tests (C-01, C-05).
3. **Phase 3, G3.**
   - SEL-01: keep `intent` and `uncertain`, add T0″, fix the checker independently.
   - SEL-02: one request identity.
   - SEL-03: Interaction responses in the request lifecycle.
   - SEL-04: effect classes, a stable external call ID, and an operator procedure for `uncertain`.
4. **Phase 4, G4 and G5.** Shared-service reclamation (F.6), the nine packages, real backends,
   the longevity runs.
5. **Phase 5, G6.** Security, Console and observability, backup and DR, deployment automation.
6. **Phase 6, G7.** Release candidate: long runs, full fault injection, reproducible install,
   final acceptance.

##### Phase 1 record (2026-12-16)

On 2026-12-16 the user approved `(SessionIdentity, Sequence)` as the identity, under six
conditions:
1. every semantics defined explicitly;
2. unsequenced requests refused at the gateway and at `U`;
3. every `key` use audited;
4. `uncertain` treated as an unresolved intent;
5. independent failing tests for the implementations and for the checkers;
6. acknowledgement grounding and readmission covered.

Done in entelia-sel `c8377f4`:
- **F-03:** `docs/plans/contract-table.md`, pinned to `6ff47db`.
- **Failing tests:** `tests/test_contract_regressions.py` has 14 defect tests, `xfail` strict,
  that fail with `--runxfail`, and 7 guards.
- **Construction:** `docs/spec/proposals/request-identity.md`, for review before Phase 2.

##### Phase 1 review (2026-12-16)

The defects, the Lean names of the contract table and the test results were checked and hold. The
first construction for SEL-02 did not; revision 2 of `request-identity.md` replaces it, after an
independent review whose findings are applied:

| Found in revision 1 | Revision 2 |
|---|---|
| a recorded release entry is never released, so no session could end | a release is no entry; its lane records it |
| 16 lost lanes lock a user out: a release needed a live lane | no number needed; `GET …/lanes` |
| `below` past the numbers handed out retires later lanes at birth (I0) | `below ≤ to` |
| one bound per user: one tab's release retires another's answers | one bound per lane |
| a retry after a restore runs again, unnoticed | requests carry `generation` |
| `delegate` is `done` at intake: a release in the same commit removes the ground of the delegation (I4), and the delegation is used in the commit that adds it (I0) | a transition settles it; not used before |
| after a restore, a read by `seq` alone can return another client's result | reads name the lane |
| the tests send no lane, so they would stay `xfail` after a correct fix | rewritten first |

##### Phase 2, first items

1. **E-01**, done in the Engine's own release work (2026-12-16), not by the SEL session: `forget` takes `expected_generation`, **required**: the API
   is unreleased and the deletion permanent. Compared in the first read and again in the
   transaction that deletes; `409 generation_changed {generation}` and nothing deleted otherwise.
   A forget never goes on to a new generation by itself (today it replays and retries). In the
   Engine, HTTP, CLI and Python client, `api.md` and `engine.md` §3.7. Tests: a restore before the
   call; a restore between its replay and its deletion; a repeated request.
2. **SEL-02 tests** rewritten to revision 2 (its §8).
3. Then E-02, E-03, E-05, E-08, C-01 and C-05, as ordered above.

**SEL-01, for Phase 3.**
- A release removes only `done` entries; `intent` and `uncertain` stay, and the checker says so.
- An entry that settles after its key was released becomes `done` in one commit. It may go only in a
  later one: T0 never removes an `intent`, even when it settles in the same commit. The end's next
  release, or its close (T0″), removes it; a release read in the settling commit must not.
- A repeated call for such a key starts nothing and records nothing new.
- T0″ lands with it or after it, never before.

##### Revision 2 review (2026-12-16)

The lane construction is approved in principle, subject to eight revisions before the SEL-02
implementation. Revision 3 of `request-identity.md` (entelia-sel `87534a1`) answers them (its §10):

| Required | Revision 3 |
|---|---|
| 1. E-09 in Phase 2: generation-fenced inputs, atomic at submit, pending inputs across restore | §5; Engine E-09 below. Live restore of SEL sessions restricted until SEL-04 passes |
| 2. No unsafe takeover | R10: `close` fences a lost lane; nobody takes it over |
| 3. Reserve idempotency after a finished lane | R2: a reserve names `at = next_seq`; a delayed one after its lane was dropped is refused |
| 4. Checks for grounding, authorization from the view, reply consumption, ResultsGrounded and late replies | §7: the checker reads input evidence, ten rules, a forged-acknowledgement mutation |
| 5. Generation on every mutating operation, reserve included; request vs external-effect identity | §4, §5 |
| 6. Delegated reserve, release, close explicitly authorized; ownership grants no visibility | R7 |
| 7. Session quotas for lanes, requests and bytes; recovery at the lane limit | R9 (provisional values, into F.6); `close` frees a lane |
| 8. Baseline evidence kept apart; markers removed when fixed | three files (§8): `test_baseline_regressions.py`, `test_request_identity.py` (`LANES`), `test_contract_regressions.py` |

Tests at `87534a1`: 45 tests, 12 guards pass, 33 `xfail` strict, all failing with `--runxfail` at
their defect or missing feature. The pin moved to Formal `v0.1.2` (`a2ff65c`, `4a2e0ba`): the same Lean
as `6ff47db` but two doc comments. The final release of `v0.1.2` is `1912d7b`; SEL10 and SEL11 differ
from `a2ff65c`, and conformance to them is still open.

**E-09 (Engine, PR #54, merged into `develop` at `49ce692`).** `submit_input` takes an optional
`expected_generation`: checked in the write transaction (`409 generation_changed`, nothing stored);
the input is then fenced: offered and taken only while that generation is current, `fenced` after a
restore, and listed in `inputs_ignored` if a commit names it. Unfenced inputs are unchanged.
Generic: no SEL notion. Store schema 6 (`input.fence`), with the upgrade from 5. Spec `engine.md` §13,
`api.md` §4, `store-sqlite.md` §4.5, OpenAPI, Python SDK. Of the review's six scenarios, the Engine
covers: a restore between check and submit; a restore after submit, before the input is taken; a
late commit by a pre-restore Worker (its right ended; the stale input is never taken). An old
client's automatic retry is refused by the generation it carries (SEL gateway, R3). No automatic
re-execution of `unknown`, and kept uncertainty with its resolution procedure, belong to SEL-04.
Before merge (approval of 2026-12-16): offered inputs are read by generation through the index
`input_offer`, so fenced-out inputs are neither counted by the scheduler nor loaded; tests for a
three-Engine submit/restore race, crash recovery (I/O faults, SIGKILL), lost commit answers then a
restore, and the 5 → 6 upgrade. Gates: fmt, clippy, workspace tests, SDK 330 (83 histories
conform), examples 11, system 13, system random 13.

**E-02 (Engine, PR #55, merged at `f3197df`).** A restore or `state_at` installed a checkpoint
damaged on disk or stored at another index. Checkpoints now carry their index and a digest; every
reader refuses such a one (`Corrupt`, nothing changed). Tests: misplaced, damaged, missing base. E-02 changed
the format under schema 6, which broke stores written before it; schema 7 (PR #56, `f0cb2e6`)
upgrades them by checking the base against its digest, sealing it and dropping the other
checkpoints, or refuses them unchanged. Tested on a store written by the build at `49ce692`.

**SEL-01 (entelia-sel `87c2a2a`).** Fixed: a release removes only `done` entries; `tool_records`
reports an `intent` or `uncertain` removed by a release (`[tool/unsettled-removed]`).

**Request identity revision 5 (entelia-sel `60a78ab`).** Revision 4's construction and R0–R8, R10
approved; R9 corrected: every control request is its own request; control entries count toward
the session limits with a headroom work cannot use; `end`, release and `lane_close` pass every
limit; the fixtures follow the control-lane limit and explicit delegation.

**Request identity revision 4 (entelia-sel `ac9652a`).** The corrections required with the
approval in principle of revision 3: R0 (several reserves, requests, releases and lane closes in
one commit: input order, view-based authorization, a lane used only after the commit granting it;
checker the same); `lane_close` distinct from the conversation `close`; work quotas never block
control requests (`respond`, `stop`, `close`, `end`, through a per-owner control lane deduplicated
by target), release, `lane_close` or reclamation, and a refusal never removes an accepted entry;
checker violations tagged by rule and every checker test asserting its tag; fixtures grant lanes
before use and authorize exactly what each case needs. SEL-04 corrected: a channel surviving a
restore with its key counter rolled back may reuse a channel/key pair; no cross-generation
deduplication is claimed; live restore stays restricted. Tests: 69, 27 pass, 42 `xfail` strict,
all 42 failing at an assertion with `--runxfail`.

##### Decisions this needs from the user

1. **Request identity (SEL-02).** Revision 3 approved in principle (2026-12-16); revision 4 makes
   the required corrections. Building it is Phase 3 work.
2. **`ResultsGrounded` (Formal).** Decided 2026-12-16; released in Formal `v0.1.2`: a result may
   be removed with its retired key, and a retired key takes no new result.
3. **Merges.** Formal 0.1.2 is released (`v0.1.2`); the Engine stays a beta on `develop` (the
   user's decision). E-09 and E-02 are merged into `develop`; no tag or version change.
4. **Formal access.** Formal stays read-only for me unless the user says otherwise. The G0 items
   F-02 and F-05 need work in that repository.
5. **Targets.** The proposed performance bar, RPO and RTO, and asking before the 72 h soak.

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

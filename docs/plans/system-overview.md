# Entelia — the final system, what is done, what is left

Written 2026-12-16 for a manual check. It summarizes; the authorities are
[`production.md`](production.md) (roadmap), [`implementation-directive.md`](implementation-directive.md)
(standing contract, F.1–F.7) and [`completion-matrix.md`](completion-matrix.md) (evidence). Where this
page and those differ, they win. Status words: **done** (built and tested), **partial**, **open**
(not started), **blocked** (waits for a decision). Nothing is qualified or released for production.

---

## 1. The final system

A general distributed execution system: developers write ordinary programs, and Entelia runs them
safely under one execution contract — private data, linear capability channels, atomic commits,
recovery from Worker failure, journal restore and forget. On it, a standard Agent System (SEL) and a
General Agent, with real backends, independently installed Worker Packages, and three deployment
profiles of the same system.

### 1.1 Layers and repositories

| Layer | What it is | Repository | State |
|---|---|---|---|
| Formal | the mathematics: Foundations M0–M5, EM, DEM, SEM, CEM, Core, SEL; Lean proofs | `entelia-formal` | **v0.1.2 released** (tag `v0.1.2`, final commit `1912d7b`, 2026-12-16; complete and frozen) |
| Engine | the execution contract (CEM) as a server: rights, commits, journal, restore, forget, inputs/outputs; SQLite store; oracle and history checker | `entelia` | 0.1.2 **beta** on `develop` (`37c561b`), no tag; E-09 on `feature/input-fence` (`6201eea`) |
| SDK | Python (primary), TypeScript, Rust clients; the program model (Core C9) | `entelia` | with the Engine |
| SEL | standard programs as Worker Packages: core, session (User executor, gateway), agent, auth, interaction, mcp, model, sandbox, workspace; conformance checkers; reference deployment | `entelia-sel` | `chore/executor-packages` (`4a2e0ba`); no main, no tags |
| Console | developer and administrator tool (web first, Electron later) | `entelia-console` | develop; parked for Phase I |
| App | the product: shared `ui/`, `desktop/`, `server/` deployments, `release.lock` | `entelia-app` | plans on `docs/desktop-production`; product work is Phase II |

Release order when releases happen: Formal → Engine → SEL → app. Each needs the user's explicit
"release" after the quality checks of `../CLAUDE.md`.

### 1.2 Execution model in one paragraph

Engine and Worker are physical; executors and channels are logical. A Worker acquires the **right**
to run an executor, computes a legal sequence of steps from its view, and **commits** it atomically;
a stale right is refused. The **journal** is the committed history; **restore** goes back to a
journal prefix in a new **generation**; **forget** moves a horizon below which restores are refused
and history is deleted. External **inputs** enter only when a commit takes them; **outputs** leave
through an outbox. Neither revoke nor restore undoes an external effect.

### 1.3 SEL and the General Agent

- **Session**: the User executor `U` per user session, the gateway (HTTP User API), requests,
  conversations, prompts, Stop/Close/End.
- **Agent**: one long-lived General Agent per conversation; initialization requires Workspace,
  Model, Registry and discovery; bounded context, skills from the Workspace, many outstanding tool
  calls, subagents with narrowed authority, never an automatic repeat of an uncertain effect.
- **Services**: Workspace (filesystem, S3), Sandbox (process, bubblewrap, container, remote), Model
  (Anthropic, OpenAI-compatible), MCP (stdio, Streamable HTTP, OAuth), Auth (local, OIDC, vault),
  Interaction (prompts and approvals).
- **Packages**: independent physical distribution units (wheel + hashed lockfile + own
  environment); composition only by ordinary authorized provisioning and Registry calls.

### 1.4 Deployment profiles (Phase II)

Same Engine, SEL, Agent, User API and frontend in every profile; only adapters, Worker
configuration, system definition and physical deployment differ.

| Profile | For | Packaging |
|---|---|---|
| Desktop | one person; Linux, macOS, Windows | Electron, bundled runtime, signed installers |
| Standalone | one server | web UI, Compose, systemd |
| Cluster | organizations | OCI images, Helm, Kubernetes |

### 1.5 Non-negotiables (directive §2, F.7)

No weakened requirement, no relaxed checker, no Formal change to make code pass; no SEL semantics in
the Engine or SDK; no central managers or workflow runtime; no claim of exactly-once execution or
external rollback. **Absolute blockers** (any one stops the release): corrupted logical state; lost
committed data; a lost unsettled external-call responsibility; a retired request identity
re-registered; a dangerous duplicate external effect; unauthorized access or bypassed approval; a
restore or forget of the wrong generation; a sustained resource leak; an unreproducible deployment
or recovery; a confirmed Formal/implementation mismatch.

---

## 2. Roadmap

Phase I (the system, no new UI) → **Phase I gate** (user approval) → Phase II (packaging per
profile). Phase I is A–F of the directive; F.7 (2026-12-16) orders the remaining work as six
phases over eight gates:

| F.7 phase | Gates | Content | State |
|---|---|---|---|
| 1 | G0 | contract table; failing tests for SEL-01, SEL-02 | **done** |
| 2 | G1, G2 | Engine hardening (E-01…E-09), conformance (C-01…C-06) | **in progress**: E-01, E-02, E-09 merged; G1 branch (`a3e1d8c`, `83d2372`, `e0b593a`): ENG-03 and E-08 pass, under review before merge |
| 3 | G3 | SEL-01, SEL-02, SEL-03, SEL-04 fixes | SEL-01 fixed; SEL-02 construction approved (rev. 4) with R9 corrected (rev. 5); tests ready |
| 4 | G4, G5 | shared-service reclamation, nine packages to criteria, real backends, longevity | open |
| 5 | G6 | security, Console and observability, backup and DR | open |
| 6 | G7 | release candidate: long runs, fault injection, reproducible install | open |

---

## 3. What has been done

### 3.1 Formal (entelia-formal)

- v0.1.0 (2026-12-08): Foundations, EM, DEM, SEM, CEM, Core.
- v0.1.1 (2026-12-10): SEL complete.
- v0.1.2 (2026-12-16): restorable points, forget and horizon (D13), the Store's representation,
  locality and commutation (D14–D15), distributed segments (K8); SEL revised: T0′ key release, T0″
  closed ends, I0′ retirement only by recorded acknowledgement, release/retire bounds,
  `ResultsGrounded` for retired keys. Gates reported: 990 axiom reports with only `propext` and
  `Quot.sound`, no gaps, `leanchecker` 0.

### 3.2 Engine (entelia)

Milestone 1 (engine, SDK, oracle) and its hardening, then 0.1.2:
- forget as a horizon, `beyond_retention`, output acknowledgement, store schema 5 with upgrades;
- chunked journal steps (deduplication), archived segments, byte-bounded reads, backup;
- group commit, several Engines over one store, commit outcome decided across instances;
- forget base verified before deletion; restore and `state_at` check the base digest;
- **E-01**: forget requires `expected_generation` (`c87f4cc`, merged);
- archive blocks end by size (`bfb6df7`);
- **E-09** (PR #54, merged `49ce692`): generation-fenced inputs — submit checked in its
  transaction, a fenced input never offered or taken after a restore, status `fenced`; schema 6
  with upgrade; offered inputs read by the index `input_offer` (fenced-out ones neither read nor
  counted by the scheduler); checker rule; spec, OpenAPI, SDK, beta notes. Verified before merge:
  scheduler counts, a three-Engine submit/restore race, crashes (I/O faults, SIGKILL), lost commit
  answers followed by restore, the 5 → 6 upgrade.
- **E-02** (PR #55, merged `f3197df`): checkpoints stored as `[index, content, sha256]`; a damaged
  or misplaced checkpoint is refused by restore, `state_at`, verify and forget (before, restore
  installed it); tests for misplaced, damaged and missing bases.
- **Schema 7** (PR #56, merged `f0cb2e6`): E-02 had changed the checkpoint format under schema 6,
  so stores written before it were refused. The 6 → 7 upgrade checks the base against its digest
  (refused, store unchanged, if missing or changed), seals it, and drops the other checkpoints
  (derived data). Tested on a genuine store written by the previous build, with a nonzero horizon.

Verification at `develop` (other session's gate run, 2026-12-16): fmt, clippy, `cargo test
--workspace`, Python SDK 329 passed with 82 histories conforming, examples 11, system 13,
system-random 13. On each of the E-09 and E-02 branches before merge: fmt, clippy, workspace
tests, SDK 330 passed with 83 histories conforming, examples 11, system 13 (and 13 random).

Measured (single runs, activations/s): 1 Worker 304; 4 Workers 953; 16 Workers 1 890; 16 Workers
over 3 Engines 1 096 (later 853, 1 045, 1 042).

### 3.3 SEL (entelia-sel) — from the completion matrix (2026-12-14) and this week

- **A** construction review: Tool record rules, capability/confinement checkers on every
  deployment history, scoped Worker credentials (A5).
- **B** General Agent: readiness requires Workspace; content-addressed transcript archive (correct
  across restore); bounded Model request and state (200 turns, state ≈ 24 KB, flat); skills search;
  parallel tool calls; no repeat of uncertain effects; subagent authority narrowed in Workspace,
  Auth and Registry; T0′ Tool release; real model (gpt-oss-20b via OpenRouter).
- **C** backends: S3/MinIO and filesystem Workspace (TOCTOU-safe, create-once writes); Sandbox on
  process, bwrap and container with persistent runtimes; MCP stdio and HTTP with OAuth and sessions;
  OIDC (Dex, Keycloak); OpenBao vault; tenant policy; secret scan of every history and log.
- **D** packages: manifests, wheels with hashed lockfiles, one environment per Worker, package lock,
  upgrade/uninstall/restore checks, User API, a third-party package (acme-pdf) used by the Agent.
- **E** reference deployment (`deploy/reference`): scenarios s1–s14 passed in one fresh run on two
  backend combinations (MinIO + bwrap + gpt-oss-20b; local dir + container + qwen3-235b), including
  kills of Workers, backends and the Engine, restore, backup, tenant isolation, 8–16 concurrent
  sessions measured.
- **F.2** findings 1–4, 6–10 built; 5 partial.
- **F.7 Phase 1** (2026-12-16): contract table F-03 pinned to Formal `v0.1.2`; SEL-01 and SEL-02
  confirmed as defects; request-identity construction revision 3 (lanes, R1–R10, E-09 use, checker
  with input evidence); tests in three classes — 45 tests, 12 guards pass, 33 `xfail` strict that
  fail with `--runxfail` at their defect or missing feature.

### 3.4 Console and app

- entelia-console: management app M1.5 (journeys A–I, acceptance recorded); web first.
- entelia-app: plans (production, desktop-production, directive, completion matrix, this page);
  `ui/`, `desktop/`, `server/` scaffolds; product work waits for the Phase I gate.

---

## 4. TODO — to check off

### G0 Formal
- [x] F-01 Formal 0.1.2 released (`v0.1.2`).
- [x] F-03 production contract table, pinned to `v0.1.2`.
- [x] F-02 audit that detects missing theorems: `audit/` in Formal at `1912d7b`.
- [ ] F-04 external hypotheses written down (H_NR and the others), tested where possible.
- [x] F-05 generator of execution vectors: `lean/Vectors.lean` in Formal at `1912d7b`. Running them is C-01 and C-02.

### G1 Engine and store
- [x] E-01 forget with `expected_generation`.
- [x] E-09 generation-fenced inputs — merged (#54) after the requested pre-merge checks.
- [x] E-02 checkpoint integrity and wrong-base tests — merged (#55); schema 7 upgrade of pre-E-02 stores (`fix/checkpoint-upgrade`), tested on a store written by the build before it.
- [~] E-03 a crash at every store point — built on `feature/g1-qualification` (`a3e1d8c`, unmerged while Engine `develop` is frozen): every write path killed at each write and sync, and faulted (full disk, failed write, failed sync); found and fixed a backup or pre-upgrade copy left partial under its real name. Open: a group commit killed with several commits in one batch; power loss.
- [~] E-04 horizon, restore and right consistency — same branch: a right ended by a restore never commits; restore exactly to the horizon (differential, with required counts).
- [~] E-05 corruption detection and safe refusal — same branch: schema 8 digests on record and meta rows, chunk keys checked on read; the server answers 503 and stops on damage. Not detected (documented, store-sqlite.md §5.2): changed receipts, inputs and outputs, and a damaged WAL frame (SQLite page checksums would close it).
- [ ] E-08 performance harness: median of five runs, minimums 273 / 857 / 1 701 / 986, p95 ≤ +20 %.
- [ ] Reclaiming fenced-out inputs (F.6).

### G2 Conformance
- [ ] C-01 vectors from Formal, ≥ 100 000.
- [ ] C-02 Engine against the oracle on them.
- [ ] C-03 SDK capability, observation and execution contracts.
- [~] C-04 checkers with independent expectations — SEL-01/02 checker tests done; rest open.
- [~] C-05 mutation tests, every required mutation caught — one (forged acknowledgement) so far.
- [ ] C-06.

### G3 SEL correctness (release blockers)
- [x] SEL-01: a release removes only `done`; `intent`/`uncertain` kept; checker fixed independently (`[tool/unsettled-removed]`). T0″ for closed ends stays the F.6/L-02 reclamation gap.
- [x] SEL-02: request identity `(session, seq)` by lanes, revision 5 — built on entelia-sel `feature/request-identity` (`b85355b`, unmerged): R0–R10 in `U` (`lanes.py`); the §4 gateway API fenced by the generation, with early `429 quota` and delegate `403`; conversations named by their Agent's spawn channel; one client library (`entelia_session.client`) for tests, the reference scenarios and applications; the §7 checker written independently from the spec, fed with recorded input evidence in every deployment test. Every `LANES`/`SEL02`/`ACK` marker removed. Full suite: 343 passed, 52 skipped, 2 failed needing `ENTELIA_ARTIFACTS` (environment).
- [ ] SEL-03: Interaction responses in the request lifecycle (P0). Proposal revision 2 (`interaction-lifecycle.md`, entelia-sel `b121394`): R1–R8, Formal SEL10 changes in §5 (F-05), I-01…I-11. Waiting for approval.
- [ ] SEL-04: external effects across restore. Proposal revision 1 (`external-effects.md`, branch `docs/sel-04`, `bfaae8c`):
  - the call id includes the request's digest;
  - a durable Worker-side effect ledger, so a `nonrepeatable` call that ran is never repeated after a restore;
  - effects of an abandoned history reported;
  - `resolve` for `uncertain`.
  No Engine or Formal change. Waiting for approval; live restore stays restricted until then.
- [ ] Package lifecycle P0: proposal `package-switch.md` (branch `docs/package-switch`, `90cdced`):
  - a Worker credential per package version, disabled at cut-over (Engine E-10, generic);
  - withdrawal held in the Providers' committed state;
  - uninstall premises; restore reconciliation.
  Waiting for approval.
- [ ] SDK P0 (SDK-02/03/05): proposal `sdk-p0.md` (entelia branch `docs/sdk-p0`, `0ffdd8e`):
  - budgets per commit and per activation;
  - hung activations reclaimed (thread or process isolation);
  - `RetryLater`, transient and refusal classes.
  No Engine or Formal change. Eight questions in its §7.

### G4 SEL services
- [ ] Per-package criteria for the nine packages.
- [ ] Agent faults (7.1).
- [ ] Real backends: Anthropic Model (key not supplied), MinIO, OIDC, OpenBao, sandbox, a controllable MCP server; unverified ones marked experimental.
- [ ] Golden Scenario ×100 normal, ×100 with faults.
- [ ] C2 path-escape suite on macOS and Windows (needs those machines).
- [ ] F.2 #5: idle session termination; settled-record retention completed.
- [ ] Shared-service reclamation (F.6): closed-end Tool records, release watermarks, terminated sessions, prompts, provider and runtime records.
- [ ] Session quotas of R9 (lanes 16/owner, 64/session, 4 096 entries, 64 MiB, 1 MiB per body) — provisional values to confirm.

### G5 Longevity (ask before the 72 h run)
- [ ] L-01…L-10.
- [ ] 10 000 turns; 10 000 sessions; 1 M records; 32 concurrent sessions.
- [ ] 72 h sustained run — **separate approval**.
- [ ] 1 000 Worker kills; 100 Engine kills; 1 000 forget/restore races; resource stabilization.

### G6 Security and operations
- [ ] S-01…S-08.
- [ ] Console and observability: unsettled intents, pending approvals, horizon, reclamation.
- [ ] Backup and DR: RPO ≤ 15 min, RTO ≤ 60 min, Engine back within 60 s.

### G7 Release
- [ ] R-01…R-08.
- [ ] Production manifest: component commits, package hashes, image digests, schema and config versions.
- [ ] Clean install, upgrade and rollback.

### Phase I gate, then Phase II
- [ ] Qualification evidence presented; explicit user approval.
- [ ] Desktop (Electron, signed installers; needs Apple Developer ID, Windows certificate, Mac and Windows machines).
- [ ] Standalone (web UI, Compose, systemd, TLS, logs, metrics, health).
- [ ] Cluster (OCI images, Helm, Kubernetes).

---

### SDK (review of 2026-12-16, through the SEL executors)
The SEL is written wholly in the declarative Program API: no hand-built steps, codecs or Level-1
programs. Generic gaps, to fix in the SDK (not the SEL):
- [ ] SDK-A: one stated rule for effects in transition bodies (sdk.md §5 and §7 read two ways); document how often guards and bodies run; expose `tx.right`, `tx.n` and the lease on the transaction instead of ambient `current()`.
- [ ] SDK-B: a `RetryLater(after_ms)` signal, so a backend's "try later" is not counted as a program failure; failure logs with tracebacks.
- [ ] SDK-C (external SDK-02): per-commit budgets (messages, steps, bytes, time), continuing in the next commit; an oversized commit is retried with backoff and never shrinks.
- [ ] SDK-D (SDK-01): a hung activation keeps its worker slot; slot reclamation or process supervision.
- [ ] SDK-E (SDK-04): state schema versions and migration (`worker-package.md` lists them as not implemented).
- [ ] SDK-F: public replacements for the private internals the SEL uses (`_omitted`, `_field_codecs`, `_invariants`, `_initials`, `_rules`, `entelia.rules`); an in-process test driver (`settle`) instead of seven copies in the SEL's tests.
- [ ] SDK-G (SDK-06/07): metrics and tracing in the runtime; an SDK↔Engine compatibility statement per release.
SEL-side follow-ups: typed nested state in the Agent; `Server`'s duck typing on `low`; the gateway on `ExternalClient` with `expected_generation`.

## 5. Decisions waiting for the user

1. Engine beta version and tag (not before the user asks).
2. ~~F-02 and F-05~~: done in Formal at `1912d7b`, which is frozen.
3. The R9 quota values (kept provisionally); the performance bar, RPO and RTO above.
4. The 72 h run, when G5 is reached.
5. Approvals of the four proposals: SEL-03 revision 2, SEL-04, package switch with Engine E-10, SDK P0 (its §7 questions).

## 6. Known caveats

- **Workspace W0.** The final Formal v0.1.2 (`1912d7b`) allows the scope of a closed end to be
  removed, which the preliminary release did not. Whether the SEL's `Forgets` meets the final W0 is
  still to be checked.
- **SEL-03 §5 Formal text** is superseded by the SEL10 contract of the final Formal v0.1.2. The
  implementation follows its points: identity and responder last as long as the T0 record entry;
  SEL-18 uniqueness is over the whole retained history; the asker's `responders` is apart from
  U's own policy.
- The directive's "Where things stand" (F.7) predates the releases of 2026-12-16: Formal is
  released, the Engine merged as a beta, E-01 done.
- Performance figures are single runs until E-08.
- The deployment results of §3.3 are functional, not qualification: nothing has run on the
  reference deployment of E for the F.7 gates.
- External prerequisites not yet supplied: an Anthropic key; macOS and Windows machines; signing
  credentials (Phase II).

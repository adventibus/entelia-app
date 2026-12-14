# Entelia Phase I — completion matrix

The evidence behind every Phase I requirement ([`production.md`](production.md),
[`implementation-directive.md`](implementation-directive.md)). Status terms:

- **implemented** — code exists; **verified** — tests show it (named, with results);
- **qualified** — shown on the reference deployment of E (none yet); **released** — none;
- **open** — not met; **finding** — a defect found, with its evidence.

Nothing here is qualified or released. Last update: 2026-12-14 (entelia-sel `chore/executor-packages`; full suite with MinIO, Dex, OpenBao and the artifacts, default oracle guard on entelia fix/oracle-shared-state: 240 passed, 2 skipped, 47 histories conform; after 2cf790e: 237 passed, 6 skipped (artifact and real-model tests run apart: 4 and 1 passed), 48 histories).

## A — construction and conformance review

| Requirement | Status | Evidence / note |
|---|---|---|
| Tool record monotone (SEL4 T0), also when a returned channel closes | verified | `Returned` removes nothing; `tool_records` checker strict again (the 2026-12-12 deletion exception withdrawn); `test_conversations.py` (channels closed, records kept, history conforms) |
| Rule-level SDK enforcement vs history checks vs external hypotheses kept apart | implemented (docs) | `entelia-sel/docs/verification/conformance.md` §1.1–§1.3; review of every program against it: open |
| Capability provenance, ownership, Session membership, confinement | verified (checkers) | `table_granted`, `confinement`, `session_flows` (SEL-21) on every deployment history; SEL-21 caught the shared subagent provider (fixed: per-session provider) |
| Checker changes made during B, for review | finding (to review) | (1) `_declared_init` accepts a per-conversation `home` under the target's `home/conversations/` (U's documented construction); (2) `member_records` skips a member whose environment end is back at its registry (outside SEL-12's `EnvKept` hypothesis); (3) `ingress` extended to conversation requests (an addition). (1) and (2) adapt a checker to an implementation and need explicit approval or a change of construction |
| Scoped Worker credentials; Worker/user/admin privilege separation | implemented (A5) | earlier A5 tests; re-review: open |
| H_NR limitations (suspension, lease expiry, network interruption, revoke, restore) documented and tested | open | documented in part (conformance.md, H_NR suspend gap); tests: open |
| Oracle memory scaling | the history oracle checks every deployment within the test guard | resolved (on a branch) | entelia fix/oracle-shared-state 07d286b: payloads and record steps shared between the search's clones (transcription unchanged): 22 MB history 4.27 GB → 357 MB, 4.0 → 1.5 s, byte-identical report; engine tests (Rust 154, SDK 327, system 13, examples 11) pass; SEL suite at the default 4 GB guard: 217 passed, 37 histories. Branch based on feature/journal-delta; not merged (no PR opened). Same commit: the recorder binds its own ports (a port race seen in a full run) |

## B — General Agent

| Requirement | Status | Evidence / note |
|---|---|---|
| Workspace required for readiness, subagents included; acquisition in the init graph | verified | `InitReady = EnvReady ∧ WorkspaceReady ∧ ModelReady ∧ DiscoveryReady`, LocalView ownership via `ready`; `no workspace` failure; `test_the_workspace_is_required_for_readiness`, `test_provisioning.py` (refused without one) |
| Transcript identity correct across Worker replacement and Engine restore | verified (program level) | content-addressed hash chain, head in committed state; `test_a_restore_never_overwrites_the_archived_transcript` |
| Archive before discard | verified | invariant `archived_before_discarded` at every rule |
| Complete Model request bounded (system, skills, schemas, summary, window, output reserve; Model's own limits) | verified (program level) | `harness.fits`; `test_the_complete_request_is_bounded_…` |
| Pending messages, summary, uncertainty, results bounded; backpressure; archive-failure behaviour | verified (program level) | `busy`, `too_long`, `context_full`, `uncertainty_limit`; tests in `test_agent.py` |
| Skills via Workspace, progressive, search instead of silent cut-off | verified | `skill__search`, load by name; `test_skills_beyond_the_index_…` |
| Rediscovery in a long-lived conversation | verified (program level) | `refresh` (Discovery subgraph re-run); `test_a_refresh_rediscovers_…`; through U: relayed (deployment test: open) |
| Multiple outstanding calls, arbitrary order; refused/uncertain distinguished; no repeat of uncertain (alias, new key) | verified | `test_agent.py` (parallel, uncertain by digest) |
| One Agent per conversation; Stop, Close, End distinguished | verified | `test_conversations.py` |
| Subagent: genuinely narrowed authority | **open** | narrowed only in the Workspace; Auth (same principal) and Registry (the session's whole table) are not; agent.md §5.7 table |
| Subagent cleanup for failed, interrupted, partially initialized children | partly verified | refused narrowing/derive → child told to close; interrupted/partial: open |
| Explicit limits (inference steps, tool calls, concurrency, context, delegation depth) | verified | `LIMITS` incl. `turn_inferences`; tests |
| Every commit boundary: repeated computation, replacement Worker | verified (program level) | `test_recovery_at_every_commit_boundary_of_a_full_conversation` |
| 200-turn conversation: Agent state bounded | verified (program level) | 200 turns, committed state max ≈ 24 KB, flat from turn 20; Model requests ≤ ≈ 25 KB |
| 200-turn conversation: complete durable state in a deployment | **finding — release-blocking** | at 100 turns: journal 648 MB / 1,934 records (quadratic), Model Tool record 1.7 MB (17 KB/inference: whole requests kept, T0), U state 65 KB (≈ 630 B/turn, I0); 200 turns exceed 10 GB; test opt-in (`ENTELIA_LONG=1`). Needs decisions: Tool record representation, record retention (Formal), physical journal encoding |
| Engine: chunked journal steps (store-sqlite v3) | implemented, verified (engine workspace tests pass) | entelia `feature/journal-delta` 9196e1b: the stored journal at 100 turns is 55.6 MB, against 647 MB logical; the logical journal is unchanged by design and still exceeds the test's 10 GB cap at 200 turns |
| Subagent authority | verified at every level: Workspace (narrowed end), Auth (restricted derive), registry (the child's own R_c) | entelia-sel a986821, f43add4; program and deployment tests; full suite 132 passed, 23 histories conform |
| Refresh through U; subagent cleanup | verified | entelia-sel 6558cbc (deployment refresh; refused narrowing or derivation; Stop of a running child) |
| Tool record release (SEL4 T0′) | implemented, verified (approved 2026-12-14) | entelia-sel f961d88: checker enforces T0′ exactly; 132 passed, 23 histories conform; 200 turns within 10 GB (Model record 1–3 entries; journal 336 MB at 200 turns) |
| 200-turn durable state | **open**: U's record grows ~640 B/turn; history 888 MB is over the oracle cap, so not oracle-checked | entelia-sel 34781b2; fix proposed: `docs/spec/proposals/ingress-record-release.md` (SEL7.3 I0′); **on hold** by decision 2026-12-14 |
| Lean draft for T0′ | **draft only — not Formal conformance** | entelia-sel 57ddb6b `docs/spec/proposals/ToolRelease.lean`: two lemmas (monotone when no release is read; no entry created below `low`). Not proved: whole-history no-re-execution under T0′, the caller's release obligation (never release an outstanding key), the link to the existing SEL4 theorems. To be completed and applied in entelia-formal |
| Model requests by reference (decision 2026-12-14) | implemented, **not merged** | entelia-sel `feature/model-requests-by-reference` 62d04de. Both prerequisites now exist (chunked journal 9196e1b; T0′ f961d88); with T0′ the Model's record is already 1–3 entries, so requests by reference is no longer needed for the bound. To be re-measured, or dropped |
| Real model (gpt-oss-20b via OpenRouter) | verified | `test_real_model.py`, in the full suite with `ENTELIA_REAL_MODEL=1` |

## C. Backend integration (started 2026-12-14, by decision)

| Item | Acceptance (production.md C) | Status | Evidence |
|---|---|---|---|
| C2 S3 adapter (`S3Storage`) | the same contract suite on a filesystem and on MinIO | **adapter verified (Linux); C2 not generalized** | entelia-sel ba7fee6: `test_storage_contract.py` (local + MinIO), an S3 deployment conversation (oracle-checked). The backend is still chosen Worker-wide (`runtime.backend("storage")`) |
| C2 immutable transcripts and artifacts | create-once writes on both backends; no archived event replaceable | implemented, verified | entelia-sel c0df5dd: `exclusive` write (hard link / conditional PUT), race test with one winner on both; the transcript archive uses it; 163 passed, 24 histories conform |
| C2 path-escape suite on macOS and Windows | the contract suite on those platforms | not started | needs those machines (external prerequisite) |
| C2 attachment materialized for a Sandbox run | invalid attachments refused before execution | implemented, verified | entelia-sel 2f26242: `entelia_sandbox.attachment`, refused `not_attachable` before running (4 cases); still a per-run scratch copy |
| C1 Model (Anthropic, OpenAI-compatible, usage, limits, errors) | real-service smoke tests | partly: OpenRouter (OpenAI-compatible) verified | `test_real_model.py`; Anthropic key not supplied |
| C2 executor-selected storage targets | each Workspace executor selects its target (driver + resource identity); one Worker serves filesystem and S3 executors together; a replacement Worker with the same resources continues; unresolvable → no answer, no fallback | implemented, verified (program level, MinIO) | entelia-sel 2f26242: `entelia_workspace.targets`; `test_one_worker_serves_executors_of_different_backends`; the S3 deployment selects `storage_driver: s3`. Not yet: a deployment with two Workers on one backend, Worker replacement in a deployment |
| C2 several Workers on one backend; Worker replacement | a replaced Worker reaches the same resource, the target kept in the executor | verified (deployment, MinIO) | entelia-sel b538e35: a second tools Worker on the same bucket takes over after the first is killed; its commits are in the history; the Workspace targets unchanged; the file written before is read after |
| C2 filesystem security and durability | TOCTOU-safe confinement (no symlink race), resource root confinement, fsync durability contract, mutable vs immutable contract, effect class under concurrent writes and retries | implemented, verified (Linux) | entelia-sel 89d1852: descriptor walk with O_NOFOLLOW (no link followed); a swap-race test that the previous implementation fails (it leaked another user's file) and the new one passes; fsync of file and directory; contract in `backend.py`. Not yet: macOS/Windows (external prerequisite: those machines) |
| C3 container runtime (per run) | isolation as bubblewrap | implemented, verified (Linux, docker) | entelia-sel 2f26242: `ContainerRuntime`; isolation tests; a deployment task in a container over S3, oracle-checked; 173 passed, 25 histories conform |
| C3 Sandbox runtime lifecycle | provisioning, scoped attachment refused before execution when invalid, persistent identity, execution, observation, cancellation, recovery, disposal | implemented, verified except as open | entelia-sel a602096, 33518fc: persistent runtimes on process/bwrap/container; asynchronous runs (start/poll/cancel) on all three, cancel stops the process group (the container's too) and the run is answered cancelled, never not-run; a run outlives its Worker and the replacement polls it; runtime loss recorded (runtime.lost) and recreated from the Workspace. 3f1927d: the session's end disposes its Sandbox (configured end call, made by U before end is answered), and disposal kills every started run (a never-polled run no longer outlives it). Open: an Agent's Stop does not cancel runs it started (they end at the session's end); disposal when the last end closes without an end; pod driver; runtime on another host; waiter liveness by pid only |
| C4 MCP: stdio and Streamable HTTP, executor-named servers | servers named by the executor, transport by the Worker; no fallback; lost calls uncertain | implemented, verified | entelia-sel ca72184: tests against the official MCP SDK server (JSON and SSE); a deployment task over HTTP (oracle-checked); 195 passed, 28 histories conform |
| C4 MCP OAuth | consent through Interaction, tokens through Auth, never in state or journal | implemented, verified (approved 2026-12-14) | entelia-sel 36d6b95: PKCE flow, one-use state, refresh, revocation → new consent, principal isolation, registration opt-in; deployment flow and refusal; secret scan of decoded history, states and logs finds none (positive control); 200 passed, 30 histories conform. Not yet: an external IdP, RFC 7009 revocation |
| C4 persistent MCP sessions (connection lifecycle) | sessions reused, isolated by credential, reopened, closed | implemented, verified | entelia-sel 4306d18: HTTP session per (URL, credential digest), 404 → new session and the call run once, idle close with DELETE, dropped after Uncertain; stdio process per (server, credential), reopened after dying; tests in test_mcp_http.py |
| C5 OIDC sign-in | ID tokens of a real issuer verified at the gateway | implemented, verified (Dex v2.46.1) | entelia-sel fd3c595: JWKS from discovery (issuer checked), iss/aud/exp/iat/sub, alg allow list; refused: another audience, another issuer, forged payload, unsigned, expired; deployment sign-in and isolation. Open: tenant membership from IdP groups; key rotation under load |
| C5 external credential vault | secrets and references outside the Workers' files | implemented, verified (OpenBao v2.7.3) | entelia-sel 25d7e8a: KV v2, AppRole limited to entelia's paths, re-login on expiry, grants written once (cas=0), revoke; every secret reader (model, MCP, OAuth client) through the bound store; a deployment with no secrets file; an unreachable store refused before anything runs. f13cd7a: OAuth pending authorizations, tokens and registered clients in the bound store too (one-use take: rename on files, check-and-set on OpenBao; 8 concurrent takers, one wins); a deployment with OAuth on OpenBao writes no OAuth file. Open: Vault-native dynamic secrets |
| C5 scoped credentials | issuer, resource, principal, scope, expiry | implemented, verified | entelia-sel 1fbc073: grant record, owner-only files, expiry; the Agent replaces an expired reference once (refusal in the history); OAuth references resolve to their own principal's token only |
| C5 multi-user and tenant policy | one principal's capabilities never reach another's session | implemented, verified | entelia-sel 06ba676: tenants in Allow; delegation bounded by tenant at gateway and U; contract checks on the deployment's own policy; confinement/table_granted on every history |
| C5 secret scan | states, journal and logs | verified | entelia-sel 751f9d7: every deployment test scans its recorded history (CBOR decoded), states and every log for every configured secret, the assertion key, OpenBao's secret id and root token; positive control in the OAuth test; 34 histories, none found |

## D. Package and system composition

| Requirement | Checked by | Status | Evidence / open |
|---|---|---|---|
| D manifest and initialization descriptor | an independent contract; a type created without its code | implemented, verified | entelia-sel test_descriptors, test_third_party: descriptors current and equal to the programs' own initial states; types created where only their metadata is (catalog) |
| D artifacts | real wheels with native dependencies and a lockfile | implemented, verified | entelia-sel de0c07e scripts/artifacts.py: wheels for the SDK, entelia-std and every package; one hashed lockfile per Worker environment (cryptography, cffi, botocore; pypdfium2 for acme-pdf); install with --require-hashes. Open: no package index or signing; versions all 0.1.0 |
| D installation and hosting | each package in its own environment; a Worker runs only those selected | implemented, verified | de0c07e: @pytest.mark.artifacts, every Worker from its own environment; each imports its packages, std and the SDK from itself and finds no other standard package. core and session share one environment (std.sessions has no descriptor) |
| D discovery | real registry descriptions and operation schemas | implemented, verified | the Agent's catalog is built from the registered descriptions; 46b8a21: a tool found by its package's operation description, never by name |
| D provisioning | executors made at run time only from an authorized registry | implemented, verified (earlier) | test_provisioning, test_third_party (composition into a non-Root registry by ordinary calls) |
| D replacement, upgrade | execution continues across a Worker replacement; an upgrade keeps existing types, states and pending operations | implemented, verified | replacement (C2 rows, test_packages); entelia-sel d4d80de the package lock (approved proposal): upgrade committed only if compatible (state versions accepted, operations kept, schemas not narrowed); the old Worker leaves, the new version serves the same executor; incompatible upgrade refused. Open: a pending call held across the upgrade itself |
| D uninstall, restore | an artifact still needed is never removed; a restore checks versions and resources | implemented, verified (restore check without an Engine restore) | d4d80de: uninstall refused while the plan names the type or executors exist (the count is the caller's reading of the store); Workers refuse files not the locked ones; check-lock fails a lock whose wheels are missing. Open: an end-to-end Engine restore to an older lock |
| D User API | sessions, conversations and history, follow-ups, Stop, prompts and approvals, files, settings; streamed output marked as not committed; administration apart | implemented, verified | sessions, requests (task, open, message, stop, close, refresh, end, delegate) and prompts through the gateway; entelia-sel 94a4dd2 files (read, write with bytes, list, stat, delete) through the session's own workspace scope, with its contract; 6d666e4 history = the Agent's archived transcript read with file. 597c4a4 settings (the target's overrides only; contract-checked); 2cf790e streamed output (approved side channel: HMAC stream credential, server-sent events marked committed: false, in memory only; verified with the real model); administration apart from users tested (users' tokens refused for the admin alias; no gateway route). Open: nothing of the listed functions |
| D extensibility check | an independent developer's package, built with the SDK, installed elsewhere, hosted by its own Worker, composed and used by the General Agent with no change to Entelia or SEL | implemented, verified (same host) | entelia-sel 46b8a21: examples/acme-pdf (PDFium), wheel + hashed lockfile + own environment; composed by the definition, granted by policy, found by description, used on a user's PDF read as bytes; no SDK/SEL file names it. Open: on another machine |

## E. System integration and qualification (started 2026-12-14)

The reference deployment is entelia-sel `deploy/reference`. `launch.py` runs independent
processes and containers, with no orchestration framework of its own:
- the engine binary, initialized from M0;
- MinIO;
- Keycloak 26.4, with an imported realm;
- the gateway, with OIDC;
- the official SDK's MCP server over HTTP;
- one Worker per artifact environment, the Model pool in a container (another network host)
  installed from its hashed lockfile.

`scenarios.py` is the test client. It goes through Keycloak and the gateway, and checks every
scenario by committed data (the archived transcript, the Engine's executors and journal), never
by the model's wording. The model is gpt-oss-20b via OpenRouter.

| Requirement | Checked by | Status | Evidence / open |
|---|---|---|---|
| E reference deployment | Compose or independent processes, Workers on more than one machine; inference API, MinIO, filesystem, container runtime, Keycloak, MCP servers; clients: test client, CLI, gateway, Console | partial | d231e5f launch.py (up/down/kill/start by process id and container name; secrets from the environment, owner-only, never passed to processes not given them). Open: Workers on another machine (a container on the same machine so far); the CLI and the Console as clients |
| E1 built from a minimal M0 | the bootstrap from M0 | passed | s1: every bootstrap step done |
| E2 session through real user authentication | Keycloak | passed | s2: password grant; a bad token refused |
| E3 Workspace and Model | real backends | passed | s3: `workspace__read` on MinIO, the answer from the file |
| E4 Skills discovered | a SKILL.md in the Workspace | passed | s4 |
| E5 independent package tool and remote MCP tool | acme/pdf; MCP over HTTP | passed | s5: `docs__text` (page 2's text answered), `mcp__word_stats` by exact name. Found, by replaying a real request from the journal: gpt-oss writes `{…}}` and leaks format tokens into tool names (`docs__text<|channel|>commentary`). The turn ended as backend_error; both are now read, other damage is still refused |
| E6 Sandbox with a scoped Workspace | bwrap | passed | s6. Found: an empty `dir` was refused out_of_scope; fixed (2bb3e2a) |
| E7 subagent | delegation | passed | s7: the subagent given `workspace__read` counts the lines. Found: `tools: []` gave it no tool; the description fixed (d231e5f) |
| E8 Workers and backends replaced or killed | SIGKILL of the Agent, Sandbox and Model Workers, docker kill of the Model's container, MinIO killed, all started again during a Sandbox command | passed | s8 |
| E9 work resumes; uncertain effects | the message completes; the command ran once (/proc); the uncertain call reported | passed (after the approved fix, f7cab77) | Found: the model ran the uncertain command again through `sandbox__start`. Approved fix, effect groups: the decline key is (service, group, input), and the uncertain result tells the model to ask the user. s8 passed 3/3 and in the full run. A reworded command is another effect (documented in agent.md) |
| E10 long conversation bounded | 30 real turns with tools, the window lowered by the user's settings | passed | s10: every turn's Agent state within the bound from its limits (max 10.6 KB of 33.8 KB); about 90 Model requests, max 9.2 K chars (bound 64 K); the journal +16..60 records per turn. A statistic over real turns proved noise (11 KB turns); the strict no-growth check is the scripted 200-turn test's |
| E11 contracts after a package update, an Engine restart and a restore | acme/pdf 0.2.0; SIGKILL of the engine; `/v1/admin/restore` to before the upgrade | passed | s11: the 0.1.0 Worker leaves, 0.2.0 serves; after the restart and the restore (generation 0 → 1, lock 0.1.0 again, the Workers follow) the package answers in the same session in every stage (the exact text when the model copies the data right, reported); contract checks over the window (254 records). Found: acme-pdf raised on a PDF whose pages do not load, so the Worker retried it without end and the executor's callers waited. The package now answers not_a_pdf, and the rule is in its README |
| E backend combinations | each scenario on several real backend combinations | open | one combination so far (S3/MinIO, bwrap, OpenRouter gpt-oss-20b, MCP over HTTP) |
| E full runs | every scenario on one fresh deployment | passed s1–s10; s11 on its own fresh deployment | entelia-sel f7cab77; the full suite with artifacts at that commit: 246 passed, 2 skipped, 49 histories |
| E security and authority | tenant isolation, Worker trust boundaries, secrets never in states, journal or logs | partial (suite) | in the test suite (C5, D rows); not yet on the reference deployment |
| E performance and operational limits, failure injection, backup | — | open | Operational hazard found: an exception from a `read` Tool's invoke is retried on the same request, so one bad input blocks that executor for everyone. The contract is now documented for package authors; detection (repeated failures) is open |


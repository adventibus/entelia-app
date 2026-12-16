# desktop/

**Status: parked, work in progress (2026-12-12).** The first production target is the desktop app
(`docs/plans/desktop-production.md`), but its phases P1–P3 (SEL construction and conformance, the
General Agent, the backends) come first. Work here resumes at P4/P5.

What exists:

- `../common/runtime` (`entelia_local`): the local runtime. It starts the Engine, the SEL Worker
  pools and the gateway, and bootstraps the standard system from `M0` on the first run. Checked by
  hand on Linux: a first run, a restart that keeps the sessions, and a task answered by an
  OpenAI-compatible endpoint the user configured.
- `src/paths.js`, `src/runtime-process.js`: where the parts are (packaged or development), and the
  supervisor of the runtime (process group, backoff). Not yet wired into an Electron window.

Known gaps for P5: Windows needs a Job Object so the runtime's children cannot outlive it, a
bundled Python, and per-OS Engine builds.

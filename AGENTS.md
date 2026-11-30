# Rules for this repository

entelia-app is the UI of entelia: one React bundle, served by one Node server, packaged as a desktop app
(which also supervises the engine's process group) and as a server pod.

- The UI is a client of the engine's management API (`/api`) only. It never knows its packaging except through
  `/api/capabilities` (`process_management`, `runtime_config`).
- Both packagings run `server/src/server.js`. Desktop-only behaviour is a hook passed to it (runtime handler,
  launch secret, token), never a separate server.
- The supervisor never leaves a process behind: each child in its own process group, stopped as a group; the
  reaper and group.json cover crashes. Tests in `desktop/test` prove it; keep them passing.
- Design follows macOS (Human Interface Guidelines): sidebar + one 52 px toolbar per pane, tables with an
  inspector, sheets and alerts, status as a dot beside its word, one meaning per hue). Colours, sizes and type
  come from `ui/tokens.json` via `ui/scripts/tokens.mjs`; never hand-edit `ui/src/styles/tokens.css`.
- Motion: CSS transitions on transform/opacity only, `cubic-bezier(0.23, 1, 0.32, 1)` to enter, nothing animates
  from the keyboard, every animation has a reduced-motion variant, controls have no hover tint.
- Dependencies are pinned exactly and must be at least 14 days old (`node scripts/check-lock-dates.mjs`).
- Files stay small (about 400 lines at most); comments state constraints, not history.
- Tests need no model key. The live end-to-end project is read-only: it never answers, resolves or changes
  anything on the engine it points at.

## Branches and versions (the same in entelia and entelia-app)

- `main` is release history only: one commit per release. Never merge a feature, fix or docs pull
  request into `main`, never push to it. Work goes to `develop` through pull requests from
  `feature/*`, `fix/*`, `docs/*` or `chore/*` branches.
- A release squashes `develop` into one commit on `main`, tagged `vX.Y.Z`, only when the maintainer
  asks for it. Never bump a version, tag, or publish a release otherwise.
- A version change updates every component together (see CONTRIBUTING.md); the release workflow
  refuses a tag whose versions disagree.

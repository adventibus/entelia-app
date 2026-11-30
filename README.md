# entelia-app

The app for [entelia](https://github.com/adventibus/entelia), the engine for durable agents. One UI, two
packagings:

- **Desktop** (Electron): the app runs the engine and your workers on this machine as one process group. It
  starts them, restarts them when they exit, shows their logs, and stops the whole group when it quits — also
  when it crashes or is killed. It reads the same `runtime.yaml` as `entelia runtime`.
- **Server** (`ghcr.io/adventibus/entelia-app`): a pod beside the engine that serves the UI and proxies `/api`
  to it. Kubernetes runs the processes, so the UI shows no process controls. The entelia Helm chart runs it
  with `--set app.enabled=true`; the Compose bundle with `--profile app`.

Both packagings run the same server code (`server/`) and the same UI bundle (`ui/dist`). The UI only calls
the engine's management API and learns what exists from `/api/capabilities`. It needs an engine that speaks management API v1
and worker protocol 1 (entelia 0.0.1; another engine gets a clear message) and stays current through one
event stream (`/api/events`, server-sent events with a long-poll fallback) instead of polling.

## Run it

```bash
npm ci
npm run build                               # the UI bundle (ui/dist)

npm run desktop                             # the desktop app (Electron)
node desktop/src/headless.js                # the same process group without a window; prints a launch URL
ENTELIA_URL=http://127.0.0.1:8080 npm start -w server   # the server, against an engine (http://127.0.0.1:8790)
npm run dev                                 # UI development: Vite with /api proxied to $ENTELIA_URL (default :8765)
```

The desktop app keeps its files in its user-data folder (or `$ENTELIA_APP_HOME`): `runtime.yaml`, `token`
(the engine's admin token, created on first launch), `logs/`, `group.json`, and the engine's `data/`.

```yaml
# runtime.yaml (the first launch writes the engine part)
engine: {data_dir: data, port: 8780}    # optional binary: ./path/to/entelia-engine
python: /path/to/python                 # optional; replaces a leading `python` in worker commands
workers:
  - name: agents
    command: [python, -m, entelia, worker, --agents, mypkg.agents, --effects, mypkg.effects]
    replicas: 1
```

The engine binary comes from `engine.binary`, `$ENTELIA_ENGINE_BIN`, the copy bundled with the app, `PATH`,
then `~/.entelia/bin`. Workers get `ENTELIA_URL` and `ENTELIA_TOKEN`. **Add Worker…** in the app adds to the
group and saves `runtime.yaml` (saving drops comments in that file).

Only the app's own window reaches the process group and borrows the engine token: it opens a one-time launch
URL that sets an HttpOnly cookie, and the server refuses other Host headers.

## Build

```bash
npm run dist -w desktop                     # desktop/dist: AppImage (Linux x64), dmg+zip (macOS arm64), NSIS (Windows x64)
docker build -f deploy/Dockerfile -t entelia-app .
```

`npm run dist` downloads the standalone engine named in `desktop/package.json` (`entelia.engine`) from the
entelia release, or copies `$ENTELIA_ENGINE_BIN`.

## Test

```bash
npm run typecheck
npm test                                    # server (node:test), UI (vitest), desktop supervisor (node:test)
npx playwright test -c tests/e2e/playwright.config.ts --project live        # read-only, against ENTELIA_URL (default :8765)
ENTELIA_ENGINE_BIN=… ENTELIA_PYTHON=… ENTELIA_REPO=… \
  npx playwright test -c tests/e2e/playwright.config.ts --project standalone  # its own engine and worker
node scripts/screenshots.mjs                # every page, light/dark, 1440/1024/760/420 px → shots/
node scripts/record-demos.mjs OUT_DIR       # demo videos, each on its own temporary deployment
node scripts/check-lock-dates.mjs           # no dependency published in the last 14 days
```

Playwright uses the installed Chrome (`channel: "chrome"`). `ENTELIA_REPO` is an entelia checkout (for
`examples/quickstart.py`) and `ENTELIA_PYTHON` a Python with entelia installed.

## Layout

| | |
|---|---|
| `ui/` | React + TypeScript + Vite; Base UI, cmdk, react-virtuoso, zustand, clsx; CSS from the design tokens |
| `server/` | Node HTTP server, no dependencies: static files, `/api` proxy, desktop hooks |
| `desktop/` | Electron main process, the process-group supervisor and its `/api/runtime` endpoints, packaging |
| `deploy/` | the server image |
| `tests/e2e/` | Playwright: `live` (read-only) and `standalone` |

MIT licensed.

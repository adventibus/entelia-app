# Contributing

## Branches

The repository follows GitHub Flow, the same in adventibus/entelia and adventibus/entelia-app:

| Branch | What |
|---|---|
| `main` | the default branch: always builds and is releasable; every release is a tag `vX.Y.Z` on it |
| `feature/<name>`, `fix/<name>`, `docs/<name>`, `chore/<name>` | one change, short-lived, merged into `main` by a pull request |
| `release/X.Y` | only when an older line needs a patch: cut from its last tag, patched, tagged `vX.Y.Z+1` |

`main` takes no direct pushes; changes go through pull requests that pass CI.

## Releasing

1. Release the engine first: the tag `vX.Y.Z` on adventibus/entelia (the desktop apps bundle its
   standalone engine).
2. In a pull request to `main`: set X.Y.Z in `package.json`, `ui/`, `server/` and `desktop/package.json`
   (`npm version X.Y.Z --workspaces --include-workspace-root --no-git-tag-version`) and
   `desktop/package.json` `entelia.engine`.
3. After it is merged, tag `vX.Y.Z` on `main`: the release workflow checks the versions and the engine
   release, pushes the server image and attaches the desktop apps to the GitHub release.

## Checks

CI (`.github/workflows/ci.yml`) is light: the lock dates, the types, the UI build. Run the tests
locally before a pull request:

```bash
npm test
npm run e2e        # needs an engine (ENTELIA_URL, or ENTELIA_ENGINE_BIN for the standalone project)
```

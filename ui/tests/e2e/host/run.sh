#!/bin/bash
# The real system behind the built UI, until UI_HOST_STOP exists or the parent is gone.
# SEL: an entelia-sel checkout whose gateway has GET /v1/me and /v1/sessions; VENV: its environment.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${ENTELIA_ROOT:-$HOME/workspace/entelia}
SEL=${SEL:-$root/entelia-sel-appapi}
VENV=${VENV:-$root/entelia-sel/.venv}
cache=${UI_CACHE:-$HOME/.cache/entelia-ui}
export ENTELIA_SERVER_BIN=${ENTELIA_SERVER_BIN:-$root/entelia/target/debug/entelia-server}
export ENTELIA_ORACLE_BIN=${ENTELIA_ORACLE_BIN:-$root/entelia/target/release/oracle-check}
export TMPDIR=$cache/tmp PYTHONDONTWRITEBYTECODE=1
export UI_DIST=${UI_DIST:-$here/../../../dist} UI_HOST_READY=${UI_HOST_READY:-$cache/host.json} UI_HOST_STOP=${UI_HOST_STOP:-$cache/host.stop}
paths="$here:$SEL/tests:$SEL/std/src:$SEL/conformance/src"
for p in "$SEL"/packages/*/src; do paths="$paths:$p"; done
export PYTHONPATH="$paths"
mkdir -p "$TMPDIR"
rm -f "$UI_HOST_READY" "$UI_HOST_STOP"
exec systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 \
  "$VENV/bin/python" -m pytest -q -p entelia.testing -p no:cacheprovider --basetemp "$cache/host" -c /dev/null --rootdir "$here" "$here/test_host.py"

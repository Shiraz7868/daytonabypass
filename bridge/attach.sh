#!/usr/bin/env bash
# Dayzero one-shot attach script — runs once on the Daytona sandbox over SSH.
# The bridge replaces __DAYZERO_CMD_B64__ with your ATTACH_COMMAND (base64).
# Nothing here loops, daemonizes, or survives after the script exits.
set -euo pipefail

B64='__DAYZERO_CMD_B64__'

if [ -z "$B64" ] || [ "$B64" = "__DAYZERO_CMD_B64__" ]; then
  echo "[dayzero] attach command not configured (set attachCommand in config.json)" >&2
  exit 2
fi

if ! command -v base64 >/dev/null 2>&1; then
  echo "[dayzero] base64 is missing on the target" >&2
  exit 2
fi

CMD="$(printf '%s' "$B64" | base64 -d)"
echo "[dayzero] target: $(hostname 2>/dev/null || echo unknown) · user: $(id -un 2>/dev/null || echo unknown)"
echo "[dayzero] running attach command once"

set +e
bash -lc "$CMD"
rc=$?
set -e

echo "[dayzero] attach command exited $rc"
if [ "$rc" -ne 0 ]; then
  exit "$rc"
fi

echo "DAYZERO_ATTACH_OK"

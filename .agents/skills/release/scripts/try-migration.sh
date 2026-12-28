#!/usr/bin/env bash
# Runs the built daemon on a copy of the live data, compares what it holds, then lets the live version read the result
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
live="$HOME/.babavoss"
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
mkdir -p "$copy/state" "$copy/dist"
sqlite3 -readonly "$live/state/babavoss.db" ".backup $copy/state/babavoss.db"
cp -r "$live/dist/." "$copy/dist/"

held() {
  sqlite3 "$copy/state/babavoss.db" \
    "SELECT session_id, name, title, skill, schema, hash, gen, workdir, state, created_at, updated_at FROM sessions ORDER BY 1;
     SELECT count(*) FROM events; SELECT count(*) FROM journals; SELECT count(*) FROM snapshots; PRAGMA integrity_check;"
}

# Starts a binary on the copy, waits until it lists the sessions, and stops it.
serves() {
  BABAVOSS_DATA="$copy" BABAVOSS_DIST="$copy/dist" BABAVOSS_PORT=0 "$1" serve >"$copy/log" 2>&1 &
  local pid=$! ok=1
  for _ in $(seq 100); do
    port=$(sed -n 's/.*listens on http:\/\/127.0.0.1:\([0-9]*\).*/\1/p' "$copy/log")
    if [[ -n $port ]] && curl -sf "http://127.0.0.1:$port/__api/sessions?all=1" >/dev/null; then ok=0 && break; fi
    sleep 0.05
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  ((ok == 0)) || cat "$copy/log"
  return "$ok"
}

before=$(held)
serves dist/babavoss || { echo "the new build does not start on the live data"; exit 1; }
if [[ $(held) != "$before" ]]; then
  diff <(echo "$before") <(held) | head -20
  echo "the new build changed what is saved"
  exit 1
fi
echo "the new build keeps every session"
if serves "$HOME/.local/bin/babavoss"; then
  echo "the live version can read the result: to go back, the old binary is enough"
else
  echo "the live version cannot read the result: to go back, the data has to go back too"
fi

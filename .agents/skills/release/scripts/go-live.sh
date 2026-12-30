#!/usr/bin/env bash
# Backs up the live binary, unit and data, updates to the newest release, and holds the binary against its checksum
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
live="$HOME/.babavoss"
bin="$HOME/.local/bin/babavoss"

if [[ $("$bin" update --check) == *"is the newest version"* ]]; then
  "$bin" version
  echo "nothing newer is released"
  exit 0
fi

backup=".local/backups/live-$(date +%Y%m%d-%H%M%S)-$("$bin" version | awk '{print $2}')"
mkdir -p "$backup/data/state"
cp -p "$bin" "$HOME/.config/systemd/user/babavoss.service" "$backup/"
sqlite3 -readonly "$live/state/babavoss.db" ".backup $backup/data/state/babavoss.db"
cp -rp "$live/config" "$live/dist" "$backup/data/"
[[ $(sqlite3 "$backup/data/state/babavoss.db" "PRAGMA integrity_check") == ok ]]
echo "backup: $backup"

"$bin" update
version=$("$bin" version | awk '{print $2}')
published=$(gh release download "v$version" -p checksums.txt -O - | awk '$2 == "babavoss-linux-amd64" {print $1}')
[[ $(sha256sum "$bin" | cut -d' ' -f1) == "$published" ]] || { echo "the binary is not the published one"; exit 1; }

for _ in $(seq 100); do
  if curl -sf "http://127.0.0.1:7777/__api/sessions?all=1" >/dev/null; then
    "$bin" list --all
    echo "live: $version"
    exit 0
  fi
  sleep 0.1
done
echo "the daemon does not answer on 7777: see references/rollback.md"
exit 1

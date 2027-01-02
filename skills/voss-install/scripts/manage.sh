#!/usr/bin/env bash
# Install and supervise a verified Voss player entirely within the current user's account.
set -euo pipefail
umask 077
fail() { printf 'Voss: %s\n' "$*" >&2; exit 1; }
exists() { [[ -e "$1" || -L "$1" ]]; }
points_to() { [[ -L "$1" && "$(readlink "$1")" == "$2" ]]; }

[[ ${HOME:-} == /* && "$HOME" != / ]] || fail "An absolute home directory is required"
scripts=$(cd -P "$(dirname "$0")" && pwd)
launcher="$HOME/.local/bin/voss"
case "$(uname -s)" in
  Linux) os=linux; source "$scripts/linux.sh" ;;
  Darwin) os=darwin; source "$scripts/macos.sh" ;;
  *) fail "Only Linux and macOS are supported" ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) fail "Unsupported processor" ;;
esac

runtime="$data/runtime"
current="$runtime/current"
skills=${VOSS_SKILLS_DIR:-"$HOME/.agents/skills"}
port=${VOSS_PORT:-7788}
managed=0
if [[ -L "$runtime" ]]; then fail "Unexpected runtime link at $runtime"; fi
if exists "$current"; then
  [[ ! -L "$current" && -f "$current/manifest" ]] || fail "Unmanaged runtime at $current"
  {
    read -r signature
    read -r port
    read -r skills
    read -r digest
  } < "$current/manifest"
  [[ "$signature" == voss-1 && "$digest" =~ ^[0-9a-f]{64}$ ]] || fail "Unknown installation format"
  managed=1
fi
for path in "$unit" "$skills" "$data"; do
  [[ "$path" == /* && "$path" != *$'\n'* ]] || fail "Invalid installation path"
done
[[ "$port" =~ ^[1-9][0-9]{0,4}$ && "$port" -le 65535 && "$port" != 7777 ]] || fail "Invalid or reserved Voss port"
loopback="http://127.0.0.1:$port"
origin="http://voss.localhost:$port"
origin=${origin%:80}
names=(voss babavoss skill-writer voss-install voss-face)
source "$scripts/https.sh"
# Not every system knows the name.
local_http() { curl -q --noproxy '*' --resolve "voss.localhost:$port:127.0.0.1" -s --max-time 2 "$@"; }
serves() {
  [[ "$(local_http -o /dev/null -w '%{http_code}' "$1/")" == 200 ]] &&
    [[ "$(local_http -o /dev/null -w '%{http_code}' -H 'X-Voss: 1' "$1/_/api/apps")" == 401 ]] &&
    serving=$1
}
health() {
  local pid
  pid=$(service_pid 2>/dev/null) || return 1
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] &&
    [[ "$(local_http -f "$loopback/_/health")" == "voss $pid" ]] || return 1
  # Version 0.99.0 had no name. An update starts from it, and a rollback returns to it.
  serves "$origin" || serves "$loopback"
}
ready() {
  local end=$((SECONDS+15))
  while ! health; do
    (( SECONDS < end )) || return 1
    sleep 0.15
  done
  registered || return 1
  local version preferred="$serving"
  if exists "$https_dir"; then
    preferred=$(https_health) || return 1
  fi
  version=$("$launcher" version) || return 1
  printf 'Voss %s is running at %s/\n' "$version" "$preferred"
}
require_install() { (( managed )) || fail "No managed installation at $data"; }
check_paths() {
  local name
  if exists "$launcher"; then
    points_to "$launcher" "$current/launch" || fail "Refusing to replace $launcher"
  fi
  if exists "$unit"; then
    [[ "$managed" == 1 && ! -L "$unit" ]] && cmp -s "$unit" "$current/service" || fail "Unmanaged or edited service at $unit"
  fi
  for name in "${names[@]}"; do
    if [[ "${1:-}" != uninstall ]] && exists "$skills/$name" && ! points_to "$skills/$name" "$current/skills/$name"; then
      # An agent can already have the bootstrap skill in its own skills directory.
      [[ "$name" == voss-install && -f "$skills/$name/SKILL.md" ]] || fail "Skill already exists at $skills/$name"
    fi
  done
}
fetch() {
  if [[ -n ${VOSS_RELEASE_DIR:-} ]]; then
    cp "$VOSS_RELEASE_DIR/$1" "$2"
  else
    curl -q -fsSL --proto '=https' --proto-redir '=https' --max-time 180 --retry 2 -o "$2" "$url/$1"
  fi
}
stage_release() {
  local file="voss-$os-$arch" url="https://github.com/alanremarc/babavoss/releases" expected
  if [[ -n ${VOSS_VERSION:-} ]]; then
    [[ "$VOSS_VERSION" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Expected a release version like v1.2.3"
    url="$url/download/v${VOSS_VERSION#v}"
  else
    url="$url/latest/download"
  fi
  fetch checksums.txt "$stage/checksums"
  expected=$(awk -v file="$file" '$2==file {n++; sum=$1} END{if(n==1) print sum}' "$stage/checksums")
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail "Missing or ambiguous checksum for $file"
  fetch "$file" "$stage/voss"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$stage/voss")
  else
    actual=$(shasum -a 256 < "$stage/voss")
  fi
  actual=${actual%% *}
  [[ "$actual" == "$expected" ]] || fail "Checksum mismatch for $file"
  chmod 700 "$stage/voss"
  local version
  version=$("$stage/voss" version)
  [[ -z ${VOSS_VERSION:-} || "$version" == "${VOSS_VERSION#v}" ]] || fail "Release version mismatch"
  "$stage/voss" export-skills "$stage/skills"
  local name
  for name in "${names[@]}"; do
    [[ "$name" == voss-face && ! -d "$stage/skills/$name" ]] && continue # Older releases
    [[ -s "$stage/skills/$name/SKILL.md" ]] || fail "Release is missing $name"
  done
  printf '%s\n' voss-1 "$port" "$skills" "$actual" > "$stage/manifest"
  definition > "$stage/service"
  {
    printf '#!/bin/bash\nexport VOSS_HOME=%q\nexport BABAVOSS_PORT=%q\n' "$data" "$port"
    printf 'exec %q "$@"\n' "$current/voss"
  } > "$stage/launch"
  chmod 700 "$stage/launch"
  VOSS_HOME="$data" BABAVOSS_PORT="$port" "$stage/voss" list >/dev/null
}
link_files() {
  local name
  mkdir -p "$(dirname "$unit")" "$(dirname "$launcher")" "$skills" || return 1
  if ! exists "$launcher"; then ln -s "$current/launch" "$launcher" || return 1; fi
  for name in "${names[@]}"; do
    [[ -d "$current/skills/$name" ]] || continue
    if ! exists "$skills/$name"; then ln -s "$current/skills/$name" "$skills/$name" || return 1; fi
  done
  if ! cmp -s "$current/service" "$unit"; then cp "$current/service" "$unit" || return 1; fi
}
unlink_files() {
  local name
  for name in "${names[@]}"; do
    if points_to "$skills/$name" "$current/skills/$name"; then rm "$skills/$name"; fi
  done
  if points_to "$launcher" "$current/launch"; then rm "$launcher"; fi
  if cmp -s "$unit" "$current/service"; then rm "$unit"; fi
}
cleanup() {
  local status=$?
  set +e
  if [[ "$rollback" == https ]]; then
    printf 'Restoring the previous HTTPS configuration.\n' >&2
    restore_https || { printf 'Check the service and recovery files at %s\n' "$work" >&2; rmdir "$runtime/lock"; exit 1; }
  elif [[ "$rollback" == 1 ]]; then
    printf 'Activation failed. Rolling back.\n' >&2
    if [[ -d "$current" ]]; then
      stop_service
      unlink_files
      mv "$current" "$work/failed"
    fi
    if [[ -d "$work/previous" ]]; then
      mv "$work/previous" "$current" && link_files && start_service && ready || {
        printf 'Recovery required. Preserved previous files in %s or %s\n' "$current" "$work" >&2
        exit 1
      }
    else
      reload_manager
    fi
  fi
  rm -rf "$work"
  rmdir "$runtime/lock"
  exit "$status"
}
install_release() {
  preflight
  check_paths
  if local_http -o /dev/null "$loopback/" && { [[ "$managed" == 0 ]] || ! health; }; then fail "Another process owns $loopback"; fi
  # A browser can prefer IPv6 for the name. Version 0.99.0 left that address free, so anybody can have it.
  if local_http -o /dev/null "http://[::1]:$port/" &&
    [[ "$(local_http --resolve "voss.localhost:$port:[::1]" "$origin/_/health")" != "voss $(service_pid 2>/dev/null)" ]]; then
    fail "Another process owns http://[::1]:$port"
  fi
  stage_release
  if [[ "$managed" == 1 && "$actual" == "$digest" ]] && cmp -s "$stage/voss" "$current/voss" && registered && health; then
    link_files
    ready
    return
  fi
  if (( managed )); then
    stop_service
    if ! mv "$current" "$work/previous"; then
      start_service || true
      fail "Could not stage previous version"
    fi
  fi
  rollback=1
  mv "$stage" "$current"
  link_files
  start_service
  ready || fail "Service health check failed"
  rollback=0
}
project() {
  local scope=${2:-} dir
  [[ "$scope" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && "$scope" != project && "$scope" != personal && "$scope" != settings ]] || fail "Expected a unique project scope"
  local link="$data/projects/$scope"
  if [[ "$1" == add ]]; then
    [[ ${3:-} == /* && -d "$3" ]] || fail "Expected an absolute project directory"
    dir=$(cd -P "$3" && pwd)
    [[ -d "$dir/skills" || -d "$dir/.agents/skills" || -d "$dir/examples" || -d "$dir/.local/babas" ]] || fail "Missing skills, .agents/skills, examples or .local/babas directory"
    mkdir -p "$data/projects"
    ! exists "$link" || fail "Scope already registered"
    ln -s "$dir" "$link"
  else
    [[ -L "$link" ]] || fail "Project scope is not registered"
    dir=$(readlink "$link")
    rm "$link"
  fi
  if "$launcher" list && start_service && ready; then return; fi
  if [[ "$1" == add ]]; then rm "$link"; else ln -s "$dir" "$link"; fi
  start_service && ready || printf 'Check the desktop service.\n' >&2
  fail "Registration change reverted"
}
main() {
  local action=${1:-}
  case "$action" in
    diagnose)
      printf 'Platform %s/%s\nData %s\nService %s\n' "$os" "$arch" "$data" "$unit"
      require_install
      check_paths
      [[ -f "$unit" ]] || fail "Missing service definition"
      for name in "${names[@]}"; do
        [[ "$name" == voss-face && ! -d "$current/skills/$name" ]] && continue
        [[ -s "$skills/$name/SKILL.md" ]] || fail "Missing skill $name. Run update again to link it"
      done
      [[ -x "$launcher" ]] && registered && health || fail "Service unavailable at $origin"
      ready || fail "Check the configured HTTPS address, certificate and trust"
      return ;;
    install) ;;
    update|restart|uninstall|add|remove|https) require_install ;;
    *) fail "Usage: manage.sh install | update | diagnose | restart | add SCOPE PATH | remove SCOPE | https enable|renew [CERT KEY] | https disable | uninstall" ;;
  esac
  if [[ "$action" =~ ^(install|update)$ && -n ${VOSS_RELEASE_DIR:-} ]]; then VOSS_RELEASE_DIR=$(cd -P "$VOSS_RELEASE_DIR" && pwd); fi
  cd "$HOME"
  mkdir -p "$runtime"
  mkdir "$runtime/lock" || fail "Another installation is in progress"
  work=$(mktemp -d "$runtime/.change.XXXXXXXX") || { rmdir "$runtime/lock"; fail "Cannot stage release"; }
  stage="$work/next"
  mkdir "$stage"
  rollback=0
  trap cleanup EXIT
  trap 'exit 1' INT TERM HUP
  case "$action" in
    install|update) install_release ;;
    restart) check_paths; start_service; ready || fail "Service health check failed" ;;
    https) check_paths; shift; change_https "$@" ;;
    add|remove) check_paths; project "$@" ;;
    uninstall)
      check_paths uninstall
      stop_service
      unlink_files
      rm -rf "$current"
      reload_manager
      printf 'Removed Voss. Personal data remains at %s\n' "$data" ;;
  esac
}
main "$@"

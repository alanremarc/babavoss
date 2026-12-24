#!/bin/sh
# Installs babavoss: curl -fsSL https://babavoss.org/install.sh | sh
#
# With --no-service it does not start at login: curl -fsSL https://babavoss.org/install.sh | sh -s -- --no-service
#
#   BABAVOSS_VERSION       a release to install, such as v1.2.3 (default: the newest)
#   BABAVOSS_INSTALL_DIR   where the binary goes (default: ~/.local/bin)
#   BABAVOSS_NO_SERVICE    1 does what --no-service does
#   BABAVOSS_RELEASE_URL   where the release's files are, instead of GitHub

set -eu

tmpdir=""
staged=""

say() { printf '%s\n' "$*"; }

fail() {
  printf 'babavoss: %s\n' "$*" >&2
  exit 1
}

has() { command -v "$1" >/dev/null 2>&1; }

cleanup() {
  [ -z "$tmpdir" ] || rm -rf "$tmpdir"
  [ -z "$staged" ] || rm -f "$staged"
}

download() {
  if has curl; then
    curl -fsSL --retry 2 -o "$2" "$1"
  elif has wget; then
    wget -q -O "$2" "$1"
  else
    fail "curl or wget is needed to download it"
  fi || fail "could not download $1"
}

sha256_of() {
  if has sha256sum; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif has shasum; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  else
    fail "sha256sum or shasum is needed to check the download"
  fi
}

# Everything runs from here, called on the last line, so that a download that breaks off runs nothing.
main() {
  service=1
  [ "${BABAVOSS_NO_SERVICE:-}" != "1" ] || service=0

  for arg in "$@"; do
    case "$arg" in
      --no-service) service=0 ;;
      *) fail "unknown option $arg (there is --no-service)" ;;
    esac
  done

  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) fail "there is no build for $(uname -s): only for Linux and macOS" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "there is no build for $(uname -m): only for amd64 and arm64" ;;
  esac

  releases="https://github.com/alanremarc/babavoss/releases"
  if [ -n "${BABAVOSS_RELEASE_URL:-}" ]; then
    url="${BABAVOSS_RELEASE_URL%/}"
  elif [ -n "${BABAVOSS_VERSION:-}" ]; then
    url="$releases/download/v${BABAVOSS_VERSION#v}"
  else
    url="$releases/latest/download"
  fi

  if [ -n "${BABAVOSS_INSTALL_DIR:-}" ]; then
    install_dir="$BABAVOSS_INSTALL_DIR"
  elif [ -n "${HOME:-}" ]; then
    install_dir="$HOME/.local/bin"
  else
    fail "HOME is not set: say where to install with BABAVOSS_INSTALL_DIR"
  fi

  trap cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  tmpdir="$(mktemp -d)"

  file="babavoss-$os-$arch"
  say "Downloading $file from $url"
  download "$url/$file" "$tmpdir/$file"
  download "$url/checksums.txt" "$tmpdir/checksums.txt"

  expected="$(awk -v file="$file" '$2 == file || $2 == "*" file { print $1; exit }' "$tmpdir/checksums.txt")"
  [ -n "$expected" ] || fail "checksums.txt does not name $file: nothing was installed"
  actual="$(sha256_of "$tmpdir/$file")"
  [ "$actual" = "$expected" ] || fail "the checksum of $file is wrong: nothing was installed"

  # Staged in the same directory, so that the last step is one rename, also over a binary that runs.
  mkdir -p "$install_dir"
  install_dir="$(cd "$install_dir" && pwd)"
  staged="$(mktemp "$install_dir/.babavoss.XXXXXX")"
  cp "$tmpdir/$file" "$staged"
  chmod 0755 "$staged"
  mv -f "$staged" "$install_dir/babavoss"
  staged=""
  say "Installed $install_dir/babavoss"

  if [ "$service" = 0 ]; then
    say "It starts with the first command. To start it at login, run: babavoss service install"
  elif ! "$install_dir/babavoss" service install </dev/null; then
    say "Note: it could not be set to start at login, which is usual in a container or without a login session."
    say "It works all the same: it starts with the first command. To try again, run: babavoss service install"
  fi

  case ":${PATH:-}:" in
    *":$install_dir:"*) ;;
    *)
      say ""
      say "$install_dir is not in your PATH. Add this line to your shell's profile:"
      say "  export PATH=\"$install_dir:\$PATH\""
      ;;
  esac

  say ""
  say "Next: babavoss open"
}

main "$@"

# Optional second listener. Provision only a leaf certificate, never a trust anchor.
https_dir="$data/https"

https_health() {
  local url pid
  url=$("$launcher" check-https "$https_dir") || return 1
  pid=$(service_pid) || return 1
  [[ "$(local_http -fS "$url/_/health")" == "voss $pid" ]] &&
    [[ "$(local_http -o /dev/null -w '%{http_code}' "$url/")" == 200 ]] &&
    [[ "$(local_http -o /dev/null -w '%{http_code}' -H 'X-Voss: 1' "$url/_/api/apps")" == 401 ]] || return 1
  printf '%s\n' "$url"
}

stage_https() {
  local host=${VOSS_HTTPS_HOST:-voss.localhost} tls_port=${VOSS_HTTPS_PORT:-8443} ca
  if [[ -f "$https_dir/address" ]]; then
    local saved
    saved=$(cat "$https_dir/address")
    host=${VOSS_HTTPS_HOST:-${saved%:*}}
    tls_port=${VOSS_HTTPS_PORT:-${saved##*:}}
  fi
  [[ "$host" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.localhost$ ]] || fail "Use a single lowercase label under .localhost"
  [[ "$tls_port" =~ ^[1-9][0-9]{0,4}$ && "$tls_port" -le 65535 && "$tls_port" != 7777 && "$tls_port" != "$port" ]] ||
    fail "Choose a separate HTTPS port"
  printf '%s:%s\n' "$host" "$tls_port" > "$stage/address"
  case "$#" in
    0)
      command -v mkcert >/dev/null || fail "Provide a certificate and key or set up mkcert first"
      ca=$(mkcert -CAROOT)
      [[ -f "$ca/rootCA.pem" && -f "$ca/rootCA-key.pem" ]] || fail "No existing mkcert authority. See the HTTPS guide."
      mkcert -cert-file "$stage/cert.pem" -key-file "$stage/key.pem" "$host"
      ;;
    2)
      [[ "$1" == /* && "$2" == /* && -f "$1" && -f "$2" ]] || fail "Supply absolute certificate and key paths"
      cp "$1" "$stage/cert.pem"
      cp "$2" "$stage/key.pem"
      ;;
    *) fail "Expected a PEM certificate and key or no arguments" ;;
  esac
  chmod 600 "$stage/key.pem" "$stage/cert.pem"
  "$launcher" check-https "$stage" >/dev/null
  printf 'voss-1\n' > "$stage/managed"
}

change_https() {
  local operation=${1:-} entry
  if exists "$https_dir"; then
    [[ -d "$https_dir" && ! -L "$https_dir" && -f "$https_dir/managed" && "$(cat "$https_dir/managed")" == voss-1 ]] ||
      fail "Unmanaged HTTPS directory. Leave it intact."
    for entry in "$https_dir"/* "$https_dir"/.[!.]* "$https_dir"/..?*; do
      if exists "$entry"; then
        [[ -f "$entry" && ! -L "$entry" ]] || fail "Unexpected HTTPS entry"
        case "${entry##*/}" in
          address|cert.pem|key.pem|managed) ;;
          *) fail "Unexpected files in the HTTPS directory" ;;
        esac
      fi
    done
  fi
  case "$operation" in
    enable|renew)
      if [[ "$operation" == renew && ! -d "$https_dir" ]]; then fail "HTTPS is disabled"; fi
      shift
      stage_https "$@"
      ;;
    disable)
      [[ "$#" == 1 ]] || fail "Unexpected argument to disable"
      if [[ ! -d "$https_dir" ]]; then ready; return; fi ;;
    *) fail "Usage: manage.sh https enable|renew [CERT KEY] | https disable" ;;
  esac
  if [[ -d "$https_dir" ]]; then mv "$https_dir" "$work/prior-https"; fi
  rollback=https
  if [[ "$operation" != disable ]]; then mv "$stage" "$https_dir"; fi
  start_service
  ready || fail "HTTPS change failed. Check the port and certificate trust."
  rollback=0
}

restore_https() {
  if exists "$https_dir"; then mv "$https_dir" "$work/failed-https" || return 1; fi
  if [[ -d "$work/prior-https" ]]; then mv "$work/prior-https" "$https_dir" || return 1; fi
  start_service && ready
}

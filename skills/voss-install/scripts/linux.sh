# Linux desktop supervisor. Sourced only by manage.sh.
data=${XDG_DATA_HOME:-"$HOME/.local/share"}/voss
service=voss.service
unit=${XDG_CONFIG_HOME:-"$HOME/.config"}/systemd/user/$service

preflight() {
  command -v zenity >/dev/null || fail "Zenity is required for desktop approval"
  systemctl --user show-environment >/dev/null || fail "No systemd user session"
  local fragment
  fragment=$(systemctl --user show "$service" -p FragmentPath --value 2>/dev/null || :)
  [[ -z "$fragment" || "$fragment" == "$unit" ]] || fail "Another unit owns $service"
}

definition() {
  local target=default.target
  if systemctl --user is-active --quiet graphical-session.target; then target=graphical-session.target; fi
  cat <<UNIT
[Unit]
Description=Voss personal browser
PartOf=graphical-session.target
After=graphical-session-pre.target

[Service]
Type=exec
WorkingDirectory=%h
ExecStart="%h/.local/bin/voss" serve
Restart=on-failure
RestartSec=3s
UMask=0077

[Install]
WantedBy=$target
UNIT
}

service_pid() { systemctl --user show "$service" -p MainPID --value; }
registered() { systemctl --user is-enabled --quiet "$service"; }
start_service() {
  systemctl --user daemon-reload &&
    systemctl --user enable "$service" &&
    systemctl --user restart "$service"
}
stop_service() { systemctl --user disable --now "$service"; }
reload_manager() { systemctl --user daemon-reload; }

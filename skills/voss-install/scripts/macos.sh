# Per-user macOS LaunchAgent. Sourced only by manage.sh.
data="$HOME/Library/Application Support/Voss"
service=org.babavoss.voss
unit="$HOME/Library/LaunchAgents/$service.plist"
domain="gui/$(id -u)"

preflight() {
  command -v osascript >/dev/null || fail "Desktop approval is unavailable"
  launchctl print "$domain" >/dev/null || fail "No macOS GUI session"
  if [[ ! -f "$unit" ]] && launchctl print "$domain/$service" >/dev/null 2>&1; then
    fail "Another job owns $service"
  fi
}
xml() { printf '%s' "$1" | sed 's/\&/\&amp;/g;s/</\&lt;/g;s/>/\&gt;/g'; }
definition() {
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$service</string>
  <key>ProgramArguments</key><array><string>$(xml "$launcher")</string><string>serve</string></array>
  <key>WorkingDirectory</key><string>$(xml "$HOME")</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>3</integer>
  <key>Umask</key><integer>63</integer>
</dict></plist>
PLIST
}
service_pid() { launchctl print "$domain/$service" | awk '$1=="pid" && $2=="=" {print $3}'; }
registered() { launchctl print "$domain/$service" >/dev/null 2>&1; }
start_service() {
  if registered; then stop_service || return 1; fi
  launchctl enable "$domain/$service" && launchctl bootstrap "$domain" "$unit"
}
stop_service() {
  if registered; then launchctl bootout "$domain/$service"; fi
}
reload_manager() { :; }

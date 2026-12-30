#!/usr/bin/env bash
# Runs ON THE LIVE VPS as root (deploy-prod.sh GATE 7 pipes it over ssh, after it has written the
# changed files of deploy/host/files/ to /). Arguments: the changed paths, relative to / (etc/…).
# Makes each change take effect without a reboot. Idempotent; verify.sh checks the result.
set -euo pipefail
reload=""; reexec=""; journald=""
for f in "$@"; do
  case "$f" in
    etc/sysctl.d/*) sysctl -q -p "/$f" ;;
    etc/modules-load.d/*) grep -vE '^\s*(#|$)' "/$f" | while read -r m; do modprobe "$m"; done ;;
    etc/systemd/system.conf.d/*) reexec=1 ;;
    etc/systemd/journald.conf.d/*) journald=1 ;;
    etc/systemd/system/*) reload=1 ;;
  esac
done
# PID 1 reads system.conf(.d) only when it (re)executes; the watchdog device must exist first.
if [ -n "$reexec" ]; then systemctl daemon-reexec; elif [ -n "$reload" ]; then systemctl daemon-reload; fi
[ -z "$journald" ] || systemctl restart systemd-journald
# Units the host config needs running (sysstat writes the sar history).
systemctl enable --now sysstat.service >/dev/null 2>&1
systemctl restart sysstat-collect.timer

#!/usr/bin/env bash
# Runs ON THE LIVE VPS (deploy-prod.sh GATE 7b pipes it over ssh). Read-only. Measures that the
# host config is not only written but IN EFFECT; one line per check, exit 1 if any fails.
set -uo pipefail
bad=0
ok()  { echo "     ✓ $*"; }
nok() { echo "     ✗ $*"; bad=1; }
chk() { local what="$1" want="$2" got="$3"; [ "$got" = "$want" ] && ok "$what = $got" || nok "$what = ${got:-?} (elvárt: $want)"; }

# sysctl: every key = value line of the file is the running value
f=/etc/sysctl.d/90-citoviso-hang.conf
if [ -f "$f" ]; then
  while IFS='=' read -r k v; do
    k="$(echo "$k" | tr -d '[:space:]')"; v="$(echo "$v" | tr -d '[:space:]')"
    [ -n "$k" ] || continue
    chk "$k" "$v" "$(sysctl -n "$k" 2>/dev/null | tr -d '[:space:]')"
  done < <(grep -vE '^\s*(#|$)' "$f")
else nok "$f hiányzik"; fi

# watchdog: softdog loaded, PID 1 armed and holding the device
lsmod | grep -q '^softdog ' && ok "softdog betöltve" || nok "softdog NINCS betöltve"
chk "PID1 RuntimeWatchdogUSec" "2min" "$(systemctl show -p RuntimeWatchdogUSec --value)"
ls -l /proc/1/fd 2>/dev/null | grep -q '/dev/watchdog' && ok "PID1 nyitva tartja a /dev/watchdog-ot" || nok "PID1 NEM tartja nyitva a /dev/watchdog-ot"

# journald
grep -q '^SyncIntervalSec=30s' /etc/systemd/journald.conf.d/90-citoviso-sync.conf 2>/dev/null \
  && ok "journald SyncIntervalSec=30s" || nok "journald drop-in hiányzik"

# memory ceilings (bytes as systemd reports them)
G=$((1024*1024*1024))
chk "user.slice MemoryMax" "$((8*G))" "$(systemctl show user.slice -p MemoryMax --value)"
chk "user.slice MemoryHigh" "$((6*G))" "$(systemctl show user.slice -p MemoryHigh --value)"
chk "user.slice CPUWeight" "10" "$(systemctl show user.slice -p CPUWeight --value)"
chk "user.slice IOWeight" "10" "$(systemctl show user.slice -p IOWeight --value)"
for u in citoviso-outreach-maintain.service citoviso-console.service; do
  chk "$u MemoryMax" "$((8*G))" "$(systemctl show "$u" -p MemoryMax --value)"
done

# sar history: collector armed every minute
chk "sysstat.service" "active" "$(systemctl is-active sysstat.service)"
chk "sysstat-collect.timer" "active" "$(systemctl is-active sysstat-collect.timer)"
systemctl cat sysstat-collect.timer 2>/dev/null | grep -q '^OnCalendar=\*:\*:00' \
  && ok "sysstat percenként" || nok "sysstat NEM percenként gyűjt"
exit $bad

#!/usr/bin/env bash
# Installs / updates the fetch relay's systemd --user units from the LANDED main tree (never from a worktree).
# Creates the secret on first run (~/.config/citoviso/fetch-relay.json); the same value goes to prod's .env as
# FETCH_RELAY_SECRET with FETCH_RELAY_URL=http://127.0.0.1:4791 (the coordinator's deploy step).
set -euo pipefail
MAIN=/home/citoviso/citoviso
SRC="$MAIN/ops/lanc/fetch-relay"
[ -f "$SRC/server.mts" ] || { echo "⛔ a fő fában nincs ops/lanc/fetch-relay (land előtt?)"; exit 2; }
git -C "$MAIN" merge-base --is-ancestor HEAD origin/main || { echo "⛔ a fő fa HEAD-je nincs az origin/main-en"; exit 2; }
CONF="$HOME/.config/citoviso/fetch-relay.json"
if [ ! -s "$CONF" ]; then
  mkdir -p "$(dirname "$CONF")"
  umask 077
  printf '{"secret":"%s"}\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$CONF"
  echo "titok létrehozva: $CONF"
fi
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
mkdir -p "$HOME/.config/systemd/user"
install -m 644 "$SRC/citoviso-fetch-relay.service" "$SRC/citoviso-fetch-relay-tunnel.service" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now citoviso-fetch-relay.service citoviso-fetch-relay-tunnel.service
systemctl --user restart citoviso-fetch-relay.service citoviso-fetch-relay-tunnel.service
sleep 5
systemctl --user --no-pager --lines=0 status citoviso-fetch-relay.service citoviso-fetch-relay-tunnel.service | grep -E "●|Active:"

#!/usr/bin/env bash
set -euo pipefail

api_image="${1:?Usage: deploy-stack.sh API_IMAGE GAME_IMAGE GAME_BACKEND DOMAIN}"
game_image="${2:?Usage: deploy-stack.sh API_IMAGE GAME_IMAGE GAME_BACKEND DOMAIN}"
game_backend="${3:?Usage: deploy-stack.sh API_IMAGE GAME_IMAGE GAME_BACKEND DOMAIN}"
domain="${4:?Usage: deploy-stack.sh API_IMAGE GAME_IMAGE GAME_BACKEND DOMAIN}"

if [[ ! "$api_image" =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+:[a-f0-9]{40}-api$ ]]; then
  echo "Expected API image ghcr.io/owner/repository:<full-commit-sha>-api." >&2
  exit 1
fi
if [[ ! "$game_image" =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+:[a-f0-9]{40}-game$ ]]; then
  echo "Expected game image ghcr.io/owner/repository:<full-commit-sha>-game." >&2
  exit 1
fi
if [ "$game_backend" != "custom" ] && [ "$game_backend" != "firebase" ]; then
  echo "game_backend must be 'custom' or 'firebase'." >&2
  exit 1
fi
if [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]]; then
  echo "Invalid public domain: $domain" >&2
  exit 1
fi

# ---------------------------------------------------------------- data volume
# The SQLite database lives on a dedicated block volume so it survives every
# redeploy. Format only when the device has no filesystem yet, so an existing
# database is never wiped.
DATA_MOUNT=/var/lib/ntnu-campus
CADDYFILE=/etc/caddy/Caddyfile
CADDY_BACKUP=/etc/caddy/Caddyfile.ntnu-previous
API_PORT=3001
GAME_PORT=3000
MONITOR_PORT=9443
GLANCES_PORT=61208
MONITOR_ENV_FILE=/etc/ntnu-campus-monitor.env

find_data_device() {
  for candidate in /dev/oracleoci/oraclevdb /dev/oracleoci/oraclevdc /dev/sdb /dev/vdb; do
    if [ -b "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

DATA_DEVICE="$(find_data_device || true)"
sudo -n mkdir -p "$DATA_MOUNT"

if [ -n "$DATA_DEVICE" ]; then
  echo "Using data volume $DATA_DEVICE"
  if ! sudo -n blkid "$DATA_DEVICE" >/dev/null 2>&1; then
    echo "Formatting new data volume $DATA_DEVICE"
    sudo -n mkfs.ext4 -F "$DATA_DEVICE"
  fi
  if ! mountpoint -q "$DATA_MOUNT"; then
    sudo -n mount "$DATA_DEVICE" "$DATA_MOUNT"
  fi
  if ! grep -q "$DATA_DEVICE" /etc/fstab; then
    echo "$DATA_DEVICE $DATA_MOUNT ext4 defaults,nofail 0 2" | sudo -n tee -a /etc/fstab >/dev/null
  fi
else
  echo "WARNING: no data volume found; the database will live on the boot disk." >&2
fi

sudo -n mkdir -p "$DATA_MOUNT/db"
sudo -n chown -R 1000:1000 "$DATA_MOUNT/db"
echo "Database directory: $(df -h "$DATA_MOUNT/db" | tail -n 1)"

MONITOR_PASSWORD="$(sudo -n sed -n 's/^MONITOR_PASSWORD=//p' "$MONITOR_ENV_FILE" 2>/dev/null | head -n 1 || true)"
if [ -z "$MONITOR_PASSWORD" ]; then
  echo "Missing $MONITOR_ENV_FILE with MONITOR_PASSWORD." >&2
  exit 1
fi

# ------------------------------------------------------------ previous state
previous_api_image="$(docker inspect --format '{{.Config.Image}}' ntnu-campus-api 2>/dev/null || true)"
previous_game_image="$(docker inspect --format '{{.Config.Image}}' ntnu-campus-game 2>/dev/null || true)"
legacy_image="$(docker inspect --format '{{.Config.Image}}' ntnu-campus 2>/dev/null || true)"
had_caddy_backup=0
if sudo -n cp -a "$CADDYFILE" "$CADDY_BACKUP" 2>/dev/null; then
  had_caddy_backup=1
fi

run_api() {
  docker run -d \
    --name ntnu-campus-api \
    --restart unless-stopped \
    --publish "127.0.0.1:${API_PORT}:3000" \
    --env-file /etc/ntnu-campus.env \
    --env DATA_DIR=/data \
    --env SERVE_GAME=0 \
    --volume "$DATA_MOUNT/db:/data" \
    "$1"
}

run_game() {
  docker run -d \
    --name ntnu-campus-game \
    --restart unless-stopped \
    --publish "127.0.0.1:${GAME_PORT}:80" \
    "$1"
}

run_monitor() {
  docker rm -f ntnu-campus-monitor >/dev/null 2>&1 || true
  docker run -d \
    --name ntnu-campus-monitor \
    --restart unless-stopped \
    --network host \
    --pid host \
    --env GLANCES_OPT="-w -B 127.0.0.1" \
    --volume /var/run/docker.sock:/var/run/docker.sock:ro \
    --volume "$DATA_MOUNT:/mnt/data:ro" \
    --volume /etc/os-release:/etc/os-release:ro \
    nicolargo/glances:4.5.9
}

run_legacy() {
  docker run -d \
    --name ntnu-campus \
    --restart unless-stopped \
    --publish "127.0.0.1:3000:3000" \
    --env-file /etc/ntnu-campus.env \
    --env DATA_DIR=/data \
    --volume "$DATA_MOUNT/db:/data" \
    "$1"
}

remove_stack_containers() {
  docker rm -f ntnu-campus-api ntnu-campus-game ntnu-campus >/dev/null 2>&1 || true
}

start_stack() {
  remove_stack_containers
  run_api "$1" || return 1
  run_game "$2" || return 1
}

write_caddyfile() {
  local config ws_route="" monitor_hash monitor_block
  if [ "$game_backend" = "custom" ]; then
    ws_route="    handle /ws* {
        reverse_proxy 127.0.0.1:$API_PORT
    }"
  fi
  monitor_hash="$(printf '%s' "$MONITOR_PASSWORD" | sudo -n caddy hash-password 2>/dev/null)" || return 1
  config="$(cat <<CADDY
$domain {
    handle /api/* {
        reverse_proxy 127.0.0.1:$API_PORT
    }
$ws_route
    handle {
        reverse_proxy 127.0.0.1:$GAME_PORT
    }
    encode gzip zstd
}

https://$domain:$MONITOR_PORT {
    basic_auth {
        admin $monitor_hash
    }
    reverse_proxy 127.0.0.1:$GLANCES_PORT
}
CADDY
)"
  printf '%s\n' "$config" | sudo -n tee "$CADDYFILE" >/dev/null || return 1
  sudo -n caddy fmt --overwrite "$CADDYFILE" >/dev/null 2>&1 || true
  sudo -n caddy validate --config "$CADDYFILE" >/dev/null || return 1
  sudo -n systemctl reload caddy || return 1
}

restore_caddyfile() {
  if [ "$had_caddy_backup" -eq 1 ]; then
    sudo -n cp "$CADDY_BACKUP" "$CADDYFILE" || true
    sudo -n caddy validate --config "$CADDYFILE" >/dev/null 2>&1 || true
    sudo -n systemctl reload caddy >/dev/null 2>&1 || true
  fi
}

wait_for_health() {
  for _attempt in $(seq 1 30); do
    if curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:${API_PORT}/api/health" >/dev/null \
      && curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:${GAME_PORT}/" >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

rollback() {
  echo "Deployment failed; restoring the previous runtime." >&2
  docker logs --tail 50 ntnu-campus-api >&2 || true
  docker logs --tail 50 ntnu-campus-game >&2 || true
  remove_stack_containers
  restore_caddyfile

  if [ -n "$previous_api_image" ] && [ -n "$previous_game_image" ]; then
    echo "Restoring previous API and game images." >&2
    run_api "$previous_api_image" || true
    run_game "$previous_game_image" || true
  elif [ -n "$legacy_image" ]; then
    echo "Restoring the previous single-container image." >&2
    run_legacy "$legacy_image" || true
  else
    echo "No previous image was available to restore." >&2
  fi
}

# Pull both images before stopping the running stack, so a registry failure
# leaves the live service untouched.
docker pull "$api_image"
docker pull "$game_image"

docker pull nicolargo/glances:4.5.9
if ! run_monitor; then
  echo "WARNING: Glances monitor container did not start." >&2
fi
for _attempt in $(seq 1 20); do
  if curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:${GLANCES_PORT}/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
if ! curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:${GLANCES_PORT}/healthz" >/dev/null 2>&1; then
  echo "WARNING: Glances monitor health check did not pass; app deployment will continue." >&2
fi

if ! start_stack "$api_image" "$game_image"; then
  rollback
  exit 1
fi

if ! write_caddyfile; then
  rollback
  exit 1
fi

if ! wait_for_health; then
  rollback
  exit 1
fi

# Success: the legacy single-container deployment is no longer needed.
docker rm -f ntnu-campus >/dev/null 2>&1 || true
for old_image in "$previous_api_image" "$previous_game_image" "$legacy_image"; do
  if [ -n "$old_image" ] && [ "$old_image" != "$api_image" ] && [ "$old_image" != "$game_image" ]; then
    docker image rm "$old_image" >/dev/null 2>&1 || true
  fi
done
sudo -n rm -f "$CADDY_BACKUP" 2>/dev/null || true

echo "API:  $api_image -> 127.0.0.1:${API_PORT}"
echo "Game: $game_image -> 127.0.0.1:${GAME_PORT}"
echo "Monitor: https://${domain}:${MONITOR_PORT} -> 127.0.0.1:${GLANCES_PORT}"
if [ "$game_backend" = "custom" ]; then
  echo "Caddy: /api/* and /ws* -> API, everything else -> game"
else
  echo "Caddy: /api/* -> API, everything else -> game (Firebase mode has no /ws proxy)"
fi

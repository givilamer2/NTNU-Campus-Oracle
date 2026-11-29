#!/usr/bin/env bash
set -euo pipefail

trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
image="${1:?Usage: deploy-image.sh ghcr.io/owner/image:<commit-sha>}"
if [[ ! "$image" =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+:[a-f0-9]{40}$ ]]; then
  echo "Expected a GHCR image tagged with a full commit SHA." >&2
  exit 1
fi

# ---------------------------------------------------------------- data volume
# The SQLite database lives on a dedicated block volume so it survives every
# redeploy. Format only when the device has no filesystem yet, so an existing
# database is never wiped.
DATA_MOUNT=/var/lib/ntnu-campus

# OCI paravirtualized volumes usually appear as oraclevdb, but the name depends
# on how many devices the image already has. Pick the first attached disk that
# is not the boot device.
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
  # Persist the mount so a reboot reattaches the same database.
  if ! grep -q "$DATA_DEVICE" /etc/fstab; then
    echo "$DATA_DEVICE $DATA_MOUNT ext4 defaults,nofail 0 2" | sudo -n tee -a /etc/fstab >/dev/null
  fi
else
  echo "WARNING: no data volume found; the database will live on the boot disk." >&2
fi

sudo -n mkdir -p "$DATA_MOUNT/db"
sudo -n chown -R 1000:1000 "$DATA_MOUNT/db"

# Report where the database actually is, so a misconfigured volume is visible
# in the deploy log instead of silently losing data on the next redeploy.
echo "Database directory: $(df -h "$DATA_MOUNT/db" | tail -n 1)"

previous_image="$(docker inspect --format '{{.Config.Image}}' ntnu-campus 2>/dev/null || true)"
image_repository="${image%:*}"

docker pull "$image"
docker rm -f ntnu-campus >/dev/null 2>&1 || true

run_image() {
  docker run -d \
    --name ntnu-campus \
    --restart unless-stopped \
    --publish 127.0.0.1:3000:3000 \
    --env-file /etc/ntnu-campus.env \
    --env DATA_DIR=/data \
    --volume "$DATA_MOUNT/db:/data" \
    "$1"
}

if ! run_image "$image"; then
  if [ -n "$previous_image" ]; then
    run_image "$previous_image" || true
  fi
  echo "Could not start the new image; restored the previous image when available." >&2
  exit 1
fi

for attempt in $(seq 1 30); do
  if curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3000/api/health; then
    while IFS= read -r old_image; do
      if [ "$old_image" != "$image" ] && [ "$old_image" != "$previous_image" ]; then
        docker image rm "$old_image" >/dev/null 2>&1 || true
      fi
    done < <(docker image ls "$image_repository" --format '{{.Repository}}:{{.Tag}}')
    exit 0
  fi
  sleep 2
done

docker logs --tail 50 ntnu-campus >&2 || true
docker rm -f ntnu-campus >/dev/null 2>&1 || true
if [ -n "$previous_image" ]; then
  run_image "$previous_image" || true
fi

echo "Deployment health check failed; restored the previous image when available." >&2
exit 1

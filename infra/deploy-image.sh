#!/usr/bin/env bash
set -euo pipefail

trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
image="${1:?Usage: deploy-image.sh ghcr.io/owner/image:<commit-sha>}"
if [[ ! "$image" =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+:[a-f0-9]{40}$ ]]; then
  echo "Expected a GHCR image tagged with a full commit SHA." >&2
  exit 1
fi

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

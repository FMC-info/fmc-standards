#!/usr/bin/env bash
# Install or update the shared Photon on the server (fmc-standards P12). Safe to run again: the data
# volume stays, the container is recreated only when the compose file or the image changed.
# Usage: install.sh [--reindex]
#   --reindex  downloads the index again (FORCE_UPDATE): the scheduled renewal of README.md.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
compose=(docker compose --project-name shared-photon -f "$here/compose.yml")
wait_minutes="${PHOTON_WAIT_MINUTES:-60}"

docker network inspect app_net >/dev/null 2>&1 || { echo "install.sh: the Docker network app_net does not exist (docker network create app_net)." >&2; exit 1; }

free_kb=$(df -Pk /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}')
if [ -n "${free_kb:-}" ] && [ "$free_kb" -lt $((8 * 1024 * 1024)) ]; then
  echo "install.sh: warning: less than 8 GB free for Docker; the index of Italy needs several GB." >&2
fi

if [ "${1:-}" = "--reindex" ]; then
  echo "install.sh: downloading the index again (Photon answers again when it has finished)"
  PHOTON_FORCE_UPDATE=TRUE "${compose[@]}" up -d --force-recreate
else
  "${compose[@]}" pull -q
  "${compose[@]}" up -d
fi

# Ready when /status answers from a container on the same network (the port is not published).
echo "install.sh: waiting for shared-photon (first download can take a long time, up to ${wait_minutes} min)"
deadline=$(( $(date +%s) + wait_minutes * 60 ))
while [ "$(date +%s)" -lt "$deadline" ]; do
  if docker run --rm --network app_net alpine:3.22 wget -qO- -T 5 http://shared-photon:2322/status >/dev/null 2>&1; then
    echo "install.sh: shared-photon answers at http://shared-photon:2322 ($(docker inspect --format '{{.Config.Image}}' shared-photon))"
    exit 0
  fi
  sleep 20
done
echo "install.sh: shared-photon does not answer yet: follow it with docker logs -f shared-photon" >&2
exit 1

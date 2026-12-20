#!/usr/bin/env bash
# Install or update the shared Valkey on the server (fmc-standards P12, P19). Safe to run again.
# Writes users.acl from sites.env (one user per site, keys and permissions limited to "<site>:"),
# starts or updates the container, recreates it when the users changed, then checks that the
# default user answers only PING and that every site can write under its prefix and nowhere else
# and cannot see the names of the keys of the other sites.
# Nothing is stored on disk: recreating it only drops the open chat connections.
# Usage: install.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
compose=(docker compose --project-name shared-valkey -f "$here/compose.yml")
sites_file="$here/sites.env"
acl_file="$here/users.acl"

die() { echo "install.sh: $*" >&2; exit 1; }

docker network inspect app_net >/dev/null 2>&1 || die "the Docker network app_net does not exist (docker network create app_net)."
[ -f "$sites_file" ] || die "sites.env is missing: copy sites.env.example, one line per site (see README.md)."
perms="$(stat -c '%a' "$sites_file")"
[ "$perms" = "600" ] || die "sites.env has permissions $perms: it holds passwords, chmod 600 sites.env."

# users.acl: only SHA-256 hashes of the passwords, readable by the container (the passwords stay in
# sites.env). The default user can only PING (health check). Each site gets its keys under
# "<site>:" and only the commands of channels_redis (RedisChannelLayer): an allow list, not
# "+@all" minus categories, because SCAN and RANDOMKEY are in no denied category and return the
# key names of every site (key patterns do not filter them), and FUNCTION, SCRIPT, DBSIZE, MEMORY
# and INFO show or change what the other sites have. No pub/sub. Commands called from EVAL are
# checked against the same list.
site_commands="+ping +hello +select +client|setinfo +client|setname +multi +exec +discard +eval +zadd +zcount +zpopmin +bzpopmin +zrange +zrem +zremrangebyscore +expire +del"
new_acl="$(mktemp)"
trap 'rm -f "$new_acl"' EXIT
echo "user default on nopass resetkeys resetchannels -@all +ping" > "$new_acl"
sites=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in ''|'#'*) continue ;; esac
  site="${line%%=*}"
  password="${line#*=}"
  [[ "$site" =~ ^[a-z][a-z0-9_]*$ ]] || die "invalid site name '$site' in sites.env: lowercase letters, digits and _."
  [ "$site" != default ] || die "'default' is the user of the health check, not a site."
  [ "${#password}" -ge 32 ] || die "the password of $site is shorter than 32 characters (openssl rand -hex 32)."
  [[ "$password" =~ ^[A-Za-z0-9]+$ ]] || die "the password of $site must contain only letters and digits (it goes in REDIS_URL)."
  for other in "${sites[@]}"; do [ "$other" != "$site" ] || die "$site appears twice in sites.env."; done
  sites+=("$site")
  hash="$(printf '%s' "$password" | sha256sum | cut -d' ' -f1)"
  echo "user $site on #$hash resetkeys ~$site:* resetchannels -@all $site_commands" >> "$new_acl"
done < "$sites_file"
[ "${#sites[@]}" -gt 0 ] || die "no site in sites.env: Valkey would have no user."

changed=yes
if [ -f "$acl_file" ] && cmp -s "$new_acl" "$acl_file"; then changed=no; fi
install -m 644 "$new_acl" "$acl_file"

"${compose[@]}" pull -q
if [ "$changed" = yes ]; then
  echo "install.sh: users changed (${sites[*]}): recreating shared-valkey"
  "${compose[@]}" up -d --force-recreate
else
  "${compose[@]}" up -d
fi

# Checks from another container on the same network (the port is not published).
image="$(docker inspect --format '{{.Config.Image}}' shared-valkey)"
cli() { docker run --rm --network app_net "$@"; }
ready=no
for _ in $(seq 1 "${VALKEY_WAIT_ATTEMPTS:-15}"); do
  if [ "$(cli "$image" valkey-cli -h shared-valkey ping 2>/dev/null || true)" = "PONG" ]; then ready=yes; break; fi
  sleep "${VALKEY_POLL_SECONDS:-2}"
done
[ "$ready" = yes ] || die "shared-valkey does not answer: see docker logs shared-valkey"

denied="$(cli "$image" valkey-cli -h shared-valkey get fmc-check 2>&1 || true)"
case "$denied" in *NOPERM*) ;; *) die "the default user can read keys ($denied): check users.acl." ;; esac
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in ''|'#'*) continue ;; esac
  site="${line%%=*}"
  # The password reaches valkey-cli through the environment (-e NAME without a value), never on a
  # command line that ps would show.
  export REDISCLI_AUTH="${line#*=}" VALKEYCLI_AUTH="${line#*=}"
  as_site=(cli -e REDISCLI_AUTH -e VALKEYCLI_AUTH "$image" valkey-cli --no-auth-warning --user "$site" -h shared-valkey)
  [ "$("${as_site[@]}" zadd "$site:fmc-check" 1 x 2>&1 || true)" = "1" ] || die "$site cannot write under $site: (wrong password in sites.env?)."
  "${as_site[@]}" del "$site:fmc-check" >/dev/null 2>&1 || true
  case "$("${as_site[@]}" zadd fmc-check 1 x 2>&1 || true)" in *NOPERM*) ;; *) die "$site can write outside $site: check users.acl." ;; esac
  # Key names of the other sites: commands that list keys must be refused.
  for listing in "scan 0" randomkey "keys *" dbsize; do
    read -ra words <<< "$listing" # split into arguments without expanding the "*"
    case "$("${as_site[@]}" "${words[@]}" 2>&1 || true)" in *NOPERM*) ;; *) die "$site can run '$listing' and see the key names of the other sites: check users.acl." ;; esac
  done
  unset REDISCLI_AUTH VALKEYCLI_AUTH
done < "$sites_file"

echo "install.sh: shared-valkey answers at redis://shared-valkey:6379 ($image), users: ${sites[*]}"

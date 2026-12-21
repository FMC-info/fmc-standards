#!/usr/bin/env bash
# Update (or roll back) one FMC site on the server (fmc-standards rules P05, P08-P11).
# Model in fmc-standards/templates/server/: a new server is set up from it (README.md next to it).
#
# Usage:
#   update-site.sh <site> <image-tag> [--nginx <site.conf>] [--snippet <file>]...
#       pull both images, keep copies for the rollback, stop the backend, back up the database,
#       start the new backend (its entrypoint runs migrate), swap the frontend files, copy the
#       nginx files (nginx -t) and reload nginx together with the update, check /api/health/.
#   update-site.sh <site> <image-tag> --only backend|frontend [--nginx <site.conf>] [--snippet <file>]...
#       an urgent fix (P18): only the image that changed. --only frontend pulls and swaps only the
#       frontend files (backend, database and migrations untouched); --only backend pulls only the
#       backend and does stop, backup, start (migrate) and check, the frontend files stay as they are.
#       The other image keeps its tag (image.env: IMAGE_TAG for the backend, FRONTEND_TAG).
#   update-site.sh <site> <image-tag> --test-migrations
#       P08: copy the database of the site into a temporary one, run migrate there with the new
#       backend image, report the time, drop the copy. Production is not touched.
#   update-site.sh <site> --rollback
#       P11: put back the previous images, compose file, frontend files and nginx files kept by the
#       last update, reload nginx, check the site. The database is not touched. A previous backend
#       image no longer on the server is pulled from the registry first.
#
# After a successful update (never after a failure, never in a rollback) the images of this site
# are cleaned up (P21): only the tags of image.env and prev/image.env stay; the other tags of
# <registry>/<site>-backend and <site>-frontend go, then the untagged images of those two
# repositories. Images of other sites and of the shared services are never touched. What went and
# the space freed are printed and written in releases.log; a removal that fails is a warning.
#
# <image-tag> is YYYY-MM-DD-HHMM-<hash> (P05); "latest" is refused.
#
# Layout (README.md): $SITES_DIR/<site>/ holds compose.yml, .env (600), site.env (written once:
# DOMAIN, DB_NAME, DB_USER), image.env (written here: what runs now), www/{frontend,static,media}
# (mounted in shared-nginx as /var/www/<site>), backups/, prev/ (copies for the rollback), releases.log.
set -euo pipefail

SITES_DIR="${SITES_DIR:-$HOME/sites}"
REGISTRY="${REGISTRY:-ghcr.io/fmc-info}"
NGINX_CONTAINER="${NGINX_CONTAINER:-shared-nginx}"
NGINX_CONF_DIR="${NGINX_CONF_DIR:-$SITES_DIR/shared-nginx/conf.d}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-shared-postgres}"
PG_ADMIN="${PG_ADMIN:-postgres}"
NETWORK="${NETWORK:-app_net}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-600}"
TAG_PATTERN='^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}-[0-9a-f]{7,40}$'

die() { echo "update-site: $*" >&2; exit 1; }
say() { echo "update-site: $*"; }

[ "$#" -ge 2 ] || die "usage: update-site.sh <site> <image-tag> [--nginx <file>] [--snippet <file>]... | <site> <image-tag> --test-migrations | <site> --rollback"
SITE="$1"; shift
MODE=update
TAG=""
NGINX_FILE=""
SNIPPETS=()
ONLY=""
if [ "$1" = "--rollback" ]; then
  MODE=rollback; shift
else
  TAG="$1"; shift
fi
while [ "$#" -gt 0 ]; do
  case "$1" in
    --nginx) NGINX_FILE="$2"; shift 2 ;;
    --snippet) SNIPPETS+=("$2"); shift 2 ;;
    --test-migrations) MODE=test-migrations; shift ;;
    --only) ONLY="${2:-}"; shift 2 || die "--only needs backend or frontend" ;;
    *) die "unknown option $1" ;;
  esac
done

case "$ONLY" in
  ""|backend|frontend) ;;
  *) die "--only takes backend or frontend, not $ONLY" ;;
esac
[ -z "$ONLY" ] || [ "$MODE" = update ] || die "--only is for an update, not with --rollback or --test-migrations"
SITE_DIR="$SITES_DIR/$SITE"
WWW="$SITE_DIR/www"
PREV="$SITE_DIR/prev"
[ -d "$SITE_DIR" ] || die "$SITE_DIR does not exist: set up the site first (README.md)."
for file in compose.yml .env site.env; do
  [ -f "$SITE_DIR/$file" ] || die "$SITE_DIR/$file is missing."
done
if [ "$(stat -c %a "$SITE_DIR/.env")" != "600" ]; then
  say "warning: $SITE_DIR/.env is not 600 (P07): chmod 600 $SITE_DIR/.env"
fi
# DOMAIN, DB_NAME, DB_USER
# shellcheck disable=SC1091
. "$SITE_DIR/site.env"
: "${DOMAIN:?site.env has no DOMAIN}" "${DB_NAME:?site.env has no DB_NAME}" "${DB_USER:?site.env has no DB_USER}"

if [ "$MODE" != rollback ]; then
  [ "$TAG" != latest ] || die "latest is never used: pass the image tag YYYY-MM-DD-HHMM-<hash> (P05)."
  [[ "$TAG" =~ $TAG_PATTERN ]] || die "$TAG is not an image tag YYYY-MM-DD-HHMM-<hash> (P05)."
fi
BACKEND="$REGISTRY/$SITE-backend"
FRONTEND="$REGISTRY/$SITE-frontend"
compose() { docker compose --project-directory "$SITE_DIR" -f "$SITE_DIR/compose.yml" --env-file "$SITE_DIR/image.env" "$@"; }
# image.env: IMAGE_TAG is the backend (compose.yml uses it), FRONTEND_TAG the frontend files; an
# image.env written before P18 has only IMAGE_TAG, which then holds for both.
write_image_env() { printf 'SITE=%s\nREGISTRY=%s\nIMAGE_TAG=%s\nFRONTEND_TAG=%s\n' "$SITE" "$REGISTRY" "$1" "$2" > "$SITE_DIR/image.env"; }
read_tags() { (IMAGE_TAG=""; FRONTEND_TAG=""; . "$1"; echo "$IMAGE_TAG ${FRONTEND_TAG:-$IMAGE_TAG}"); }
revision() { docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$1" 2>/dev/null || true; }
# The line for PROGETTO.md (P05): one tag when both images have it, else the backend first.
production_line() {
  local line="In produzione: $1 ($(revision "$BACKEND:$1" | cut -c1-7)), $(date +%F)"
  [ "$1" = "$2" ] || line="$line; frontend $2 ($(revision "$FRONTEND:$2" | cut -c1-7))"
  echo "$line"
}

# --- P08: migrations on a copy of the database ---------------------------------------------------
if [ "$MODE" = test-migrations ]; then
  copy="${DB_NAME}_migtest"
  pg() { docker exec -i "$POSTGRES_CONTAINER" "$@"; }
  cleanup() { pg dropdb -U "$PG_ADMIN" --if-exists "$copy" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  say "pulling $BACKEND:$TAG"
  docker pull -q "$BACKEND:$TAG" >/dev/null
  cleanup
  say "copying $DB_NAME into $copy (the site stays up)"
  pg createdb -U "$PG_ADMIN" -O "$DB_USER" "$copy"
  pg sh -c "pg_dump -U '$PG_ADMIN' -Fc '$DB_NAME' | pg_restore -U '$PG_ADMIN' -d '$copy' --no-owner --role='$DB_USER'"
  say "migrate on $copy with $BACKEND:$TAG"
  started=$(date +%s)
  if docker run --rm --network "$NETWORK" --env-file "$SITE_DIR/.env" -e DB_NAME="$copy" "$BACKEND:$TAG" python manage.py migrate --noinput; then
    say "migrations OK in $(( $(date +%s) - started )) s; the copy is dropped, production untouched."
  else
    die "migrations FAILED after $(( $(date +%s) - started )) s: do not update. The copy is dropped, production untouched."
  fi
  exit 0
fi

# --- Health check (P10) ---------------------------------------------------------------------------
# 200 from /api/health/; a 404 means an image older than P10 (a rollback): then the home page counts.
wait_for_site() {
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT )) code home
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if [ "$(docker inspect --format '{{.State.Running}}' "$SITE-backend" 2>/dev/null)" != true ]; then
      docker logs --tail 40 "$SITE-backend" >&2 || true
      say "the backend container stopped (migrate or settings failed): logs above."
      return 1
    fi
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$DOMAIN/api/health/" || true)
    if [ "$code" = 200 ]; then say "health check: /api/health/ answers 200"; return 0; fi
    if [ "$code" = 404 ]; then
      home=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -L "https://$DOMAIN/" || true)
      if [ "$home" = 200 ]; then say "health check: no /api/health/ in this image (older than P10), the home page answers 200"; return 0; fi
    fi
    sleep 5
  done
  say "health check: no answer within $HEALTH_TIMEOUT s (last code $code)."
  return 1
}

reload_nginx() {
  docker exec "$NGINX_CONTAINER" nginx -t && docker exec "$NGINX_CONTAINER" nginx -s reload
}

# --- P21: cleanup of the images of this site --------------------------------------------------------
# Free bytes on the disk of Docker (DockerRootDir), empty when it cannot be read.
docker_free_bytes() {
  local dir
  dir=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null) || return 0
  df -B1 --output=avail "$dir" 2>/dev/null | tail -n 1 | tr -d ' ' || true
}

# Keeps the tags of image.env and prev/image.env, removes the other tags and the untagged images of
# the two repositories of this site. Never fails: the update is already done.
cleanup_images() {
  local keep=" " env b f ref id digests digest ours before after freed note
  local removed=() failed=()
  for env in "$SITE_DIR/image.env" "$PREV/image.env"; do
    [ -f "$env" ] || continue
    read -r b f < <(read_tags "$env")
    keep="$keep$BACKEND:$b $FRONTEND:$f "
  done
  before=$(docker_free_bytes)
  for repo in "$BACKEND" "$FRONTEND"; do
    while read -r ref; do
      case "$ref" in ""|*:"<none>") continue ;; esac
      case "$keep" in *" $ref "*) continue ;; esac
      if docker image rm "$ref" >/dev/null 2>&1; then removed+=("$ref"); else failed+=("$ref"); fi
    done < <(docker image ls --format '{{.Repository}}:{{.Tag}}' "$repo" 2>/dev/null || true)
  done
  # Untagged images (instead of a global "docker image prune"): only those whose digest belongs to
  # one of the two repositories of this site.
  while read -r id; do
    [ -n "$id" ] || continue
    # Every digest of the image must belong to this site: one shared with another repository stays.
    digests=$(docker image inspect --format '{{join .RepoDigests " "}}' "$id" 2>/dev/null || true)
    [ -n "$digests" ] || continue
    ours=1
    for digest in $digests; do
      case "$digest" in "$BACKEND@"*|"$FRONTEND@"*) ;; *) ours=0 ;; esac
    done
    [ "$ours" = 1 ] || continue
    if docker image rm "$id" >/dev/null 2>&1; then removed+=("$id (untagged)"); else failed+=("$id (untagged)"); fi
  done < <(docker image ls --filter dangling=true --format '{{.ID}}' 2>/dev/null | sort -u || true)
  after=$(docker_free_bytes)
  if [ -n "$before" ] && [ -n "$after" ] && [ "$after" -ge "$before" ]; then
    freed="$(( (after - before) / 1048576 )) MB"
  else
    freed="unknown"
  fi
  for ref in "${failed[@]}"; do say "warning: could not remove $ref (in use by a container?): the update is done, remove it by hand later."; done
  if [ "${#removed[@]}" -eq 0 ]; then
    note="cleanup: no old images of $SITE to remove"
  else
    note="cleanup: removed ${#removed[@]} image(s) of $SITE (${removed[*]}), freed $freed"
  fi
  [ "${#failed[@]}" -eq 0 ] || note="$note; not removed: ${failed[*]}"
  say "$note"
  echo "$(date -Is) $note" >> "$SITE_DIR/releases.log"
}

# --- P11: rollback --------------------------------------------------------------------------------
if [ "$MODE" = rollback ]; then
  [ -f "$PREV/image.env" ] || die "no $PREV/image.env: no update to roll back."
  read -r previous previous_frontend < <(read_tags "$PREV/image.env")
  # The previous backend image may have been removed from the server: pull it before touching
  # anything (the frontend files come back from www/frontend.prev, not from the image).
  if ! docker image inspect "$BACKEND:$previous" >/dev/null 2>&1; then
    say "$BACKEND:$previous is no longer on the server: pulling it from the registry"
    docker pull -q "$BACKEND:$previous" >/dev/null || die "cannot pull $BACKEND:$previous for the rollback: the registry does not have it or refuses it (check the tag and the login to $REGISTRY). Nothing touched."
  fi
  say "rolling back to $previous${previous_frontend:+, frontend $previous_frontend} (database untouched)"
  [ -f "$PREV/compose.yml" ] && cp "$PREV/compose.yml" "$SITE_DIR/compose.yml"
  cp "$PREV/image.env" "$SITE_DIR/image.env"
  if [ -d "$PREV/nginx" ]; then cp -a "$PREV/nginx/." "$NGINX_CONF_DIR/"; fi
  if [ -d "$WWW/frontend.prev" ]; then
    rm -rf "$WWW/frontend.failed"
    mv "$WWW/frontend" "$WWW/frontend.failed"
    mv "$WWW/frontend.prev" "$WWW/frontend"
  fi
  compose up -d backend
  reload_nginx
  wait_for_site || die "the site does not answer after the rollback: restore the backup only as the last resort ($SITE_DIR/backups/)."
  frontend_note=""; [ "$previous_frontend" = "$previous" ] || frontend_note=" (frontend $previous_frontend)"
  echo "$(date -Is) rollback to $previous ok$frontend_note" >> "$SITE_DIR/releases.log"
  say "rollback done. Tell Claude: $(production_line "$previous" "$previous_frontend")"
  exit 0
fi

# --- Update ---------------------------------------------------------------------------------------
# What runs now, and what runs after this update (--only keeps the other image, P18).
if [ -f "$SITE_DIR/image.env" ]; then
  read -r current_backend current_frontend < <(read_tags "$SITE_DIR/image.env")
else
  [ -z "$ONLY" ] || die "--only needs a site already running (no $SITE_DIR/image.env): update both images first."
  current_backend=""; current_frontend=""
fi
new_backend=$TAG; new_frontend=$TAG
images=("$BACKEND:$TAG" "$FRONTEND:$TAG")
case "$ONLY" in
  frontend) new_backend=$current_backend; images=("$FRONTEND:$TAG"); say "only the frontend: backend $current_backend and the database stay as they are" ;;
  backend) new_frontend=$current_frontend; images=("$BACKEND:$TAG"); say "only the backend: the frontend files ($current_frontend) stay as they are" ;;
esac

# 1. Pull first: nothing is touched if an image is missing or the registry refuses.
for image in "${images[@]}"; do
  say "pulling $image"
  docker pull -q "$image" >/dev/null || die "cannot pull $image: nothing touched."
done
for file in "$NGINX_FILE" "${SNIPPETS[@]}"; do
  [ -z "$file" ] || [ -f "$file" ] || die "$file does not exist: nothing touched."
done

# 2. Copies for the rollback: what runs now.
rm -rf "$PREV"
mkdir -p "$PREV/nginx/snippets" "$SITE_DIR/backups" "$WWW"
cp "$SITE_DIR/compose.yml" "$PREV/compose.yml"
[ -f "$SITE_DIR/image.env" ] && cp "$SITE_DIR/image.env" "$PREV/image.env"
[ -f "$NGINX_CONF_DIR/$SITE.conf" ] && cp "$NGINX_CONF_DIR/$SITE.conf" "$PREV/nginx/$SITE.conf"
for file in "${SNIPPETS[@]}"; do
  name=$(basename "$file")
  [ -f "$NGINX_CONF_DIR/snippets/$name" ] && cp "$NGINX_CONF_DIR/snippets/$name" "$PREV/nginx/snippets/$name"
done

# 3. Frontend files into a new folder (P03): swapped in step 6, the current ones stay until then.
#    With --only backend there are none: an old frontend.prev goes, so a rollback cannot swap back
#    frontend files of an earlier update.
if [ "$ONLY" = backend ]; then
  rm -rf "$WWW/frontend.prev"
else
  rm -rf "$WWW/frontend.new"
  mkdir -p "$WWW/frontend.new"
  docker run --rm -v "$WWW/frontend.new:/output" "$FRONTEND:$TAG" >/dev/null
  [ -n "$(ls -A "$WWW/frontend.new")" ] || die "the frontend image copied no files: nothing touched."
fi

# 4. nginx files right before the update (P09): checked now, active only with the reload of step 6.
if [ -n "$NGINX_FILE" ] || [ "${#SNIPPETS[@]}" -gt 0 ]; then
  for file in "${SNIPPETS[@]}"; do cp "$file" "$NGINX_CONF_DIR/snippets/"; done
  [ -z "$NGINX_FILE" ] || cp "$NGINX_FILE" "$NGINX_CONF_DIR/$SITE.conf"
  if ! docker exec "$NGINX_CONTAINER" nginx -t; then
    cp -a "$PREV/nginx/." "$NGINX_CONF_DIR/"
    die "nginx -t failed with the new files: the previous ones are back, nothing else touched."
  fi
fi

# 5. Backend stopped, backup of its last state, new image (its entrypoint runs migrate, P02).
#    With --only frontend the backend and the database are not touched.
backup="none (frontend only)"
if [ "$ONLY" != frontend ]; then
  if [ -f "$SITE_DIR/image.env" ]; then
    say "stopping $SITE-backend"
    compose stop backend
  fi
  backup="$SITE_DIR/backups/$DB_NAME-$(date +%Y%m%d-%H%M%S)-before-$TAG.dump"
  say "backup of $DB_NAME into $backup"
  docker exec "$POSTGRES_CONTAINER" pg_dump -U "$PG_ADMIN" -Fc "$DB_NAME" > "$backup"
  [ -s "$backup" ] || die "the backup is empty: the old backend is stopped, start it again with: docker compose -f $SITE_DIR/compose.yml --env-file $SITE_DIR/image.env start backend"
fi
write_image_env "$new_backend" "$new_frontend"
if [ "$ONLY" != frontend ]; then
  say "starting $BACKEND:$TAG (migrate runs now)"
  compose up -d backend
fi

# 6. Frontend and nginx together with the backend.
if [ "$ONLY" != backend ]; then
  rm -rf "$WWW/frontend.prev"
  [ -d "$WWW/frontend" ] && mv "$WWW/frontend" "$WWW/frontend.prev"
  mv "$WWW/frontend.new" "$WWW/frontend"
fi
reload_nginx

# 7. Check (P10).
if wait_for_site; then
  echo "$(date -Is) update to $TAG${ONLY:+ (only $ONLY)} ok (backup $backup)" >> "$SITE_DIR/releases.log"
  line=$(production_line "$new_backend" "$new_frontend")
  cleanup_images || say "warning: the image cleanup stopped: the update is done."
  say "update done. Tell Claude: $line"
else
  echo "$(date -Is) update to $TAG${ONLY:+ (only $ONLY)} FAILED (backup $backup)" >> "$SITE_DIR/releases.log"
  die "the update FAILED. Roll back with: update-site.sh $SITE --rollback"
fi

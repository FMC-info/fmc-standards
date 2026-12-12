#!/bin/sh
# Entrypoint of the Django backend image (fmc-standards rules P02 and P13).
# With no arguments it prepares the database and starts the application server chosen in the
# .env with APP_SERVER, so switching between gunicorn and daphne needs only a container restart:
#   1. migrate, createcachetable and collectstatic (skipped with RUN_MIGRATIONS=False, which runs
#      the system checks alone: a missing required setting must never let the backend start);
#   2. clearsessions (never blocks the start);
#   3. gunicorn (WSGI, config.wsgi) or daphne (ASGI, config.asgi, for WebSocket/Channels).
# With arguments it runs them instead, e.g. `docker compose run --rm backend python manage.py shell`.
set -e

if [ "$#" -gt 0 ]; then
    exec "$@"
fi

is_true() {
    case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
        true | 1 | yes | on) return 0 ;;
        *) return 1 ;;
    esac
}

if is_true "${RUN_MIGRATIONS:-True}"; then
    python manage.py migrate --noinput
    python manage.py createcachetable
    python manage.py collectstatic --noinput
else
    # migrate runs the system checks; without it they would not run at all and a missing
    # required setting (e.g. GEOCODER_URL, the reCAPTCHA keys) would show up at the first request.
    python manage.py check
fi

if ! python manage.py clearsessions; then
    echo "docker-entrypoint: clearsessions failed, continuing." >&2
fi

server="${APP_SERVER:-gunicorn}"
port="${APP_PORT:-8000}"

if ! command -v "$server" >/dev/null 2>&1; then
    echo "docker-entrypoint: APP_SERVER=$server but '$server' is not installed: add it to requirements.txt." >&2
    exit 1
fi

case "$server" in
    gunicorn)
        # Access log without query string (%(q)s, %(r)s) and without referer (%(f)s): links such as
        # the password reset carry a token, and it must never reach a log (rule P14).
        exec gunicorn config.wsgi:application --bind "0.0.0.0:$port" \
            --workers "${WEB_CONCURRENCY:-3}" --access-logfile - \
            --access-logformat '%(h)s %(t)s "%(m)s %(U)s %(H)s" %(s)s %(b)s %(L)ss "%(a)s"'
        ;;
    daphne)
        # Daphne writes an access log only with --access-log, which is not set: nothing to filter.
        exec daphne --bind 0.0.0.0 --port "$port" --proxy-headers config.asgi:application
        ;;
    *)
        echo "docker-entrypoint: APP_SERVER must be 'gunicorn' or 'daphne', not '$server'." >&2
        exit 1
        ;;
esac

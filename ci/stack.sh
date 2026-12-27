#!/usr/bin/env bash
# Throwaway NERDZ stack that serves this template, used by ci/check.sh.
#
#   ci/stack.sh up     build (or refresh) and start the stack
#   ci/stack.sh down   stop and remove the containers
#   ci/stack.sh logs   print the PHP error log and the site's one (logpath: where they are)
#
# Everything comes from public sources: nerdz.eu (git), the database schema
# (nerdzeu/docker) with the migrations production has (nerdzeu/nerdz-api, db/migrations),
# the PHP image the site runs in production (nerdzeu/docker-php).
# Pages are served by `php -S` behind Caddy, because the site always builds https:// URLs.
# The template is mounted as template 1 (the test user's choice) and as template 0
# (what guests get), so both logged-in and guest pages render with it.
#
# Settings (environment):
#   NERDZ_SRC          use this nerdz.eu checkout instead of cloning one
#   NERDZ_BRANCH       the branch under test (the CI sets it): the changes that need each other are
#                      in branches with the same name, so nerdz.eu and nerdz-api are taken from
#                      theirs when they have it and it is not merged yet, or else from master
#   NERDZ_REF          nerdz.eu branch to clone (default: see NERDZ_BRANCH)
#   NERDZ_DOCKER_REF   nerdzeu/docker branch for the schema (default: master)
#   NERDZ_API_REF      nerdzeu/nerdz-api branch for the migrations (default: see NERDZ_BRANCH)
#   NERDZ_API_SRC      use the migrations of this nerdz-api checkout instead of cloning one
#   NERDZ_CI_DIR       work directory (default: ~/.cache/nerdz-template-ci)
#   NERDZ_CI_PG_PORT / NERDZ_CI_PHP_PORT / NERDZ_CI_TLS_PORT  (55432 / 58080 / 58443)
set -euo pipefail

TPL_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
CI_DIR="$TPL_DIR/ci"
WORK=${NERDZ_CI_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/nerdz-template-ci}
PG_PORT=${NERDZ_CI_PG_PORT:-55432}
PHP_PORT=${NERDZ_CI_PHP_PORT:-58080}
TLS_PORT=${NERDZ_CI_TLS_PORT:-58443}
NERDZ_REF=${NERDZ_REF:-}
DOCKER_REF=${NERDZ_DOCKER_REF:-master}
API_REF=${NERDZ_API_REF:-}
BRANCH=${NERDZ_BRANCH:-master}
PHP_IMAGE=${NERDZ_PHP_IMAGE:-nerdzeu/docker-php:1.3.0}
PG_IMAGE=postgres:18.7-trixie
CADDY_IMAGE=caddy:2
NAME=nerdz-tplci
HOSTS="www static mobile media api"

log() { printf '\033[1;34m[stack]\033[0m %s\n' "$*" >&2; }

down() {
    docker rm -f "$NAME-pg" "$NAME-php" "$NAME-tls" >/dev/null 2>&1 || true
}

# the branch of a repository of nerdzeu to test with: $BRANCH if it is there and not merged, or master
ref_of() {
    local url="https://github.com/nerdzeu/$1.git" tmp ref=master
    if [ "$BRANCH" != master ] && git ls-remote -q --exit-code "$url" "refs/heads/$BRANCH" >/dev/null; then
        tmp=$(mktemp -d)
        git init -q --bare "$tmp"
        # only the commits: enough to know whether the branch is in master
        git -C "$tmp" fetch -q --filter=tree:0 "$url" refs/heads/master:refs/heads/master "refs/heads/$BRANCH:refs/heads/tested"
        git -C "$tmp" merge-base --is-ancestor tested master || ref=$BRANCH
        rm -rf "$tmp"
    fi
    echo "$ref"
}

source_tree() {
    if [ -n "${NERDZ_SRC:-}" ]; then
        NERDZ=$(cd "$NERDZ_SRC" && pwd)
        log "using nerdz.eu from $NERDZ"
        return
    fi
    [ -n "$NERDZ_REF" ] || NERDZ_REF=$(ref_of nerdz.eu)
    NERDZ="$WORK/nerdz.eu"
    if [ -d "$NERDZ/.git" ]; then
        log "updating nerdz.eu ($NERDZ_REF)"
        git -C "$NERDZ" fetch -q --depth 1 origin "$NERDZ_REF"
        git -C "$NERDZ" reset -q --hard FETCH_HEAD
    else
        log "cloning nerdz.eu ($NERDZ_REF)"
        git clone -q --depth 1 --branch "$NERDZ_REF" https://github.com/nerdzeu/nerdz.eu.git "$NERDZ"
    fi
}

composer_install() {
    # dependencies are installed into the work directory and mounted over class/vendor:
    # always fresh for this composer.json and composer.lock (the versions production runs),
    # and a checkout's own vendor/ is never used or touched
    local d="$WORK/composer"
    if [ -f "$d/class/vendor/autoload.php" ] && cmp -s "$NERDZ/composer.json" "$d/composer.json" &&
        cmp -s "$NERDZ/composer.lock" "$d/composer.lock"; then
        return
    fi
    log "composer install"
    rm -rf "$d" && mkdir -p "$d"
    cp "$NERDZ/composer.json" "$NERDZ/composer.lock" "$d/"
    docker run --rm -u "$(id -u):$(id -g)" -e COMPOSER_HOME=/tmp/composer -v "$d:/app" -w /app composer:2 \
        install --no-dev --no-interaction --no-progress --ignore-platform-reqs >&2
}

tls_cert() {
    local d="$WORK/tls"
    [ -f "$d/cert.pem" ] && return
    log "creating a self-signed certificate for *.local.nerdz.eu"
    mkdir -p "$d"
    openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=local.nerdz.eu" \
        -addext "subjectAltName=DNS:local.nerdz.eu,DNS:*.local.nerdz.eu" \
        -keyout "$d/key.pem" -out "$d/cert.pem" 2>/dev/null
    chmod 644 "$d/key.pem"
    # Chrome trusts exactly this key via --ignore-certificate-errors-spki-list (see ci/common.cjs)
    openssl x509 -in "$d/cert.pem" -pubkey -noout | openssl pkey -pubin -outform der |
        openssl dgst -sha256 -binary | base64 > "$d/spki"
}

start_postgres() {
    [ -n "${NERDZ_API_SRC:-}" ] || [ -n "$API_REF" ] || API_REF=$(ref_of nerdz-api)
    log "starting postgres on :$PG_PORT"
    docker run -d --name "$NAME-pg" --network host \
        -e POSTGRES_PASSWORD=postgres \
        "$PG_IMAGE" -c port="$PG_PORT" -c fsync=off >/dev/null
    for _ in $(seq 60); do
        # the entrypoint restarts the server once initdb is done: wait for the final one
        if docker logs "$NAME-pg" 2>&1 | grep -q "PostgreSQL init process complete" &&
            docker exec "$NAME-pg" pg_isready -q -h 127.0.0.1 -p "$PG_PORT" -U postgres; then
            break
        fi
        sleep 1
    done
    log "loading schema (nerdzeu/docker@$DOCKER_REF), migrations (${NERDZ_API_SRC:-nerdzeu/nerdz-api@$API_REF}) and seed"
    curl -fsSL --retry 5 --retry-connrefused "https://raw.githubusercontent.com/nerdzeu/docker/$DOCKER_REF/postgres/init/create/schema.pgsql" -o "$WORK/schema.pgsql"
    # same layout as production: the schema is owned by postgres, the site connects as nerdz
    local psql=(docker exec -i "$NAME-pg" psql -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PG_PORT")
    "${psql[@]}" -U postgres -c "CREATE ROLE nerdz LOGIN PASSWORD 'nerdz'" -c "CREATE DATABASE nerdz OWNER nerdz" >/dev/null
    "${psql[@]}" -U postgres -d nerdz < "$WORK/schema.pgsql" >/dev/null
    # the schema is the base: production also has the API's migrations, which the site uses
    local api="$WORK/nerdz-api"
    if [ -n "${NERDZ_API_SRC:-}" ]; then
        api=$(cd "$NERDZ_API_SRC" && pwd)
    else
        rm -rf "$api"
        git clone -q --depth 1 --branch "$API_REF" --filter=blob:none --sparse https://github.com/nerdzeu/nerdz-api.git "$api"
        git -C "$api" sparse-checkout set db/migrations
    fi
    for migration in "$api"/db/migrations/*.sql; do
        "${psql[@]}" -U postgres -d nerdz < "$migration" >/dev/null
    done
    "${psql[@]}" -U postgres -d nerdz -c "GRANT ALL ON SCHEMA public TO nerdz" \
        -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO nerdz" -c "GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO nerdz" >/dev/null
    PGPASSWORD=nerdz "${psql[@]}" -U nerdz -d nerdz < "$CI_DIR/seed.sql" >/dev/null
}

start_php() {
    log "starting php ($PHP_IMAGE) on :$PHP_PORT"
    mkdir -p "$WORK/logs" "$NERDZ/tpl/0" "$NERDZ/tpl/1"
    : > "$WORK/logs/php.log"
    # the site's own error log (System::dumpError: database errors and the like), kept
    # out of the checkout and checked like the PHP one
    : > "$WORK/logs/site-error.log"
    # minified files are generated (and gitignored): start from none, so nothing stale is served
    find "$TPL_DIR" -path "$TPL_DIR/node_modules" -prune -o \( -name '*.jsmin.js' -o -name '*.cssmin.css' \) -type f -print0 | xargs -0r rm -f
    # empty the caches (template minification markers, compiled templates) but keep the folders
    for d in "$NERDZ/tmp" "$NERDZ/ssltmp"; do
        mkdir -p "$d"
        if ! find "$d" -mindepth 1 ! -name .gitkeep -delete 2>/dev/null; then
            log "cannot empty $d: it holds files of another user (e.g. root); remove them and retry"
            exit 1
        fi
    done
    sed "s/@PG_PORT@/$PG_PORT/" "$CI_DIR/config.json.in" > "$WORK/config.json"
    docker run -d --name "$NAME-php" --network host -u "$(id -u):$(id -g)" \
        -e PHP_CLI_SERVER_WORKERS=4 \
        -v "$NERDZ:/srv/http/nerdz.eu" \
        -v "$WORK/composer/class/vendor:/srv/http/nerdz.eu/class/vendor:ro" \
        -v "$TPL_DIR:/srv/http/nerdz.eu/tpl/0" \
        -v "$TPL_DIR:/srv/http/nerdz.eu/tpl/1" \
        -v "$WORK/config.json:/srv/http/nerdz.eu/config.json:ro" \
        -v "$CI_DIR/php.ini:/usr/local/etc/php/conf.d/zz-ci.ini:ro" \
        -v "$CI_DIR/router.php:/router.php:ro" \
        -v "$WORK/logs:/logs" \
        -v "$WORK/logs/site-error.log:/srv/http/nerdz.eu/data/error.log" \
        "$PHP_IMAGE" php -S "127.0.0.1:$PHP_PORT" -t /srv/http/nerdz.eu /router.php >/dev/null
}

start_tls() {
    log "starting caddy (TLS) on :$TLS_PORT"
    cat > "$WORK/Caddyfile" <<EOF
{
    admin off
    auto_https off
    persist_config off
}
https://:$TLS_PORT {
    tls /tls/cert.pem /tls/key.pem
    reverse_proxy 127.0.0.1:$PHP_PORT
}
EOF
    docker run -d --name "$NAME-tls" --network host \
        -v "$WORK/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$WORK/tls:/tls:ro" \
        "$CADDY_IMAGE" caddy run --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
}

wait_ready() {
    local resolve=()
    for h in $HOSTS; do resolve+=(--resolve "$h.local.nerdz.eu:$TLS_PORT:127.0.0.1"); done
    for _ in $(seq 60); do
        if curl -fsk "${resolve[@]}" -o /dev/null "https://www.local.nerdz.eu:$TLS_PORT/index.php"; then
            log "ready: https://www.local.nerdz.eu (mapped to 127.0.0.1:$TLS_PORT)"
            return
        fi
        sleep 1
    done
    log "the site did not come up"
    docker logs "$NAME-php" >&2 || true
    exit 1
}

up() {
    mkdir -p "$WORK"
    case "$WORK/" in "$TPL_DIR"/*) log "NERDZ_CI_DIR must be outside the template"; exit 1 ;; esac
    source_tree
    composer_install
    tls_cert
    down
    start_postgres
    start_php
    start_tls
    wait_ready
}

case "${1:-}" in
    up) up ;;
    down) down ;;
    logs) for f in php.log site-error.log; do echo "--- $f"; cat "$WORK/logs/$f"; done ;;
    logpath) echo "$WORK/logs/php.log" "$WORK/logs/site-error.log" ;;
    *) echo "usage: $0 up|down|logs|logpath" >&2; exit 2 ;;
esac

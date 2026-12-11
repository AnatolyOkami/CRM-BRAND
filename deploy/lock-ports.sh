#!/usr/bin/env bash
# Closes the ports of the Supabase containers to the internet: the database pooler (5432, 6543) and the gateway
# (8000) must be reachable from this machine only; the internet gets in through the web server over HTTPS.
# Docker publishes ports around the firewall (ufw), so the firewall alone does not close them.
#
#   sudo deploy/lock-ports.sh                    # closes the ports
#   sudo deploy/lock-ports.sh --disable-signup   # also switches off self sign-up (GOTRUE_DISABLE_SIGNUP)
#
# Supabase restarts for a few seconds. The data stays as it is.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(id -u)" = "0" ] || { echo "Run as root: sudo $0" >&2; exit 1; }
ENV_FILE="${CRM_WEB_ENV:-$PWD/deploy/web.env}"
[ -f "$ENV_FILE" ] && { set -a; . "$ENV_FILE"; set +a; }
SUPABASE_DIR="${SUPABASE_DIR:-/opt/supabase}"
[ -f "$SUPABASE_DIR/.env" ] || { echo "Missing $SUPABASE_DIR/.env" >&2; exit 1; }
stamp="$(date +%Y%m%d-%H%M%S)"

target="$SUPABASE_DIR/docker-compose.override.yml"
if [ -f "$target" ] && ! cmp -s deploy/docker-compose.override.yml "$target"; then
  cp "$target" "$target.bak-$stamp"
  echo "The old override is kept as $target.bak-$stamp"
fi
cp deploy/docker-compose.override.yml "$target"

cp "$SUPABASE_DIR/.env" "$SUPABASE_DIR/.env.bak-$stamp"
chmod 600 "$SUPABASE_DIR/.env.bak-$stamp"

# The .env of Supabase names the compose files to read (COMPOSE_FILE=docker-compose.yml): then the override file is
# ignored, so it has to be named there too
current="$(grep -E '^COMPOSE_FILE=' "$SUPABASE_DIR/.env" | tail -1 | cut -d= -f2- || true)"
case ":${current:-docker-compose.yml}:" in
  *:docker-compose.override.yml:*) ;;
  *)
    new="${current:-docker-compose.yml}:docker-compose.override.yml"
    if grep -qE '^COMPOSE_FILE=' "$SUPABASE_DIR/.env"; then
      sed -i "s#^COMPOSE_FILE=.*#COMPOSE_FILE=$new#" "$SUPABASE_DIR/.env"
    else
      echo "COMPOSE_FILE=$new" >> "$SUPABASE_DIR/.env"
    fi
    echo "The override file is added to COMPOSE_FILE in $SUPABASE_DIR/.env"
    ;;
esac

if [ "${1:-}" = "--disable-signup" ]; then
  if grep -q '^DISABLE_SIGNUP=' "$SUPABASE_DIR/.env"; then
    sed -i 's#^DISABLE_SIGNUP=.*#DISABLE_SIGNUP=true#' "$SUPABASE_DIR/.env"
  else
    echo 'DISABLE_SIGNUP=true' >> "$SUPABASE_DIR/.env"
  fi
  echo "Self sign-up is switched off (colleagues are still added by the administrators)"
fi

cd "$SUPABASE_DIR"
docker compose config -q
echo "== Restart with the closed ports"
docker compose up -d

echo "== Waiting for the gateway"
for _ in $(seq 1 30); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/auth/v1/health || true)"
  [ "$code" = "401" ] || [ "$code" = "200" ] && break
  sleep 2
done
echo "gateway on this machine answers HTTP $code"

echo "== Ports that still listen on every address (the web ports 22, 80, 443 are expected)"
ss -tlnH | awk '{print $4}' | grep -Ev '^(127\.|\[::1\])' | sed 's/.*://' | sort -un | tr '\n' ' '
echo
[ -n "${API_DOMAIN:-}" ] && echo "public API answers HTTP $(curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$API_DOMAIN/auth/v1/health" || true) (401 is right: the key is missing)"

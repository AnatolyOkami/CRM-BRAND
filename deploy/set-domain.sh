#!/usr/bin/env bash
# Moves the CRM to your own domain names (instead of the sslip.io ones).
#
#   cd /opt/crm && deploy/set-domain.sh crm.example.ru api.example.ru
#
# Before running it, create two DNS records "A" at the registrar of the domain, both with the IP of this server:
#   crm.example.ru -> <IP of the server>      api.example.ru -> <IP of the server>
# The script checks the records, changes the settings (a copy of both files is kept next to them), restarts
# the services and rebuilds the app. Everybody has to sign in again once. The data stays as it is.
set -euo pipefail
cd "$(dirname "$0")/.."

WEB="${1:?Usage: $0 <crm-domain> <api-domain>   e.g. $0 crm.example.ru api.example.ru}"
API="${2:?Usage: $0 <crm-domain> <api-domain>}"
for name in "$WEB" "$API"; do
  if ! printf '%s' "$name" | grep -Eq '^([a-z0-9-]+\.)+[a-z]{2,}$'; then
    echo "Not a domain name (small letters, no https://, no slash): $name" >&2
    exit 1
  fi
done

ENV_FILE="${CRM_WEB_ENV:-$PWD/deploy/web.env}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
SUPABASE_ENV="$SUPABASE_DIR/.env"
[ -f "$SUPABASE_ENV" ] || { echo "Missing $SUPABASE_ENV" >&2; exit 1; }

echo "== Check the DNS records"
server_ip="$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)"
ok=1
for name in "$WEB" "$API"; do
  found="$(getent ahostsv4 "$name" | awk '{print $1}' | sort -u | tr '\n' ' ')"
  echo "  $name -> ${found:-nothing}"
  case " $found " in
    *" $server_ip "*) ;;
    *) ok=0 ;;
  esac
done
if [ "$ok" != 1 ]; then
  echo "A domain does not point to this server ($server_ip) yet. Add the A records, wait 5-30 minutes and run again." >&2
  exit 1
fi

OLD_API="${API_DOMAIN}"
echo "== Settings"
stamp="$(date +%Y%m%d-%H%M%S)"
cp "$ENV_FILE" "$ENV_FILE.bak-$stamp"
cp "$SUPABASE_ENV" "$SUPABASE_ENV.bak-$stamp"
chmod 600 "$ENV_FILE.bak-$stamp" "$SUPABASE_ENV.bak-$stamp"
set_value() { # file name value
  if grep -q "^$2=" "$1"; then
    sed -i "s#^$2=.*#$2=$3#" "$1"
  else
    printf '%s=%s\n' "$2" "$3" >> "$1"
  fi
}
set_value "$ENV_FILE" WEB_DOMAIN "$WEB"
set_value "$ENV_FILE" API_DOMAIN "$API"
set_value "$ENV_FILE" VITE_SUPABASE_URL "https://$API"
set_value "$SUPABASE_ENV" SUPABASE_PUBLIC_URL "https://$API"
set_value "$SUPABASE_ENV" API_EXTERNAL_URL "https://$API/auth/v1"
set_value "$SUPABASE_ENV" SITE_URL "https://$WEB"
set_value "$SUPABASE_ENV" ADDITIONAL_REDIRECT_URLS "https://$WEB"

echo "== Restart Supabase with the new addresses"
(cd "$SUPABASE_DIR" && docker compose up -d)

# Pictures and files are saved with their full address: the old address is replaced by the new one
if [ -n "$OLD_API" ] && [ "$OLD_API" != "$API" ]; then
  echo "== Addresses of the saved files"
  docker exec -i "${DB_CONTAINER:-supabase-db}" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q <<SQL
update public.deal_notes set attachments = array(select replace(e::text, 'https://$OLD_API/', 'https://$API/')::jsonb from unnest(attachments) e)
  where attachments is not null and attachments::text like '%$OLD_API%';
update public.contact_notes set attachments = array(select replace(e::text, 'https://$OLD_API/', 'https://$API/')::jsonb from unnest(attachments) e)
  where attachments is not null and attachments::text like '%$OLD_API%';
update public.contacts set avatar = replace(avatar::text, 'https://$OLD_API/', 'https://$API/')::jsonb where avatar::text like '%$OLD_API%';
update public.companies set logo = replace(logo::text, 'https://$OLD_API/', 'https://$API/')::jsonb where logo::text like '%$OLD_API%';
update public.sales set avatar = replace(avatar::text, 'https://$OLD_API/', 'https://$API/')::jsonb where avatar::text like '%$OLD_API%';
SQL
fi

echo "== Rebuild the app and the web server"
deploy/update.sh

cat <<MSG

Done. The CRM is now at https://$WEB (the API is https://$API).
- Everybody signs in again once.
- The links of the partner forms and of the site hooks changed their address: print them again with deploy/seed-partners.sh.
- The old sslip.io addresses stop working.
MSG

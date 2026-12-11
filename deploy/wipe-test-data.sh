#!/usr/bin/env bash
# Removes ALL working data created while testing, before the real work starts: deals, contacts, companies, notes,
# tasks, orders of the workshops, installations, payments, history, notifications and the uploaded files.
# It keeps the setting of the system: the people and their roles, the offices, the partners and their form links,
# the sources, the tags and the business settings. The numbering of the requests starts from 1 again.
#
#   sudo deploy/wipe-test-data.sh
#
# A copy of the database (and of the uploaded files) is made first and kept in /root/crm-before-wipe/. It contains
# the data of your clients: delete it when it is not needed any more. The script shows what will be removed and
# asks to type DELETE.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(id -u)" = "0" ] || { echo "Run as root: sudo $0" >&2; exit 1; }
ENV_FILE="${CRM_WEB_ENV:-$PWD/deploy/web.env}"
[ -f "$ENV_FILE" ] && { set -a; . "$ENV_FILE"; set +a; }
SUPABASE_DIR="${SUPABASE_DIR:-/opt/supabase}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
API="${API_URL:-http://127.0.0.1:8000}"
BACKUP_DIR="${BACKUP_DIR:-/root/crm-before-wipe}"
SERVICE_KEY="${SERVICE_ROLE_KEY:-$(grep -E '^SERVICE_ROLE_KEY=' "$SUPABASE_DIR/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d "'\"")}"
[ -n "$SERVICE_KEY" ] || { echo "SERVICE_ROLE_KEY not found" >&2; exit 1; }

psqlq() { docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -tA -q "$@"; }

WIPE_TABLES="public.contact_notes public.deal_notes public.deal_materials public.deal_parts public.deal_payments \
public.deal_stage_history public.install_departures public.notification_events public.order_stage_history \
public.production_order_materials public.production_order_notes public.production_orders public.tasks \
private.deal_commands public.deals public.contacts public.companies"
BUCKETS="attachments order-files"

count() { psqlq -c "select count(*) from $1"; }

echo "== What is in the system now"
for t in public.deals public.contacts public.companies public.deal_notes public.tasks public.production_orders; do
  printf '  %-28s %s\n' "$t" "$(count "$t")"
done
for b in $BUCKETS; do
  printf '  %-28s %s\n' "files in $b" "$(psqlq -c "select count(*) from storage.objects where bucket_id = '$b'")"
done
echo "== What stays"
for t in public.sales public.staff_roles public.offices public.lead_partners public.lead_sources public.tags; do
  printf '  %-28s %s\n' "$t" "$(count "$t")"
done

if [ "${1:-}" = "--confirm" ] && [ "${2:-}" = "DELETE" ]; then
  answer="DELETE"
else
  echo
  read -r -p "Everything above under \"What is in the system now\" will be removed for good. Type DELETE to continue: " answer
fi
[ "$answer" = "DELETE" ] || { echo "Cancelled, nothing was changed."; exit 1; }

stamp="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
echo "== Copy of the database -> $BACKUP_DIR/db-$stamp.sql.gz"
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres | gzip > "$BACKUP_DIR/db-$stamp.sql.gz"
chmod 600 "$BACKUP_DIR/db-$stamp.sql.gz"
[ -s "$BACKUP_DIR/db-$stamp.sql.gz" ] || { echo "The copy is empty, stopping" >&2; exit 1; }
if [ -d "$SUPABASE_DIR/volumes/storage" ]; then
  echo "== Copy of the uploaded files -> $BACKUP_DIR/files-$stamp.tar.gz"
  tar -czf "$BACKUP_DIR/files-$stamp.tar.gz" -C "$SUPABASE_DIR/volumes" storage
  chmod 600 "$BACKUP_DIR/files-$stamp.tar.gz"
fi

echo "== Uploaded files"
for b in $BUCKETS; do
  while :; do
    names="$(psqlq -c "select coalesce(json_agg(name), '[]'::json) from (select name from storage.objects where bucket_id = '$b' limit 500) s")"
    [ "$names" = "[]" ] && break
    code="$(curl -s -o /tmp/wipe-files.out -w '%{http_code}' -X DELETE "$API/storage/v1/object/$b" \
      -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' \
      -d "{\"prefixes\": $names}")"
    if [ "$code" != "200" ]; then echo "Deleting files of $b failed (HTTP $code): $(cat /tmp/wipe-files.out)" >&2; exit 1; fi
  done
  echo "  $b: empty"
done

echo "== Working data"
# one transaction: all or nothing
psqlq <<SQL
begin;
truncate table $(echo $WIPE_TABLES | sed 's/ /, /g') restart identity cascade;
commit;
SQL

echo "== After"
for t in public.deals public.contacts public.companies public.deal_notes public.tasks public.production_orders; do
  printf '  %-28s %s\n' "$t" "$(count "$t")"
done
for t in public.sales public.staff_roles public.offices public.lead_partners; do
  printf '  %-28s %s (kept)\n' "$t" "$(count "$t")"
done
echo
echo "Done. The copy stays in $BACKUP_DIR: delete it when you are sure (it holds the data of your clients)."

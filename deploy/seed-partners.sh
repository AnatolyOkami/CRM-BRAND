#!/usr/bin/env bash
# Creates, for each office, the form link of the Avito contractor and the connection of the office website, and
# prints the links. Safe to run again: what exists is not duplicated, the links are printed again.
#
#   sudo deploy/seed-partners.sh
#
# The printed links hold secrets (the "key=" part of the site links): send them only to the person who connects the
# form, not into a chat open to everybody. The same links are in the CRM, section "Источники и партнёры".
set -euo pipefail

cd "$(dirname "$0")"
ENV_FILE="${ENV_FILE:-web.env}"
[ -f "$ENV_FILE" ] && set -a && . "./$ENV_FILE" && set +a
: "${WEB_DOMAIN:?WEB_DOMAIN is not set (deploy/web.env)}"
: "${API_DOMAIN:?API_DOMAIN is not set (deploy/web.env)}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"

psql_run() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

# office code | office name used in the names of the connections
OFFICES=(
  "brend|Brend Media"
  "mix|Mix Media"
  "project|Project Media"
)

ensure_partner() { # name, kind, source, office code
  psql_run -c "
    insert into public.lead_partners (name, kind, source, is_active, office_id)
    select '$1', '$2', '$3', true, o.id from public.offices o
    where o.code = '$4' and not exists (select 1 from public.lead_partners p where p.name = '$1' and p.office_id = o.id);
    insert into private.lead_partner_secrets (partner_id, secret)
    select p.id, encode(extensions.gen_random_bytes(24), 'hex') from public.lead_partners p
    where p.name = '$1' and p.kind = 'website' and not exists (select 1 from private.lead_partner_secrets s where s.partner_id = p.id);"
}

for entry in "${OFFICES[@]}"; do
  code="${entry%%|*}"
  name="${entry#*|}"
  form_name="Авито — подрядчик ($name)"
  site_name="Сайт ($name)"
  ensure_partner "$form_name" partner avito "$code"
  ensure_partner "$site_name" website website "$code"
  form_code="$(psql_run -t -A -c "select p.code from public.lead_partners p where p.name = '$form_name';")"
  site_row="$(psql_run -t -A -F ' ' -c "select p.code, s.secret from public.lead_partners p join private.lead_partner_secrets s on s.partner_id = p.id where p.name = '$site_name';")"
  site_code="${site_row%% *}"
  site_secret="${site_row#* }"
  echo "== $name"
  echo "   Форма для подрядчика Авито (откроется без входа):"
  echo "     https://$WEB_DOMAIN/#/lead/$form_code"
  echo "   Ссылка для формы сайта (Тильда: вебхук; WordPress: вебхук формы):"
  echo "     https://$API_DOMAIN/hook/lead?code=$site_code&key=$site_secret"
  echo
done

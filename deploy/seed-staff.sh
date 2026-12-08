#!/usr/bin/env bash
# Creates (or updates) many accounts at once from a CSV file, with the office and the role of every person.
#
#   sudo deploy/seed-staff.sh /root/staff.csv
#
# CSV, one account per line, no header:   role,office,first name,last name,e-mail,password
#   role    one of: manager, office_head, designer, shop_typography, shop_wide_format, shop_signs, installer, owner
#   office  brend, mix, project, or "-" for a person who works for every office (workshops, installer, owner, admin)
#   A line starting with "#" is ignored. An "office_head" with office "-" becomes the global administrator who
#   manages the users; an office head of one office sees only that office.
# Running it again for an existing e-mail resets the password, the office and the role. Delete the CSV after use:
# it holds the passwords. Nothing is kept in the repository.
set -euo pipefail

CSV="${1:-}"
[ -f "$CSV" ] || { echo "Usage: deploy/seed-staff.sh <file.csv>" >&2; exit 1; }
SUPABASE_DIR="${SUPABASE_DIR:-/opt/supabase}"
ENV_FILE="$SUPABASE_DIR/.env"
API="${API_URL:-http://127.0.0.1:8000}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE" >&2; exit 1; }

psql_run() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

SERVICE_KEY="$(grep -E '^SERVICE_ROLE_KEY=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d "'\"")"
[ -n "$SERVICE_KEY" ] || { echo "SERVICE_ROLE_KEY is not in $ENV_FILE" >&2; exit 1; }

out="$(mktemp)"
trap 'rm -f "$out"' EXIT

created=0
updated=0
failed=0
while IFS=, read -r -u 3 role office first last email password || [ -n "${role:-}" ]; do
  role="$(printf '%s' "$role" | tr -d '\r[:space:]')"
  case "$role" in ""|"#"*) continue;; esac
  office="$(printf '%s' "$office" | tr -d '\r[:space:]')"
  email="$(printf '%s' "$email" | tr -d '\r[:space:]' | tr '[:upper:]' '[:lower:]')"
  password="$(printf '%s' "$password" | tr -d '\r')"
  first="$(printf '%s' "$first" | sed 's/^ *//;s/ *$//')"
  last="$(printf '%s' "$last" | sed 's/^ *//;s/ *$//')"

  # these characters would break the JSON and the SQL below
  bad=false
  for value in "$first" "$last" "$email" "$password"; do
    case "$value" in *"'"*|*'"'*|*'\\'*) bad=true;; esac
  done
  case "$role" in
    manager|office_head|designer|shop_typography|shop_wide_format|shop_signs|installer|owner) ;;
    *) bad=true;;
  esac
  case "$office" in brend|mix|project|-) ;; *) bad=true;; esac
  [[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || bad=true
  [ -n "$first" ] && [ "${#password}" -ge 8 ] || bad=true
  if $bad; then
    echo "SKIPPED (invalid line): $role,$office,$first,$last,$email" >&2
    failed=$((failed + 1))
    continue
  fi

  id="$(cat /proc/sys/kernel/random/uuid)"
  psql_run -c "insert into public.user_invitations (user_id) values ('$id');"
  body="$(printf '{"id":"%s","email":"%s","password":"%s","email_confirm":true,"user_metadata":{"first_name":"%s","last_name":"%s"}}' \
    "$id" "$email" "$password" "$first" "$last")"
  code="$(curl -s -o "$out" -w '%{http_code}' -X POST "$API/auth/v1/admin/users" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' -d "$body")"
  if [ "$code" = "200" ] || [ "$code" = "201" ]; then
    state="created"
    created=$((created + 1))
  else
    psql_run -c "delete from public.user_invitations where user_id = '$id';"
    if grep -q 'email_exists\|already' "$out"; then
      uid="$(psql_run -t -A -c "select user_id from public.sales where email = '$email';")"
      if [ -z "$uid" ]; then
        echo "$email: exists in sign-in but not in the CRM" >&2
        failed=$((failed + 1))
        continue
      fi
      pwbody="$(printf '{"password":"%s","ban_duration":"none"}' "$password")"
      curl -s -o /dev/null -X PUT "$API/auth/v1/admin/users/$uid" \
        -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' -d "$pwbody"
      state="updated"
      updated=$((updated + 1))
    else
      echo "$email: could not be created ($code): $(cat "$out")" >&2
      failed=$((failed + 1))
      continue
    fi
  fi

  # the office goes in before the roles; the administrator flag (who manages the users) is for office-less heads
  office_sql="null"
  [ "$office" != "-" ] && office_sql="(select id from public.offices where code = '$office')"
  is_admin=false
  [ "$role" = "office_head" ] && [ "$office" = "-" ] && is_admin=true
  psql_run -c "
    update public.sales set disabled = false, office_id = $office_sql, administrator = $is_admin where email = '$email';
    delete from public.staff_roles where sales_id = (select id from public.sales where email = '$email');
    insert into public.staff_roles (sales_id, role) select id, '$role' from public.sales where email = '$email';"
  echo "$email: $state ($role, office $office)"
done 3<"$CSV"

echo
echo "Created: $created, updated: $updated, skipped: $failed."
echo "Now delete the CSV: shred -u '$CSV' (it holds the passwords)."
[ "$failed" -eq 0 ]

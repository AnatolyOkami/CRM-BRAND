#!/usr/bin/env bash
# Creates one test account for each working role, so that the work of every role can be checked by signing in
# as that person. The accounts are marked "test-" and live next to the real ones: switch them off when done.
#
#   sudo deploy/create-test-users.sh            # asks for the base of the passwords (not shown)
#   sudo deploy/create-test-users.sh --disable  # switches every test account off
#
# The password of an account is "<base>-<login>", for example Base-test-manager. The base is typed here and is
# not kept in the repository.
set -euo pipefail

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

# ban the sign-in of a test account ("none" lifts the ban)
set_ban() {
  curl -s -o /dev/null -X PUT "$API/auth/v1/admin/users/$1" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' \
    -d "{\"ban_duration\":\"$2\"}"
}

if [ "${1:-}" = "--disable" ]; then
  psql_run -c "update public.sales set disabled = true where email like 'test-%@crm.test';"
  for uid in $(psql_run -t -A -c "select user_id from public.sales where email like 'test-%@crm.test';"); do
    set_ban "$uid" "876000h"
  done
  echo "The test accounts are switched off."
  exit 0
fi

if [ -z "${TEST_PASSWORD_BASE:-}" ]; then
  read -r -s -p "Base of the test passwords, at least 6 characters (not shown): " TEST_PASSWORD_BASE
  echo
fi
[ "${#TEST_PASSWORD_BASE}" -ge 6 ] || { echo "The base is too short" >&2; exit 1; }
case "$TEST_PASSWORD_BASE" in *"'"*|*'"'*|*'\\'*) echo "Quotes and backslashes are not allowed" >&2; exit 1;; esac

# Every designer may send to a workshop now: the account that tested the separate permission is switched off
old="test-designer-send@crm.test"
old_uid="$(psql_run -t -A -c "select user_id from public.sales where email = '$old';")"
if [ -n "$old_uid" ]; then
  psql_run -c "update public.sales set disabled = true where email = '$old';"
  set_ban "$old_uid" "876000h"
  echo "$old: switched off (not needed any more)"
fi

# login | first name | last name | roles (comma separated)
ACCOUNTS=(
  "test-manager|Менеджер|Тестовый|manager"
  "test-office|Руководитель|Тестовый|office_head"
  "test-designer|Дизайнер|Тестовый|designer"
  "test-typography|Типография|Тестовый|shop_typography"
  "test-wide|Широкоформатная|Тестовый|shop_wide_format"
  "test-signs|Вывески|Тестовый|shop_signs"
  "test-installer|Монтажник|Тестовый|installer"
)

for line in "${ACCOUNTS[@]}"; do
  IFS='|' read -r login first last roles <<<"$line"
  email="$login@crm.test"
  password="$TEST_PASSWORD_BASE-$login"
  id="$(cat /proc/sys/kernel/random/uuid)"

  # a person who is not the first account needs an invitation, as for any new colleague
  psql_run -c "insert into public.user_invitations (user_id) values ('$id');"
  body="$(printf '{"id":"%s","email":"%s","password":"%s","email_confirm":true,"user_metadata":{"first_name":"%s","last_name":"%s"}}' \
    "$id" "$email" "$password" "$first" "$last")"
  code="$(curl -s -o /tmp/create-test-user.out -w '%{http_code}' -X POST "$API/auth/v1/admin/users" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' -d "$body")"
  if [ "$code" != "200" ] && [ "$code" != "201" ]; then
    # the invitation is not needed when the account exists already
    psql_run -c "delete from public.user_invitations where user_id = '$id';"
    if grep -q 'email_exists\|already' /tmp/create-test-user.out; then
      echo "$email: exists already, the roles are set again"
    else
      echo "$email: failed ($code): $(cat /tmp/create-test-user.out)" >&2
      exit 1
    fi
  else
    echo "$email: created"
  fi

  role_values=""
  IFS=',' read -ra list <<<"$roles"
  for role in "${list[@]}"; do role_values+="('$role'),"; done
  role_values="${role_values%,}"
  set_ban "$(psql_run -t -A -c "select user_id from public.sales where email = '$email';")" "none"
  # the office head manages the people of the company, which the server knows as the administrator flag
  is_admin=false
  case ",$roles," in *,office_head,*) is_admin=true;; esac
  psql_run -c "
    update public.sales set disabled = false, administrator = $is_admin where email = '$email';
    delete from public.staff_roles where sales_id = (select id from public.sales where email = '$email');
    insert into public.staff_roles (sales_id, role)
      select s.id, r.role from public.sales s, (values $role_values) as r(role) where s.email = '$email';"
done
rm -f /tmp/create-test-user.out

echo
echo "Done. Sign in with <login>@crm.test and the password <base>-<login>."
echo "Switch the accounts off when the check is over: sudo deploy/create-test-users.sh --disable"

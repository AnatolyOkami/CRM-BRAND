#!/usr/bin/env bash
# Creates one real account for a colleague and gives it a working role. Run it once per person, on the server:
#
#   sudo deploy/add-staff.sh
#
# It asks for the role, the name, the e-mail (the login) and the password (typed twice, not shown). Nothing is
# kept in the repository. Running it again for an existing e-mail resets the password and the role.
# To change the roles later (or to combine several), use "Команда" in the CRM as an administrator.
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

# role code | what it is
ROLES=(
  "manager|Менеджер по продажам (вся воронка сделок)"
  "office_head|Администратор / руководитель офиса (всё, включая сотрудников)"
  "designer|Дизайнер"
  "shop_typography|Цех: Типография"
  "shop_wide_format|Цех: Широкоформатная печать"
  "shop_signs|Цех: Вывески"
  "installer|Монтажник"
)

echo "Роль сотрудника:"
i=1
for line in "${ROLES[@]}"; do
  echo "  $i) ${line#*|}"
  i=$((i + 1))
done
read -r -p "Номер роли: " choice
[[ "$choice" =~ ^[0-9]+$ ]] && [ "$choice" -ge 1 ] && [ "$choice" -le "${#ROLES[@]}" ] || { echo "Нет такой роли" >&2; exit 1; }
role="${ROLES[$((choice - 1))]%%|*}"

read -r -p "Имя: " first
read -r -p "Фамилия: " last
read -r -p "E-mail (это логин): " email
read -r -s -p "Пароль, не короче 8 символов (не показывается): " password
echo
read -r -s -p "Пароль ещё раз: " again
echo
[ -n "$first" ] && [ -n "$last" ] && [ -n "$email" ] || { echo "Имя, фамилия и e-mail обязательны" >&2; exit 1; }
[ "$password" = "$again" ] || { echo "Пароли не совпали" >&2; exit 1; }
[ "${#password}" -ge 8 ] || { echo "Пароль слишком короткий" >&2; exit 1; }
# these characters would break the JSON and SQL below
for value in "$first" "$last" "$email" "$password"; do
  case "$value" in *"'"*|*'"'*|*'\\'*) echo "Кавычки и обратная косая черта не допускаются" >&2; exit 1;; esac
done
[[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "Похоже, e-mail записан неверно" >&2; exit 1; }
email="$(printf '%s' "$email" | tr '[:upper:]' '[:lower:]')"

id="$(cat /proc/sys/kernel/random/uuid)"
# a person who is not the first account needs an invitation, as for any new colleague
psql_run -c "insert into public.user_invitations (user_id) values ('$id');"
body="$(printf '{"id":"%s","email":"%s","password":"%s","email_confirm":true,"user_metadata":{"first_name":"%s","last_name":"%s"}}' \
  "$id" "$email" "$password" "$first" "$last")"
out="$(mktemp)"
trap 'rm -f "$out"' EXIT
code="$(curl -s -o "$out" -w '%{http_code}' -X POST "$API/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' -d "$body")"
if [ "$code" != "200" ] && [ "$code" != "201" ]; then
  psql_run -c "delete from public.user_invitations where user_id = '$id';"
  if grep -q 'email_exists\|already' "$out"; then
    echo "$email: уже есть, пароль и роль обновляются"
    uid="$(psql_run -t -A -c "select user_id from public.sales where email = '$email';")"
    [ -n "$uid" ] || { echo "Аккаунт есть в системе входа, но не в CRM" >&2; exit 1; }
    pwbody="$(printf '{"password":"%s","ban_duration":"none"}' "$password")"
    curl -s -o /dev/null -X PUT "$API/auth/v1/admin/users/$uid" \
      -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H 'Content-Type: application/json' -d "$pwbody"
  else
    echo "$email: не удалось создать ($code): $(cat "$out")" >&2
    exit 1
  fi
else
  echo "$email: создан"
fi

# the administrator role manages the people of the company, which the server knows as the administrator flag
is_admin=false
[ "$role" = "office_head" ] && is_admin=true
psql_run -c "
  update public.sales set disabled = false, administrator = $is_admin where email = '$email';
  delete from public.staff_roles where sales_id = (select id from public.sales where email = '$email');
  insert into public.staff_roles (sales_id, role) select id, '$role' from public.sales where email = '$email';"

echo
echo "Готово: $first $last ($email), роль: $role."
echo "Войти можно по e-mail и паролю, который вы только что ввели. Для следующего сотрудника запустите скрипт снова."

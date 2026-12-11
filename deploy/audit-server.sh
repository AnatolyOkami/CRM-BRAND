#!/usr/bin/env bash
# A read-only security check of this server. It changes nothing and never prints a secret (only OK / WARN / FAIL
# lines), so its whole output can be pasted into a chat.
#
#   sudo deploy/audit-server.sh
set -uo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${CRM_WEB_ENV:-$PWD/deploy/web.env}"
[ -f "$ENV_FILE" ] && { set -a; . "$ENV_FILE"; set +a; }
SUPABASE_DIR="${SUPABASE_DIR:-/opt/supabase}"
SENV="$SUPABASE_DIR/.env"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
ok=0; warn=0; fail=0
OK() { echo "OK    $*"; ok=$((ok + 1)); }
WARN() { echo "WARN  $*"; warn=$((warn + 1)); }
FAIL() { echo "FAIL  $*"; fail=$((fail + 1)); }
envval() { grep -E "^$1=" "$SENV" 2>/dev/null | head -1 | cut -d= -f2- | tr -d "'\""; }
psqlq() { docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -tA -q -c "$1" 2>/dev/null; }
code() { curl -s -o /dev/null -m 15 -w '%{http_code}' "$@" 2>/dev/null; }

echo "== Firewall and open ports"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then OK "firewall (ufw) is on"; else FAIL "firewall (ufw) is off"; fi
exposed="$(ss -tlnH 2>/dev/null | awk '{print $4}' | grep -Ev '^(127\.|\[::1\]|\[::ffff:127)' | sed 's/.*://' | sort -un | tr '\n' ' ')"
echo "      ports open to the internet on the machine: ${exposed:-none}"
for p in $exposed; do
  case "$p" in 22|80|443) ;; *) WARN "port $p listens on all addresses (the firewall may still block it)";; esac
done
if docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null | grep -E '0\.0\.0\.0:(5432|6543|8000|8443|3000|54321|54323)' >/dev/null; then
  FAIL "a database, gateway or Studio port of a container is open to everybody"
else
  OK "no database/gateway/Studio port of a container is open to everybody"
fi

echo "== SSH"
if command -v sshd >/dev/null; then
  s="$(sshd -T 2>/dev/null)"
  echo "$s" | grep -qi '^passwordauthentication yes' && WARN "SSH accepts passwords (keys are safer, and fail2ban is advised)" || OK "SSH does not accept passwords"
  echo "$s" | grep -qi '^permitrootlogin yes' && WARN "SSH lets root in with a password" || OK "root login by password is off"
fi
systemctl is-active --quiet fail2ban 2>/dev/null && OK "fail2ban is running" || WARN "fail2ban is not running (repeated guesses of the SSH password are not blocked)"
systemctl is-enabled --quiet unattended-upgrades 2>/dev/null && OK "automatic security updates are on" || WARN "automatic security updates are off"
n="$(apt list --upgradable 2>/dev/null | grep -c upgradable || true)"
[ "${n:-0}" -gt 20 ] && WARN "$n packages wait for an update (apt update && apt upgrade)" || OK "pending package updates: ${n:-0}"
[ -f /var/run/reboot-required ] && WARN "the server asks for a reboot after updates"

echo "== Secrets and settings (values are never shown)"
if [ -f "$SENV" ]; then
  perm="$(stat -c %a "$SENV")"; [ "$perm" -le 640 ] && OK "$SENV permissions $perm" || WARN "$SENV permissions $perm (should be 600)"
  for k in POSTGRES_PASSWORD JWT_SECRET DASHBOARD_PASSWORD SECRET_KEY_BASE; do
    v="$(envval $k)"
    if [ -z "$v" ]; then WARN "$k is empty"
    elif [ "${#v}" -lt 16 ]; then FAIL "$k is shorter than 16 characters"
    elif printf '%s' "$v" | grep -Eqi 'your-super-secret|insecure|this_password|changeme|password'; then FAIL "$k is a sample value from the documentation"
    else OK "$k is long and not a sample"; fi
  done
  envval ANON_KEY | grep -q . && echo "$(envval ANON_KEY)" | cut -d. -f2 | base64 -d 2>/dev/null | grep -q supabase-demo && FAIL "ANON_KEY is the public demo key"
  [ "$(envval DISABLE_SIGNUP)" = "true" ] && OK "self sign-up is switched off in the settings" || WARN "DISABLE_SIGNUP is not true (the database refuses strangers anyway; see the test below)"
else
  FAIL "$SENV is missing"
fi
[ -f "$ENV_FILE" ] && { perm="$(stat -c %a "$ENV_FILE")"; [ "$perm" -le 640 ] && OK "web.env permissions $perm" || WARN "web.env permissions $perm (should be 600)"; }
if git status --short 2>/dev/null | grep -q 'web.env'; then
  git check-ignore -q deploy/web.env || WARN "deploy/web.env is not ignored by git: never run git add on this server"
fi

echo "== The public site and the API"
if [ -n "${WEB_DOMAIN:-}" ] && [ -n "${API_DOMAIN:-}" ]; then
  h="$(curl -sI -m 15 "https://$WEB_DOMAIN/" 2>/dev/null)"
  [ -n "$h" ] && OK "https://$WEB_DOMAIN answers" || FAIL "https://$WEB_DOMAIN does not answer"
  for hd in strict-transport-security x-content-type-options x-frame-options referrer-policy permissions-policy; do
    echo "$h" | grep -qi "^$hd:" && OK "header $hd" || WARN "header $hd is missing"
  done
  echo "$h" | grep -qi '^content-security-policy:' && OK "Content-Security-Policy is set" || WARN "no Content-Security-Policy (a second layer against injected scripts)"
  [ "$(code "http://$WEB_DOMAIN/")" = "308" -o "$(code "http://$WEB_DOMAIN/")" = "301" ] && OK "http redirects to https" || WARN "http does not redirect to https"
  exp="$(echo | openssl s_client -servername "$WEB_DOMAIN" -connect "$WEB_DOMAIN:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [ -n "$exp" ]; then
    left=$(( ($(date -d "$exp" +%s) - $(date +%s)) / 86400 ))
    [ "$left" -gt 14 ] && OK "certificate of $WEB_DOMAIN is valid for $left more days" || WARN "certificate of $WEB_DOMAIN ends in $left days"
  fi
  key="${VITE_SB_PUBLISHABLE_KEY:-}"
  if [ -n "$key" ]; then
    for t in deals contacts sales companies deal_notes lead_partners staff_roles; do
      body="$(curl -s -m 15 -H "apikey: $key" "https://$API_DOMAIN/rest/v1/$t?select=*&limit=1")"
      case "$body" in
        "[]"|*'"code"'*|*'"message"'*) OK "an anonymous visitor reads nothing from $t" ;;
        *) FAIL "an anonymous visitor can read rows of $t" ;;
      esac
    done
    p="$(curl -s -m 15 -H "apikey: $key" "https://$API_DOMAIN/auth/v1/settings")"
    echo "$p" | grep -q '"disable_signup":true' && OK "the API reports that sign-up is disabled" || WARN "the API reports that sign-up is open (the database trigger refuses strangers: see test below)"
    lst="$(curl -s -m 15 -X POST -H "apikey: $key" -H 'Content-Type: application/json' -d '{"prefix":"","limit":1}' "https://$API_DOMAIN/storage/v1/object/list/attachments")"
    case "$lst" in
      "[]") OK "an anonymous visitor cannot list the files of the attachments bucket" ;;
      *'"name"'*) FAIL "an anonymous visitor can list the files of the attachments bucket" ;;
      *) OK "listing of the attachments bucket is refused to a visitor" ;;
    esac
  fi
  c="$(code "https://$API_DOMAIN/")"; echo "      the API root answers HTTP $c"
  c="$(code "https://$API_DOMAIN/project/default")"; { [ "$c" = "401" ] || [ "$c" = "404" ] || [ "$c" = "403" ]; } && OK "Studio is not open ($c)" || WARN "Studio path answers HTTP $c"
  # a rough check that the login does not allow endless guesses
  t=""; for i in $(seq 1 40); do t="$t $(code -X POST -H "apikey: ${key:-x}" -H 'Content-Type: application/json' -d '{"email":"nobody@example.invalid","password":"x"}' "https://$API_DOMAIN/auth/v1/token?grant_type=password")"; done
  echo "$t" | grep -q 429 && OK "login attempts are limited (HTTP 429 seen)" || WARN "forty wrong logins in a row were not limited (use long passwords; a limit at the web server is advised)"
fi

echo "== Containers"
bad="$(docker ps --format '{{.Names}} {{.Status}}' 2>/dev/null | grep -Ei 'unhealthy|restarting' || true)"
[ -z "$bad" ] && OK "every container is healthy" || FAIL "containers with a problem: $bad"

echo "== Accounts (only counts)"
if psqlq "select 1" >/dev/null 2>&1; then
  echo "      people in the CRM: $(psqlq "select count(*) from public.sales where not disabled") active, $(psqlq "select count(*) from public.sales where disabled") switched off"
  echo "      owners: $(psqlq "select count(*) from public.staff_roles where role='owner'"), administrators: $(psqlq "select count(*) from public.sales where administrator and not disabled")"
  t="$(psqlq "select count(*) from public.sales where not disabled and (email like 'test-%@crm.test' or email like '%@test.local')")"
  [ "${t:-0}" = "0" ] && OK "no active test accounts" || WARN "$t active test accounts (deploy/create-test-users.sh --disable)"
  o="$(psqlq "select count(*) from public.sales where not disabled and office_id is null and not exists (select 1 from public.staff_roles r where r.sales_id = sales.id and r.role in ('owner','shop_typography','shop_wide_format','shop_signs','installer'))")"
  if [ "${o:-0}" = "0" ]; then OK "every office person has an office"; else
    WARN "$o active people have no office, so they work for every office:"
    psqlq "select '        - ' || first_name || ' ' || last_name from public.sales where not disabled and office_id is null and not exists (select 1 from public.staff_roles r where r.sales_id = sales.id and r.role in ('owner','shop_typography','shop_wide_format','shop_signs','installer'))"
  fi
  echo "      deals: $(psqlq "select count(*) from public.deals"), contacts: $(psqlq "select count(*) from public.contacts")"
else
  WARN "the database container could not be asked"
fi

echo "== Backups and disk"
if crontab -l 2>/dev/null | grep -q backup || ls /etc/cron.d 2>/dev/null | grep -qi crm; then OK "a backup job is scheduled"; else WARN "no scheduled backup job found"; fi
use="$(df --output=pcent / | tail -1 | tr -dc 0-9)"; [ "${use:-0}" -lt 85 ] && OK "disk is ${use}% full" || WARN "disk is ${use}% full"

echo
echo "Result: $ok OK, $warn WARN, $fail FAIL"

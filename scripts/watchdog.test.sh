#!/usr/bin/env bash
#
# Drive scripts/watchdog.sh against stubs and assert what the channel is told.
# The rules under test: a healthy stack says nothing, one outage produces one
# "restarting" line and one "back up" line, an outage inside the cooldown stays
# silent, and a recovery is only announced when the outage was. Nothing here
# touches Docker, the network or real backups.
#
# Usage: bash scripts/watchdog.test.sh   (exit 0 = every case behaved)
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dih-watchdog-test.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/repo/scripts" "$work/backups"

cp "$root/scripts/watchdog.sh" "$root/scripts/notify-status.sh" "$work/repo/scripts/"
printf 'DISCORD_TOKEN=stub\nDIH_UPDATES_WEBHOOK=https://example.invalid/hook\n' >"$work/repo/.env"
# A fresh dump keeps the backup and drill alarms quiet for every case.
: >"$work/backups/idleclans-test.sql.gz"

cat >"$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  inspect) printf '%s\n' "${STUB_HEALTH:?}" ;;
  compose) [ "${2:-}" = ps ] && printf 'fakeid\n' ;;
esac
exit 0
STUB

# The webhook body arrives as `--data @file`, so the stub copies the payload
# itself, which is what the cases assert on.
cat >"$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in
    @*) if [ -f "${arg#@}" ]; then cat "${arg#@}" >>"${STUB_HOOK:?}"; printf '\n' >>"${STUB_HOOK:?}"; fi ;;
  esac
done
exit 0
STUB
chmod +x "$work/bin"/*

hook="$work/hook.log"
state="$work/watchdog-state"
: >"$hook"

run() { # <health>
  ( cd "$work/repo" && env PATH="$work/bin:$PATH" REPO_DIR="$work/repo" STATE_FILE="$state" \
      BACKUP_DIR="$work/backups" SERVICES=bot STUB_HEALTH="$1" STUB_HOOK="$hook" \
      bash scripts/watchdog.sh ) >"$work/last.log" 2>&1
}
count() { grep -c '^{' "$hook" 2>/dev/null || true; }
fail() { echo "FAIL $1"; sed 's/^/    /' "$work/last.log" | tail -5; exit 1; }

run healthy
[ "$(count)" = 0 ] || fail 'a healthy stack posted to the channel'
[ ! -f "$state" ] || fail 'a healthy stack wrote a state file'

run unhealthy
[ "$(count)" = 1 ] || fail "one outage posted $(count) messages, expected 1"
grep -qF 'Restarting the bot' "$hook" || fail 'the outage message is missing'
grep -qF '"allowed_mentions":{"parse":[]}' "$hook" || fail 'the outage message could ping a role'
grep -qF '<@&' "$hook" && fail 'the outage message mentions a role'
grep -q '^unhealthy ' "$state" || fail "state after an outage is '$(cat "$state")'"

run healthy
[ "$(count)" = 2 ] || fail "recovery posted $(count) total messages, expected 2"
grep -qF 'Bot back up' "$hook" || fail 'the recovery message is missing'
grep -q '^healthy ' "$state" || fail "state after a recovery is '$(cat "$state")'"

run unhealthy
[ "$(count)" = 2 ] || fail "a second outage inside the cooldown posted $(count) total, expected 2"
grep -q '^unhealthy ' "$state" || fail "state after a silent outage is '$(cat "$state")'"

run healthy
[ "$(count)" = 2 ] || fail "a recovery of a silent outage posted $(count) total, expected 2"

echo 'watchdog: 5 cases ok'

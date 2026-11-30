#!/usr/bin/env bash
#
# Post one status line to the updates webhook: a deploy starting, a deploy that
# finished, or the watchdog seeing the stack go down and come back.
#
# Every status message here is silent. `allowed_mentions` is empty, so a status
# post can never ping the release role; only notify-release.sh mentions it, once
# per release. Users who want a ping opt in with per-channel notifications.
#
# Usage: notify-status.sh <deploy-start|deploy-done|degraded|recovered> <text>
# Silent by default: without DIH_UPDATES_WEBHOOK the script says why and exits 0,
# and a failed POST never fails the deploy or the watchdog run.
set -euo pipefail

REPO_DIR=${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
kind=${1:-}
shift || true
text=${*:-}

case "$kind" in
  deploy-start|deploy-done|degraded|recovered) ;;
  *)
    echo "usage: $0 <deploy-start|deploy-done|degraded|recovered> <text>" >&2
    exit 2
    ;;
esac
if [ -z "$text" ]; then
  echo "usage: $0 $kind <text>" >&2
  exit 2
fi

hook=$(grep -m1 '^DIH_UPDATES_WEBHOOK=' "$REPO_DIR/.env" 2>/dev/null | cut -d= -f2- || true)
if [ -z "$hook" ]; then
  echo "DIH_UPDATES_WEBHOOK is not set: skipping the $kind notice"
  exit 0
fi

# The text is built by the caller and carries backticks and version dots, so let
# node do the escaping instead of quoting rules that a future message would break.
payload=$(mktemp "${TMPDIR:-/tmp}/dih-status.XXXXXX")
trap 'rm -f "$payload"' EXIT
TEXT="$text" node -e '
  process.stdout.write(JSON.stringify({
    content: process.env.TEXT.slice(0, 1900),
    allowed_mentions: { parse: [] },
  }));
' >"$payload"

curl -fsS -m 10 -o /dev/null -H 'Content-Type: application/json' \
  --data @"$payload" "$hook" || echo "status notice ($kind) failed to post"

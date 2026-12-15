#!/usr/bin/env bash
# STAGING ONLY. The panel's Monitor on a live that runs on Insanger (owner, 2026-12-08): the fake Master gets a LISTEN-ONLY token, nobody else can ask for one, nothing is written to the room.
# Creates one test audio live as the fake host and removes it again. It asks the Insanger vendor for a few tokens (no media is connected).
#
#   scripts/staging/verify_monitor.sh
#
# Reads ~/sabalive-secrets/staging.env (STAGING_URL, STAGING_PUBLISHABLE_KEY, STAGING_TEST_PASSWORD). Prints PASS / FAIL per step; nothing secret is printed.
set -uo pipefail
cd "$(dirname "$0")/../.."
command -v curl >/dev/null || { echo "curl not found"; exit 2; }
command -v jq >/dev/null || { echo "jq not found (brew install jq)"; exit 2; }

ENV_FILE="${STAGING_ENV_FILE:-$HOME/sabalive-secrets/staging.env}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE. See docs/STAGING.md."; exit 2; }
set -a; . "$ENV_FILE"; set +a
: "${STAGING_URL:?}" "${STAGING_PUBLISHABLE_KEY:?}" "${STAGING_TEST_PASSWORD:?}"
PROD=$(grep -E "static const String productionUrl" lib/config/supabase_config.dart | grep -oE 'https://[a-z0-9]+\.supabase\.co')
[ "$STAGING_URL" != "$PROD" ] || { echo "STAGING_URL is the production address. Refusing."; exit 2; }
DOMAIN="staging.sabalive.test"
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT

FAILED=0
pass() { printf '  PASS  %s\n' "$1"; }
fail() { printf '  FAIL  %s%s\n' "$1" "${2:+  <- $2}"; FAILED=$((FAILED + 1)); }
check() { if [ "$2" = "true" ]; then pass "$1"; else fail "$1" "${3:-}"; fi; }
yes_if() { if "$@"; then echo true; else echo false; fi; }

login() { curl -s -m 20 -X POST "$STAGING_URL/auth/v1/token?grant_type=password" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$1@$DOMAIN\",\"password\":\"$STAGING_TEST_PASSWORD\"}" | jq -r '.access_token // empty'; }
uid_of() { curl -s -m 20 "$STAGING_URL/auth/v1/user" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "Authorization: Bearer $1" | jq -r '.id'; }
rest() { local tok="$1" method="$2" path="$3" body="${4:-}"; curl -s -m 30 -X "$method" "$STAGING_URL/rest/v1/$path" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -H 'Prefer: return=representation' ${body:+-d "$body"}; }
ask() { local tok="$1" room="$2" role="$3" ghost="$4"; curl -s -m 30 -o "$TMP" -w '%{http_code}' -X POST "$STAGING_URL/functions/v1/livekit-token" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -d "{\"channelName\":\"$room\",\"role\":\"$role\",\"ghost\":$ghost}"; }
claim() { jq -r '.token | split(".")[1] | gsub("-";"+") | gsub("_";"/") | . + ("=" * ((4 - (length % 4)) % 4)) | @base64d | fromjson | '"$1" "$TMP" 2>/dev/null; }
why() { jq -r '.error // empty' "$TMP" 2>/dev/null | head -c 150; }

echo "Panel Monitor check on STAGING  $(date -u +%Y-%m-%d\ %H:%M:%S) UTC"
HOST=$(login host1); USER=$(login user1); MASTER=$(login master)
[ -n "$HOST" ] && [ -n "$USER" ] && [ -n "$MASTER" ] || { fail "sign in as the fake host, user and Master"; exit 1; }
HOST_ID=$(uid_of "$HOST"); MASTER_ID=$(uid_of "$MASTER")

R=$(rest "$HOST" POST live_streams "{\"host_id\":\"$HOST_ID\",\"title\":\"zz-verify monitor\",\"category\":\"Chatting\",\"mode\":\"audio\",\"seat_count\":8,\"rtc_provider\":\"livekit\"}")
SID=$(echo "$R" | jq -r 'if type=="array" then .[0].id else empty end')
[ -n "$SID" ] || { fail "create a test live" "$R"; exit 1; }
check "a new live on staging runs on Insanger, as on production" "$(echo "$R" | jq -r '.[0].rtc_server == "insanger"')" "rtc_server: $(echo "$R" | jq -r '.[0].rtc_server')"

CODE=$(ask "$MASTER" "$SID" subscriber true)
check "the Master's Monitor gets a token (HTTP 200)" "$(yes_if [ "$CODE" = "200" ])" "HTTP $CODE $(why)"
check "from the Insanger server, for the Master's own account" "$(jq -r --arg m "$MASTER_ID" '.server == "insanger" and .identity == $m' "$TMP")"
check "it is for this room and may NOT publish (listen only)" "$(claim ".video.room == \"$SID\" and .video.canPublish != true and .video.roomJoin == true")"
BASE=$(jq -r '.url // empty' "$TMP" | sed 's#^wss:#https:#; s#/$##'); T=$(jq -r '.token // empty' "$TMP")
V=$(curl -s -m 20 "$BASE/rtc/validate?access_token=$T")
check "the Insanger server accepts that token" "$(yes_if [ "$V" = "success" ])" "$(printf %s "$V" | head -c 80)"

CODE=$(ask "$MASTER" "$SID" publisher true)
check "the Monitor can never ask to speak (403)" "$(yes_if [ "$CODE" = "403" ])" "HTTP $CODE $(why)"
CODE=$(ask "$USER" "$SID" subscriber true)
check "an ordinary user cannot ask to watch this way (403)" "$(yes_if [ "$CODE" = "403" ])" "HTTP $CODE $(why)"
N=$(rest "$MASTER" GET "live_stream_viewers?select=viewer_id&live_stream_id=eq.$SID" | jq 'length')
check "nothing was written to the room's viewer list" "$(yes_if [ "$N" = "0" ])" "$N rows"

rest "$HOST" PATCH "live_streams?id=eq.$SID" '{"status":"ended"}' >/dev/null
rest "$HOST" DELETE "live_streams?id=eq.$SID" >/dev/null
S=$(rest "$HOST" GET "live_streams?select=status&id=eq.$SID" | jq -r '.[0].status // "gone"')
check "the test live is gone or ended" "$(yes_if [ "$S" = "gone" -o "$S" = "ended" ])" "$S"

[ "$FAILED" = 0 ] && echo "RESULT: ALL PASSED" || echo "RESULT: $FAILED FAILED"
exit "$FAILED"

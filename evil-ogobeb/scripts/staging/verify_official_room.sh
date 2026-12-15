#!/usr/bin/env bash
# STAGING ONLY. The official 24/7 audio room (migration 20261208150000) with the exact REST calls the panel and the app make, as the fake Master and fake users.
# Opens a room for the fake host2, chooses an admin, leaves it SILENT for 2.5 minutes (the stale-live job runs every minute and ends silent lives after 90 s), then closes it.
#
#   scripts/staging/verify_official_room.sh            # about 3 minutes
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

FAILED=0
pass() { printf '  PASS  %s\n' "$1"; }
fail() { printf '  FAIL  %s%s\n' "$1" "${2:+  <- $2}"; FAILED=$((FAILED + 1)); }
check() { if [ "$2" = "true" ]; then pass "$1"; else fail "$1" "${3:-}"; fi; }
yes_if() { if "$@"; then echo true; else echo false; fi; }

login() { curl -s -m 20 -X POST "$STAGING_URL/auth/v1/token?grant_type=password" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$1@$DOMAIN\",\"password\":\"$STAGING_TEST_PASSWORD\"}" | jq -r '.access_token // empty'; }
uid_of() { curl -s -m 20 "$STAGING_URL/auth/v1/user" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "Authorization: Bearer $1" | jq -r '.id'; }
rest() { local tok="$1" method="$2" path="$3" body="${4:-}"; curl -s -g -m 30 -X "$method" "$STAGING_URL/rest/v1/$path" -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -H 'Prefer: return=representation' ${body:+-d "$body"}; }
rpc() { rest "$1" POST "rpc/$2" "$3"; }
message() { jq -r 'if type=="object" then (.message // empty) else empty end' 2>/dev/null; }

echo "Official room check on STAGING  $(date -u +%Y-%m-%d\ %H:%M:%S) UTC"
MASTER=$(login master); OWNER=$(login host2); ADMIN=$(login user2); USER=$(login user3)
[ -n "$MASTER" ] && [ -n "$OWNER" ] && [ -n "$ADMIN" ] && [ -n "$USER" ] || { fail "sign in as the fake accounts"; exit 1; }
OWNER_ID=$(uid_of "$OWNER"); ADMIN_ID=$(uid_of "$ADMIN"); USER_ID=$(uid_of "$USER")

SID=""
cleanup() {
  [ -n "$SID" ] || return 0
  rpc "$MASTER" admin_set_official_room_admin "{\"p_stream\":\"$SID\",\"p_admin\":\"$ADMIN_ID\",\"p_on\":false}" >/dev/null
  rest "$MASTER" PATCH "live_streams?id=eq.$SID&status=eq.live" "{\"status\":\"ended\",\"ended_at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" >/dev/null
}
trap cleanup EXIT

R=$(rpc "$USER" admin_open_official_room "{\"p_host\":\"$OWNER_ID\",\"p_title\":\"zz-verify official\",\"p_seats\":8}")
check "an app user cannot open an official room" "$(yes_if [ -n "$(echo "$R" | message)" ])" "$R"
R=$(rpc "$MASTER" admin_open_official_room "{\"p_host\":\"$OWNER_ID\",\"p_title\":\"zz-verify official\",\"p_seats\":8}")
SID=$(echo "$R" | jq -r 'if type=="string" then . else empty end' 2>/dev/null)
check "the Master opens the room" "$(yes_if [ -n "$SID" ])" "$R"
[ -n "$SID" ] || { echo "RESULT: $FAILED FAILED"; exit 1; }
R=$(rpc "$MASTER" admin_set_official_room_admin "{\"p_stream\":\"$SID\",\"p_admin\":\"$ADMIN_ID\",\"p_on\":true}")
check "the Master chooses an admin" "$(yes_if [ -z "$(echo "$R" | message)" ])" "$R"

# the panel's two reads, exactly as src/lib/officialRoom.js asks them
R=$(rest "$MASTER" GET "official_rooms?select=stream_id,stream:live_streams!inner(id,title,status,seat_count,viewer_count,host_id,host:profiles!live_streams_host_id_fkey(id,name,username,display_id))&stream.status=eq.live")
check "the panel's room list shows it with its account" "$(echo "$R" | jq -r --arg s "$SID" --arg h "$OWNER_ID" 'any(.[]; .stream.id == $s and .stream.host.id == $h and .stream.seat_count == 8)' 2>/dev/null)" "$(echo "$R" | head -c 200)"
R=$(rest "$MASTER" GET "live_room_admins?select=host_id,admin:profiles!live_room_admins_admin_id_fkey(id,name,username,display_id)&host_id=in.($OWNER_ID)")
check "the panel's admin list shows the admin" "$(echo "$R" | jq -r --arg a "$ADMIN_ID" 'any(.[]; .admin.id == $a)' 2>/dev/null)" "$(echo "$R" | head -c 200)"

# the app's read (lib/data/official_rooms.dart) and what people do in the room
R=$(rest "$USER" GET "official_rooms?select=stream_id&stream_id=eq.$SID")
check "the app can see the room is official" "$(echo "$R" | jq -r 'length == 1' 2>/dev/null)" "$R"
rpc "$USER" join_live_stream "{\"p_stream_id\":\"$SID\"}" >/dev/null
R=$(rpc "$USER" claim_seat "{\"p_stream_id\":\"$SID\",\"p_seat\":2}")
check "a person joins and takes a seat" "$(yes_if [ -z "$(echo "$R" | message)" ])" "$R"
R=$(rpc "$ADMIN" set_seat_lock "{\"p_stream_id\":\"$SID\",\"p_seat\":5,\"p_locked\":true}")
check "the admin locks a seat from the app" "$(yes_if [ -z "$(echo "$R" | message)" ])" "$R"
R=$(rpc "$USER" set_seat_lock "{\"p_stream_id\":\"$SID\",\"p_seat\":6,\"p_locked\":true}")
check "an ordinary person cannot" "$(yes_if [ -n "$(echo "$R" | message)" ])" "$R"
R=$(rpc "$ADMIN" kick_seat_occupant "{\"p_stream_id\":\"$SID\",\"p_seat\":2}")
check "the admin takes that person off the seat" "$(yes_if [ -z "$(echo "$R" | message)" ])" "$R"

echo "  ... leaving the room silent for 150 seconds"
sleep 150
R=$(rest "$USER" GET "live_streams?select=status,last_heartbeat_at,started_at&id=eq.$SID")
check "after 150 silent seconds the room is still open" "$(echo "$R" | jq -r '.[0].status == "live"' 2>/dev/null)" "$R"
check "and nobody ever beat for it (so it adds no live hours)" "$(echo "$R" | jq -r '(.[0].last_heartbeat_at[0:19]) == (.[0].started_at[0:19])' 2>/dev/null)" "$R"

cleanup
R=$(rest "$USER" GET "live_streams?select=status&id=eq.$SID")
check "the Master closes it" "$(echo "$R" | jq -r '.[0].status == "ended"' 2>/dev/null)" "$R"
SID=""

[ "$FAILED" = 0 ] && echo "RESULT: ALL PASSED" || echo "RESULT: $FAILED FAILED"
exit "$FAILED"

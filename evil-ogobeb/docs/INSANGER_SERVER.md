# Insanger: a second LiveKit server next to LiveCore (hidden and OFF)

Status (2026-12-05): the switch is built and tested. First "hidden and off" (owner: "keep both ... three-way switch ... keep Insanger hidden and off"); then the owner asked to start on production because Agora's time is running out
and **accepted the security weakness below** ("ignore this security issue for now"), so a **gateway mode** was built (see "Gateway mode"). Nothing sends a live to Insanger until the unlock AND the choice flags are on and `INSANGER_APP_ID` is set.

**Status (2026-12-06): new lives are back on LiveCore** (owner: "1 flip"; migration `20261206100000_insanger_choice_off.sql`, down script `rollbacks/20261206100000_down.sql`, applied to production 07:21 UTC; the first lives after it were on `livecore`).
Only `insanger_for_new_lives` is off; `insanger_allowed` and `rtc_livekit_new_lives` stay on, so Release Settings still shows the Insanger switch. Why: (1) the Insanger wallet hit its credit limit (about -$50, 90 users x $0.55), and its gateway answers 403
`balance_limit_reached` for every NEW user, which the app showed as "The Insanger server did not give a token"; (2) the Live Monitor / ghost watch is refused on an Insanger live (no hidden viewer), so it could open almost no live. Lives already running on Insanger stay there until they end.
Before turning the choice back on: top up the wallet (about $1,400 a month at today's use), and ask the vendor for a project-specific signing key and secret (sign mode takes over by itself) and a hidden-viewer option.

**Status (2026-12-06, later): LiveCore is out of the picture for new lives** (owner: "take LiveCore out of the picture"; migration `20261206120000_livekit_insanger_only.sql`, down script `rollbacks/20261206120000_down.sql`; prepared, applied only on the owner's word).
After the flip to LiveCore, 135 of 149 lives there ended within 3 minutes (median 24 s) while Insanger lives lasted a median 39 min, so the owner put new lives back on Insanger (`20261206110000`) and then asked for LiveCore to be taken out. A new MS cloud live is now ALWAYS on Insanger (`livekit_server_for_new()` returns 'insanger'); the two flags `insanger_allowed` / `insanger_for_new_lives` are no longer read.
The one switch left is **MS cloud for new lives** (`rtc_livekit_new_lives`): on = Insanger, off = Agora (the emergency fallback). 1:1 calls never used LiveCore (they run on Agora); only lives did. Lives already made keep their server; the `livecore` value stays allowed in the check constraint for them. The LiveCore secrets (`LIVEKIT_*`) are still set so those old rows and the Stream Test history keep working; remove them only after no live is left on it.

## What it is
"MS cloud" used to mean one server, **LiveCore** (`wss://saba-....livecore.cloud`, the `LIVEKIT_*` secrets). **Insanger Cloud** (`webrtc.insanger.com`, project "sabalive", region South East Asia, created 2026-12-05) runs the same
technology: its media gateway `wss://webrtc.insanger-cloud.com` answers like a LiveKit server (`/` says `OK`, `/rtc/validate` without a token says "no permissions to access the room"). So the app needs **no new SDK and no update**:
it already connects to whatever `url` a `livekit-token` answer carries. What was missing was *choosing the server per live*.

The three choices for a new live: **Agora** (switch `rtc_livekit_new_lives` OFF), **MS cloud / LiveCore** (switch ON, Insanger not chosen), **MS cloud / Insanger** (switch ON, Insanger unlocked and chosen).

## How the choice works (built)
- `live_streams.rtc_server` (`livecore` | `insanger`, NULL = `livecore`): written by a BEFORE INSERT trigger when the live is made, from `livekit_server_for_new()`, **never by the phone** (the insert grant is table-wide, so the trigger overwrites whatever the phone sent;
  no column grant lets a phone UPDATE it). A live keeps its server for life (a viewer who joins an hour later must land where the host is). Agora lives get NULL. Migration `20261205100000` (additive; down script in `supabase/rollbacks`).
- `livekit_server_for_new()` answers `insanger` only when **both** `app_config.feature_flags.insanger_allowed` (the UNLOCK) **and** `insanger_for_new_lives` (the CHOICE) are `true`; otherwise `livecore`. Both are plain booleans (the app only reads true / false flags).
- Edge Functions `livekit-token` and `staff-live-token` look at the room: a live -> its `rtc_server`; a PK arena `pk-<battle>` -> the server of the battle's first live (both hosts are handed the arena's url, so two lives on different servers can still meet);
  a staff probe room -> LiveCore unless the staff caller sends `"server": "insanger"` (so the Stream Test can compare servers while Insanger is hidden from everybody else); a 1:1 call -> LiveCore. They sign with that server's key and secret and answer its `url` (plus `server`).
  **Until `INSANGER_URL` / `INSANGER_API_KEY` / `INSANGER_API_SECRET` exist the functions behave exactly as before** (no extra database read; LiveCore's secret names are unchanged). Rules and tests: `supabase/functions/livekit-token/servers.ts` + `servers.test.ts`.
- Panel: Release Settings shows **"Insanger server for new MS cloud lives"** only while `insanger_allowed` is true (nothing is drawn otherwise); the Live Monitor list shows an "Insanger" badge on lives that are on it. `sabaliveadmin/src/lib/livekitServer.js` (tested).

## Why it is OFF: what we found (2026-12-05, tested inside the owner's logged-in dashboard)
1. **We cannot sign our own tokens.** The dashboard gives an *App ID* and an *App Certificate*; the server rejects both as LiveKit API keys ("invalid API key"). Tokens come only from the vendor's token gateway
   (`POST https://generate-webrtc-token.insanger-cloud.com/api/token/generate`, body `{mainData:{roomName,participantName,role}, appData:{appId}, metadata:{userId,liveType}}`).
2. **The gateway needs no secret.** With only the App ID it returned a **host** token (canPublish true, valid 24 hours) for any room and any user name; a wrong App ID gives 404 "Project not found". The App Certificate was not asked for.
3. **The App ID is inside every token** (`metadata` carries `appId`), readable by any app user. So any user could take their token, read the App ID, and mint host tokens for **any live** (publish into it, or push the real host out by joining with the same identity).
4. **No hidden viewer.** The request has no "invisible participant" option, so ghost accounts and the Live Monitor would be visible in rooms.
5. Their SDKs are React Native and Android Java only (no Flutter / iOS), brand new (1.0.0). We do not use them.
6. **Price: $0.55 per monthly active user** (pay-as-you-go, no per-minute charge). 2,485 people used a live in the last 30 days (2026-12-05), so about **$1,370 a month** if all went through Insanger. A test token for one user cost $0.55 (the wallet went to -$0.55).

The first build deliberately supported only the safe way (a LiveKit server with **its own API key and secret**, signed by our function, the same as LiveCore). The owner then accepted the weakness for now, so the gateway mode below was added. **The weakness stays until the vendor fixes it**; the safe mode takes over by itself the day `INSANGER_API_KEY` + `INSANGER_API_SECRET` (+ `INSANGER_URL`) are set.

## Gateway mode (built 2026-12-05, `supabase/functions/livekit-token/mint.ts`)
- The Edge Functions ask the vendor's token gateway with our App ID (secret `INSANGER_APP_ID`) **after** their own checks (signed in, not banned, who may publish, seats, PK rules). A phone never calls the gateway and never sees the App ID except inside the token's metadata (the weakness).
- Role: a publisher / seat holder / PK host asks for "host", everybody else "audience"; `liveType` audio or video.
- **Protections we could add:** the answer is CHECKED before it is passed on (same room, same identity, publish rights only when we asked for them); a gateway failure or timeout (8 s) is one plain sentence and never contains the App ID; the function still refuses banned people, seat rules etc. exactly as for LiveCore.
- **Not possible through the gateway (accepted):** ghost / Super Admin **invisible watching is refused** on an Insanger live (the Live Monitor says so; it will not silently become visible); token life is 24 hours whatever we ask; no say in the data-channel / source permissions.
- **PARKED, staging only (owner, 2026-12-08: "skip monitor for now"):** `mint.ts` there lets the PANEL's Monitor (Master / Super Admin, never a ghost account) in as a listen-only, NOT hidden participant (`listenerIfNoHiding`). Tokens checked with `scripts/staging/verify_monitor.sh`; real video / audio never tried. Do not take it to production without the owner's word; production behaves as the line above says.
- Secrets (set by the owner, never in chat or git): `INSANGER_APP_ID` (required), `INSANGER_URL` (optional, default `wss://webrtc.insanger-cloud.com`), `INSANGER_GATEWAY_URL` (optional, default the vendor's `.../api/token/generate`).
- **Residual risk, plainly:** anyone who is inside an Insanger live can read the App ID from their token and ask the gateway for a host token for any other room on that server (publish into it, or push its host out by joining with the same identity). Lives on Agora or LiveCore are not on that server and cannot be reached this way.
  The App ID can be replaced by creating a new project in the Insanger dashboard (a leaked old one then stops working); update `INSANGER_APP_ID` after that.
- **Instant fallback:** turn `insanger_for_new_lives` off (new lives start on LiveCore) or `rtc_livekit_new_lives` off (new lives start on Agora). Lives already running stay where they are.

## Telling the vendor a room is over (on staging AND production since 2026-12-07; STILL SENDS NOTHING to the vendor)
The vendor wrote: "Until you send a signal that the live stream has ended, the token will remain valid ... integrate a mechanism that notifies our backend as soon as the live session terminates."
Their public docs and the dashboard describe only the token call, so **the signal itself is not written: we are waiting for their specification** (address, method, authentication, body, answer; per room name or per token; safe to repeat; does it disconnect people / stop billing; may we call it for rooms that ended earlier).

- Migration `20261207100000` (down script in `supabase/rollbacks`): queue `rtc_room_closures`; triggers on `live_streams` (status becomes `ended`, whatever ended it, or a running live is deleted; Insanger lives only) and `pk_battles` (an arena's battle finished / cancelled); `send_room_closure` posts to the function through pg_net; pg_cron `retry-room-closures` every 5 minutes (8 tries, within 24 h; rows removed after 3 days). The triggers swallow every error: ending a live can never fail because of this.
- Function `insanger-room-end` (called only by the database; deploy with `--no-verify-jwt`). **`vendor.ts` is the one place to write the call**; today it returns null.
- Switch `app_config.feature_flags.insanger_room_closures` (missing = off): rows are queued either way, nothing is posted while it is off.
- `livekit-token` (`ended.ts`): no new token for an Insanger live that has ended, or for the arena of a finished / cancelled battle (403 "This live has ended"). LiveCore and Agora are untouched.
- **Production (2026-12-07, owner: "lets do it on production"):** migration `20261207100000` applied with `promote_step.sh` (backup `20261207T090550Z`, health + Play-app smoke passed before and after), then `insanger-room-end` v1 and `livekit-token` v5 deployed. The switch is OFF. Rollback: the down script, and `livekit-token` from git commit `ccf8bca` (identical to production's v4).
- To finish when the specification arrives: write `vendor.ts` + a test, set the `INSANGER_END_URL` secret (the owner), deploy `insanger-room-end`, switch the flag on with a migration. Rows from the previous 24 h are then sent by the retry job.
- Tests: `scripts/db/tests/insanger_room_closures_test.sql` (23 checks), `insanger-room-end/deliver.test.ts`, `livekit-token/ended.test.ts`. On staging (2026-12-07) ending a live reached the function and it wrote back; `verify_livekit_rooms.sh` passed. The "ended room gets no token" refusal was checked on the deployed staging function (running Insanger live and battle: token given; ended live and finished battle: 403).

## What the vendor must give us (message to send)
1. A **dedicated LiveKit API key and secret** for our project, so we sign our own tokens (seat rules, bans, ghost / hidden viewer, short validity). *or* make the gateway require the App Certificate (a signature or header) and remove the App ID from the token payload.
2. A shorter token validity than 24 hours. 3. An invisible-participant option. 4. How a "monthly active user" is counted and whether test users are billed.
5. The LiveKit server version, and whether it still answers the older `/rtc` path (our app's LiveKit client needs it; see `docs/MS_CLOUD_FULL_MIGRATION.md`).

## To turn it on later (each step the owner's explicit go; staging first)
1. Deploy order as always: migration `20261205100000` -> functions `livekit-token` and `staff-live-token` -> panel.
2. `supabase secrets set INSANGER_URL=wss://webrtc.insanger-cloud.com INSANGER_API_KEY=... INSANGER_API_SECRET=...` (values from the vendor, never in chat or git; the owner sets them).
3. Test on staging / with the Stream Test (probe rooms can name the server) on real phones: join, publish, seats, PK across servers, the Live Monitor.
4. Unlock: set `insanger_allowed` to `true` in `app_config.feature_flags` (a migration or the owner; there is no panel switch for the unlock on purpose). The panel then shows the choice; turn it on only for a small test first.
5. Instant fallback: turn `insanger_for_new_lives` off (new lives go to LiveCore), or `rtc_livekit_new_lives` off (new lives go to Agora). Lives already running stay where they are. Rollback of the schema: `supabase/rollbacks/20261205100000_down.sql` (drop the Insanger choice first).

## Not done on purpose
- The Stream Test page still compares Agora and LiveCore only (its results table accepts `agora` / `livekit`); adding Insanger there needs a database change and waits for working credentials.
- Calls (`call-...`) stay on LiveCore; Agora stays the other side of the switch. Nothing of this needs an app release.

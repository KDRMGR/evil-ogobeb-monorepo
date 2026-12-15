# Promotion plan, December 2026: the new app first, then the backend and the panel

Owner's order (2026-12-09): "all staging needs to be on prod, so we do the app changes first, and once the build is ready to go live we apply it on the panel and backend."
This file is the checklist for that. It was written from READ-ONLY checks (migration lists, function lists, git); nothing was applied. Follow the rules in `docs/DEPLOY_CHECKLIST.md` and the
root `CLAUDE.md` ("Production safety"); an approval covers one step only, so every production step below needs the owner's word in the conversation when it is time.

## 0. Rules that apply to every step
- Production is live: migrations ONE AT A TIME with `PROMOTE_CONFIRM=<version> scripts/prod/promote_step.sh <version> --apply` (never `supabase db push`: eight older migrations are pending and
  would all go at once). Needs a backup under 6 hours old (`scripts/prod/backup.sh` -> BACKUP OK, about 70 minutes), a clean `scripts/prod/healthcheck.sh` and `scripts/prod/smoke_play_app.sh`
  before and after (the script runs them).
- Order when something touches several places: migration -> functions -> panel / app. Here the owner chose the app first; that is safe because the new app was written to fail open on a
  database that lacks the pending migrations (section 2).
- Panel: `main` deploys production on every push. Never plain-push `sabaliveadmin` `main`: it holds commits that depend on unapplied migrations. Cut a branch from `origin/main`, carry only the intended
  files, push `branch:main`, check Vercel and the live bundle, then rebase local `main`.
- Nothing is committed or tagged without the owner's word. Version code: only when asked, and ask for Play Console's current maximum first.

## 1. What production is missing today (2026-12-09, `supabase migration list --linked`)
Eight repo migrations are NOT on production. Each has a down script in `supabase/rollbacks/` and a SQL test in `scripts/db/tests/`.

| Version | What it does | On staging? | Needed by | Notes |
|---|---|---|---|---|
| `20261111110000_rtc_test_runs` | table behind the panel's Stream Test page (new table, additive) | yes | panel Stream Test | the page is ALREADY on the live panel (checked `origin/main`), so it cannot save its runs until this is applied |
| `20261124110000_diamond_reset_5am` | schedule of the automatic diamond reset: 23:30 UTC = 05:00 India time | NO | nothing | **Check first** (section 3, item 2): the reset really ran at 05:00 on 1 Dec, so the schedule may already be set by hand and only the record is missing |
| `20261124120000_lucky_box_by_month` | month pick for the panel's Lucky Box page (new function) | NO | panel Lucky Box page | additive; the month-pick page is ALREADY on the live panel (`origin/main`), so it lacks its function until this is applied |
| `20261206120000_livekit_insanger_only` | body change: a new MS cloud live is always on Insanger, LiveCore cannot be chosen | NO | panel commit `29a25a0` | function body change on a trigger path: `lock_timeout` is built in; first check the switch "MS cloud for new lives" (`rtc_livekit_new_lives`) is on, because after this nothing but that switch decides the server |
| `20261208100000_leader_bonus_rewards` | Leader bonus rewards (piggy bank, leaderboards) are paid | yes | nothing in the app | until it is applied every bonus claim keeps being refused |
| `20261208110000_leader_repay_refused_rewards` | repays the refused bonus claims to the wallets (amount worked out when it runs) | yes | after the one above | moves real coins: re-read the amount against fresh data and get the owner's word on the figure the same day; read `leader_reward_repayments` afterwards; its down script takes them back (never below zero), the log stays so nothing is paid twice |
| `20261208120000_game_payout_limit_100` | game payout limit 100,000 -> 100 (the Games page can change it too) | yes | nothing | owner asked for the lower limit |
| `20261208150000_official_audio_room` | official 24/7 audio room (table `official_rooms`, two admin functions) | yes | the panel's Official room card; the new app hides "Still nothing from the host" there | additive |

"NO" on staging means the file was never rehearsed there (`supabase migration list` on the staging link shows it unapplied). The scratch-Postgres replay (`scripts/db/replay_migrations.sh`, ALL_OK on
238 migrations on 2026-12-09) covers the SQL, but the rule is to rehearse risky things on staging first: run `promote_step.sh <version> --apply --staging` for the three marked NO before production.
Already on production and fine: `20261208130000` (still pictures), `20261208140000` + `20261124100000` (agency picture), `20261205120000`, `20261207100000`.

**Edge Functions: nothing to deploy for this release.** Production's `livekit-token` (v5, 2026-12-07) and `insanger-room-end` already carry the room-ended code. The working tree's `livekit-token`
also holds the PARKED Monitor change (`listenerIfNoHiding` in `mint.ts` / `index.ts`): do NOT run `functions deploy livekit-token` from this tree until the owner un-parks it.

## 2. Phase A: the app (Play build) first
What the new app asks the server for that production may not have yet, and how it behaves (all fail open):
- `official_rooms` (table, pending `20261208150000`): any error answers "not an official room", exactly as before.
- Agency picture: `agency_ranking_pictures` is live on production; a failure shows initials.
- Live list: `rankings_daily` (live), hosts only; a failed read keeps the old order. The app never shows the featured "lift" (`featured_boost`).
- Wallet Games tab reads existing tables only.
Checklist:
1. Owner: the highest version code in Play Console (Play already refused +25 on 2026-11-20). Then set `version:` in `pubspec.yaml` (higher than that) and nothing else.
2. Commit (owner's word). The working tree has about 115 changed files. Group them: app code and assets; the seven new migration files + down scripts (three of them are ALREADY ON PRODUCTION but
   untracked in git: `20261205120000`, `20261207100000`, `20261208140000`); docs; the i18n tables. Keep OUT of the commits: the parked Monitor hunks (`livekit-token` `mint.ts` / `index.ts`
   `listenerIfNoHiding`, `scripts/staging/verify_monitor.sh`, and the panel's Monitor files).
3. `flutter analyze` (12 known infos), `flutter test`, `scripts/db/replay_migrations.sh` (ALL_OK).
4. `scripts/release/build_play_bundle.sh` (AAB; refuses a staging build, checks the release key and the production address), then `scripts/release/check_ar_in_apk.sh` on the same build's APK
   (`build_play_bundle.sh --apk`; the AAB itself is not checked by it). Leader games ship OPEN; VIP is "coming soon" in every build.
5. Test the matching APK on real phones first: filter (it now says why when it fails), gift sound (Popcorn then Cola), entry strip, gift without a still flash, music with headphones, agency ranking picture,
   live list order, a seat change keeps the voice.
6. Upload with **Managed publishing ON**; use an internal test track first: Google's own update check (`in_app_update`) only answers for a copy installed from Play, so that is its first real proof.
   Then staged rollout 10 / 25 / 50 / 100 %. Tag the commit `play-N`.

## 3. Open decisions before the release (owner)
1. Version code (above).
2. `20261124110000`: ask the owner to confirm the 05:00 schedule is already live (the 1 Dec reset ran at 05:00). If yes, record it without running it (`--record-only`); if not, apply it normally.
   Do not run SQL on production to find out unless the owner says so.
3. Panel commit `a33ce4c` (the plain message that a live on Insanger cannot be watched invisibly): recommended to include, it is only text and is true today; `29a25a0` may need it for a clean cherry-pick.
4. Brand risk flagged earlier: a few gift pictures or names may look like third-party brands (Play store review / trademarks); details are in HANDOFF.md (not in git).
5. Filter on lives: cause still unproven; the build only reports the reason. Ship anyway or wait for a phone with USB?

## 4. Phase B: when the build is live (owner says go for each step)
1. `scripts/prod/backup.sh` (BACKUP OK) and `scripts/prod/healthcheck.sh`.
2. Rehearse the three "NO" migrations on staging first (section 1), if not done yet.
3. Migrations, one at a time, in this order, each followed by a quick healthcheck + smoke (the script does it):
   `20261111110000` -> `20261124110000` (apply or record-only) -> `20261124120000` -> `20261206120000` -> `20261208100000` -> `20261208110000` (figure re-confirmed) -> `20261208120000` -> `20261208150000`.
4. Panel, from a branch cut off `origin/main`: (a) `29a25a0` (+ `a33ce4c` if chosen) after `20261206120000`; (b) the official-room files (`OfficialRoomCard.jsx`, `officialRoom.js`,
   `officialRoomRules.js` + test, the `goLive.jsx` hook-up, the `package.json` test line) after `20261208150000`; NOT the Monitor hunks of `ActiveRoomsGrid.jsx`, `GhostWatchModal.jsx`,
   `livekitServer.js`. Check Vercel Ready and a string of the new code in the live bundle (admin.sabalive.in and www.sabalive.in/admin).
5. Try the official room once with a test account, the Games page payout limit, Stream Test (Super Admin), Lucky Box month pick.

## 5. Phase C: after the forced update is done
- Panel -> Go Live -> turn the featured viewer "lift" Off (it only existed for old apps); later run `supabase/rollbacks/20261130110000_down.sql` when convenient.
- Panel -> Release Settings -> Android minimum version code: ONLY after the new build is at 100 % on Play (a number set too early locks everyone out). Keep "Force Google Play updates" on.
- Run healthcheck + smoke again; record the release in `HANDOFF.md` and tag `prod-YYYYMMDD`.

## 6. If something misbehaves
Healthcheck first, smoke second, then the down script of the suspect migration (`supabase/rollbacks/<version>_down.sql`; **never** the one for `20261124100000`, which now says so: it would delete
agency photos). Maintenance mode and "log out all users" are last resorts. A panel problem: revert the panel commit on `main` (Vercel redeploys), the database stays.

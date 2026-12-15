# sabaliveadmin (React + Vite admin panel)

Panel for Super/Master/Global/Country/Sub/Agency staff, plus `landing/` (separate Vite
project for the public site). Talks to Supabase with the anon key only; all authority
is Postgres RLS/RPCs and Edge Functions in the `sabalive` repo. No migrations here.

## Commands
```bash
cp .env.example .env.local   # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm install
npm run dev                  # http://localhost:5173
npm run build                # no test/lint setup; a clean build is the check
```
Deploys via one Vercel project (`npm run build:site`, panel under /admin/).

## Layout
- `src/App.jsx` routes per panel; `src/config/nav.js` sidebar per panel
  (items can carry `cap`); `src/lib/capabilities.js` per-account capability keys
  (mirror `role_baseline()` in SQL); `src/lib/*.js` data access (one file per area,
  Supabase calls + shaping); `src/pages/*` screens; `src/components/*` shared UI
  (`DataTable`, `EntityForm` drawer, `Modal`, `ConfirmDialog`, `AsyncView`).
- Privileged writes: RPCs or `supabase.functions.invoke(...)` (invite-staff,
  admin-update-staff-auth, ghost-admin). Never put service_role in the browser.

## Ghost / Live Monitor
- `pages/ghosts.jsx` (Super only) manages ghost IDs; `pages/liveMonitor.jsx` +
  `components/ActiveRoomsGrid.jsx` + `GhostWatchModal.jsx` watch lives invisibly via
  `agora-rtc-sdk-ng` (lazy-loaded) with a subscriber token from `agora-token`
  (`ghost: true`). Capability `monitor_lives` (on by default for Master).
- Queries that count/list users filter `.eq('is_ghost', false)`; this needs the
  ghost migration applied.
- `.trae/` is an untracked leftover from another tool; ignore it.

## Master/Super pages added with the app sync
`pages/master/{levels,coinSellers,support,luckyIds}.jsx`, `components/HandoverButton.jsx` (Transfer pages),
user detail Bag assign / Lucky ID / Edit profile in `pages/master/users.jsx`, helpers in `lib/{levels,
coinSellers,support,luckyIds,handover,userTools}.js`. Global and Country menus intentionally have no
Badge / Profile Frame / Leaderboard entries; Country has no Add Agency.

## Tags
`pages/master/tags.jsx` (Master `/admin/tags`, Super `/super/tags`) makes tags (name, emoji, order, active, and one of three looks: coloured pill, picture with the name inside it, or a
background picture the app writes the name on; pictures are uploaded to the `gift-assets` bucket) and gives them to users (search a user, tick tags, max 10).
Capability `manage_tags` is on by default for a Master and grantable to Global / Country / Sub Admin and Agency in Access Control; the SQL side is `staff_can_manage_tags()`
(sabalive migration `20261021190000`). Pure rules in `lib/profileTags.js` (tested), database calls in `lib/profileTagsApi.js`. While the tables are missing the page says so.
The preview (`TagPill`) draws a plate as big as its artwork with the name centred on it (as the app does), and a plate whose name has no letter or digit (`nameIsWritten`, e.g. ".") as the picture alone; `SvgaPlayer` takes `autoWidth` to follow an animation's own proportions.
Tag pictures accept **SVGA** (2026-10-25; `TAG_IMAGE_ACCEPT` starts with `.svga`, `isSvga(url)`; the page previews one with `SvgaPlayer`, for the picture look and the plate look). Badge
Management (`pages/master/platform.jsx`, `UPLOAD_ACCEPT`) already took SVGA / MP4 / GIF / WebP / PNG; the app now draws an uploaded SVGA badge or tag instead of the emoji / pill (MP4 still falls back to the emoji / pill on a profile).

## VIP Products (2026-11-06, built, tested on staging, not shipped)
`pages/master/vip.jsx` at `/admin/vip` (Platform -> VIP Products) and `/super/vip` (User Management -> VIP Products): the list (name with badge, price, days, benefits, owners now, order, status; Edit, Delete) and **Create VIP Product** (a drawer: name, short line, badge picture, price in coins, days, order, Active / Inactive, then **What this VIP includes**: tick any of the fixed benefits (all or a few), each with an optional name and picture; Entry Effect / Vehicle / Avatar Frame / Theme can also pick the Store item the buyer is given; **Custom benefits** are any name + picture, added any number of times).
Master and Super Admin only and NO permission key: the database (sabalive migration `20261106120000`: `admin_save_vip_product`, `admin_delete_vip_product`) checks `is_admin_or_above()` itself. Pure rules (`checkProduct`, the fixed `VIP_KINDS` list, `toggleKind`, `orderBenefits`, `vipError`) in `lib/vipProducts.js` (tested in `vipProducts.test.js`, part of `npm test`; the kind list is the SAME as the app's `lib/features/vip/vip_kinds.dart`, keep them in step), calls in `lib/vipApi.js`. Pictures upload to the `gift-assets` bucket (`uploadMedia('gift-assets', 'vip', file)`; SVGA, SVG, GIF, WebP, PNG). The page says "not installed" while the tables are missing. Inactive = hidden from the app and profiles, nobody can buy it, owners keep their days; Delete removes the product and everyone's ownership (Store items already given stay until their own end date). Benefits with no linked item are only LISTED in the app for now. **2026-11-14:** Join Entry Effect now links an ENTRY EFFECT Store item like Entry Effect (`VIP_KINDS`: `link: 'entry_effect'`; `checkProduct` refuses two DIFFERENT entry effects on one product, a person wears one); the kinds that work by themselves carry a `does` text (`kindDoes`: Comment Box, Hide Country, Short Profile Decoration, Colourful User Name, High Speed Upgrade) and the editor says so instead of "does nothing yet"; a purchase gives and puts on every linked item at once (sabalive migration `20261109100000`). Special Gift, Special Global Gift Effect, Video Call Frame, Higher Rank, Daily Check In, Guardian, Anti-Kick and Anti-Ban are still listed only (each needs the owner's rule). **"Use the picture above"** (owner, 2026-11-14; needs sabalive migration `20261114120000`): the Store-item picker of Entry Effect / Join Entry Effect / Vehicle / Avatar Frame / Theme has an extra choice `OWN_PICTURE` (`lib/vipProducts.js`). `checkProduct` turns it into `use_picture: true` (the placeholder never leaves the form; the picture is required) and the DATABASE makes a Store item with status `vip_only` from it (hidden from the Store, given and put on by the purchase) or, when the form carries the benefit's own item (`own_item_id`, set by `formFromProduct` from `link_vip_only`, read through the embed `store_items(status)` in `listVipProducts`), changes it in place. Entry Effect + Join Entry Effect: a picture on one and anything else on the other is refused (two items). The picture box of the effect kinds (entry / join entry / vehicle) also takes an MP4 (`acceptFor`). `listStoreItems` (the Store pages) and `listLinkableItems` (this page's pick list) leave `vip_only` items out (`.neq('status', 'vip_only')`). Tests in `vipProducts.test.js` (263 in `npm test`). NOT looked at in a browser (needs a Master login). UNCOMMITTED, not pushed (a panel push deploys production; push it only AFTER the migration is on production, or the save refuses `use_picture` silently by ignoring it).

**VIP, 2026-11-16 (owner: "Entry Effect only, remove Join Entry Effect"; "the room entry effect does not need to come from the Store, same for the other items"; "a tab to switch VIP / SVIP"; built, tested, UNCOMMITTED, not pushed; needs sabalive migration `20261116110000` for the tier):** `VIP_KINDS` has 18 kinds (Join Entry Effect is in `VIP_REMOVED_KINDS`: `formFromProduct` / `orderBenefits` / `checkProduct` drop it, so an old product saves cleanly without it). An Entry Effect / Vehicle / Avatar Frame / Theme benefit with a picture and no Store item makes its own item by itself (`checkProduct` sends `use_picture: true`; the "Use the picture above" choice is gone, the select is "Or give an existing Store item instead"; no picture and no item = listed only). A product has a **Tier** (VIP / SVIP: `VIP_TIERS`, a select in the form, a Tier column and filter in the list; `checkProduct` returns `tier`). `saveVipProduct` calls `admin_save_vip_product_v2` (tier) first and falls back to the old function for a VIP when v2 is missing (an SVIP then says it needs the database update); `listVipProducts` reads `tier` and retries without it on a project that lacks the column. The save also gives a NEWLY added item to everybody who already owns the product (the database does it; the editor says so). Tests: `vipProducts.test.js` (29, 271 in `npm test`).

## Admin host and support email (2026-12-15)
The panel is served from **`https://admin.bebogolive.com`** (the `host` rules in `vercel.json`; the panel's own routes live under `/admin/`; `lib/panelHost.js` reads the leading label `admin` as the Master panel, so any `admin.<domain>` works). `admin.sabalive.in` is KEPT as a second host with the same three rules (owner, 2026-12-15: "add both admin hosts"), so old bookmarks and staff who still use it keep working; drop its three rules when nobody does. Owner-only steps outside git: attach `admin.bebogolive.com` to the Vercel project with its DNS, and in Supabase (Authentication -> URL Configuration) add `https://admin.bebogolive.com/**` to the Redirect URLs (and make it the Site URL), or the password-reset email link (`resetPasswordForEmail`, redirect = the page's own host) is refused. The public site's support address is `SITE.supportEmail` in `landing/src/lib/site.js` = **`bebogolive@gmail.com`** (every page reads it from there; the panel's Config page shows it too). The mobile app has its own copy in its settings screen: change it in an app release. `landing/src/lib/sudParams.js` still tells SUD the host `sabalive.in` on purpose (the id on record in SUD's console).

## Site and panel theme follows the logo (2026-12-15)
Colours now come from the logo (`landing/public/logo-600.png`: black ground, emerald, metallic gold, hot magenta) instead of the old violet.
- **Landing**: tokens in `landing/tailwind.config.js` (names kept: `brand` = emerald `#06B883` / deep `#047857` / bright `#34E0B0`, `gold`, `magenta`; near-black green-tinted surfaces), base colours in `landing/src/styles/index.css`, `theme-color` in `landing/index.html`. `bg-brand-gradient` is a DARK emerald (white text sits on it in the Final CTA); the headline accent uses `bg-logo-gradient` (mint to gold to magenta).
- **Panel**: `src/styles/theme.css` has `--brand-50..700` (renamed from `--violet-*`) and the default `brandColor` in `src/config/settings.jsx` is `#047857` (white-on-it contrast 5.5:1); `applyBrand()` sets the same variables at runtime, so keep the static values equal to its output for the default. A browser that already saved `sabalive.settings` keeps its old brand colour until someone picks "Logo emerald" in Settings. `.tile-purple` became `.tile-teal`. The dark sidebar and the login backdrops are green-black.
- NOT changed on purpose: `lib/appPalette.js` (mirrors the MOBILE APP's palette, checked against the app), the app brand colour fields in Release / Branding config, profile tag and PK theme colours, and the per-panel identity colours in `config/nav.js` except Master (now emerald).

## Background tone (2026-10-31)
Site / Branding has a **Background tone** select (Deep / Rich / Soft; `lib/appPalette.js` `TONES`, `parseTone`, `TONE_LABELS`) next to the brand and accent colours, and the preview tiles use it (`appPalette(brand, accent, tone)` mirrors the app's `AppPalette.fromBrand`; `appPalette.test.js` checks reference colours printed by the app). The select only appears, and `brand_tone` is only
sent on save, when the loaded `app_config` row has the column (sabalive migration `20261031110000`), so the page works before the database is updated. An app build older than 1.0.0+16 ignores the tone and keeps the old black look.

## Host tag, frame lock, free Store prices, room skins (2026-10-31)
Pure rules in `lib/panelRules.js` (tested in `panelRules.test.js`): `parsePrice` (empty or 0 = free, else a whole number), `priceLabel`, `isMasterRole`, `assignable` (a locked item is left out of pick lists unless Master / Super Admin), `lockedName`, `missesColumn`.
`listStoreItems`, `listFrames` and `listTags` read the new columns (`locked`, `auto_for_hosts`) and retry without them while sabalive migration `20261031100000` is missing, so the pages still load before the database is updated.
- **Tags** (`pages/master/tags.jsx`): row actions "Give to every new host automatically" / "Stop giving to new hosts" (`setHostAutoTag`) and, for the marked tag, "Add to hosts that already exist" (`giveHostTagToCurrentHosts`); the marked tag shows "Auto · new hosts".
- **Lock**: Profile Frame page (`platform.jsx` `ProfileFrame`) and Store -> Frames (`store.jsx`) show a Locked toggle and a Lock / Unlock row action to Master and Super Admin only (`isMasterRole(staffRole.role)`); a lock is shown on the name. Every other panel's Assign frame / Assign item lists leave a locked item out (`users.jsx`). SQL enforces it.
- **Store price**: the price box is optional; empty or 0 = free (shown as "Free" in the gallery and table).
- **Room skin**: user page -> Bag card has **Assign item** and **Assign room skin** (same form, starts on Room skin).

## Levels and bans (2026-10-25)
Levels (`pages/master/levels.jsx`, `lib/levels.js`, pure rules in `lib/levelRules.js`): every level takes exactly the XP typed (0 to 2,147,483,647), whatever the levels around it need; level 1 is 0; `saveTrackLevel` calls
`admin_save_track_level_v3` (sabalive migration `20261025140000`) and falls back to v2, then v1, while it is missing. The drawer only shows a heads-up (never a block) when the number is outside its neighbours. Bans (`components/BanDialog.jsx`, `lib/bans.js`, pure rules in `lib/banRules.js`): 24 hours, 7 days,
30 days, a custom date and time (browser time zone, sent as an ISO instant) or permanent, through `ban_user_v2` (`20261025120000`); the reason box is "Reason (shown to the user)": the user sees it, with the end
time, when they try to sign in. Both fall back to the old functions (`lib/dbErrors.js` `isMissingFunction`) while the migrations are not on the project; 24 hour / custom bans need them. Ban ends
are shown with their time.

## Salary: finding a person (2026-10-26)
Every Salary table has a **User** dropdown (`components/SalaryUserFilter.jsx`: `useSalaryUser`, `SalaryUserPicker`, `SalaryUserNote`, `WithSalaryUser`; pure helpers `userOptions` / `filterByUser` in `lib/salaryColumns.js`, tested):
type a User ID (whole or part), a name or a username, pick the person and the table, its tiles and its export show only their rows ("Showing only ... Show everyone"). Used by the Monthly report (the By-month table,
the month totals and Assign Salary Payment still cover every host in scope), the Master Payslips tab and the Agency Payslips tab. The people are the rows already loaded, so nothing extra is read. The tables' own search
box also matches the User ID. In the Master "New Payslip" form the Payee is a `picker` field (`EntityForm` type `picker`): a live database search by User ID, name or username (`searchProfileOptions`), so nobody is preloaded.

Salary exports (Excel / CSV): every export carries the app User ID (`profiles.display_id`, never the database id) in every host and payslip row, and Sub Admin, Country Admin and Global Admin as NAMES ONLY (`ADMIN_COLUMNS` in `lib/salaryColumns.js`; 2026-10-31 the owner asked to
"get rid of the id of all global, country and sub": the three "... ID" columns, the ID next to the name on screen (`adminCol(nameKey, header)` in `components/cells.jsx`) and the admin IDs in the search keys are gone); an admin the system does not know says
"Not assigned" (`NOT_ASSIGNED`), never an empty cell. The same three columns show on screen. The Global Admin comes from `staff_roles.global_admin_id` (sabalive migration
`20261026100000`), set on the Transfer Global page (`transfer_country_admin`): "Assign a Global Admin" for a Country Admin that has none.

## SUD games (2026-10-26, built, not shipped)
The Games page has a second card, "SUD games" (`pages/master/games.jsx`): add a game from SUD's list (`data/sudGames.js`, 59 presets; or type a SUD game id; ids are TEXT, they exceed JavaScript's safe integers),
edit name / proportions (height / width) / picture / coin-game flag / order, Hide / Show, On / Off, Delete (`lib/games.js` `listSudGames`, `saveSudGame`, `setSudGamesHidden`, `deleteSudGame`; rules in `lib/sudGames.js`,
tested). Two Release controls in Config: `sud_games_enabled` and `sud_coin_games_enabled`, both default off. The card says "needs the database update" until sabalive migration `20261026110000` is applied
(`SUD_NOT_INSTALLED`). The page the app opens to play a SUD game is part of the public landing site: `landing/src/pages/SudPlay.jsx` at `/sud/play` (outside the site layout; the SUD web SDK is pinned in
`landing/package.json`; the hostname `sabalive.in` is what SUD's console must list as the Web bundle_id). Full story: `sabalive/docs/SUD_GAMES.md`.

## Leader games (2026-11-20, built, not shipped)
The third game provider. Release controls (Config) has the switch `leader_games_enabled` ("Leader games", default off, needs Games on too) and the Games page has a "Leader games" card between SUD's and Tulasi's: badges for the two switches and a table of
`leader_games` (Hide / Show in the app per row; no add / edit / delete, the list is filled by a script from the company's list). `lib/games.js` `getLeaderSwitches`, `listLeaderGames`, `setLeaderGamesHidden`; pure rules in `lib/leaderGames.js` (tested).
Hide / Show calls `admin_set_leader_games_hidden` (sabalive migration `20261120100000`): until it is applied the toast says "needs the database update" (`LEADER_NOT_INSTALLED`); the card's list itself needs `20261117110000` (already on production).
A build from the Play store ignores this switch (the app decides by a build define, `LEADER_COMING_SOON`): see `sabalive/docs/LEADER_GAMES.md`.

## Diamond reset (2026-10-26, built, not shipped)
`pages/master/diamondReset.jsx` at `/admin/diamond-reset` (menu: Economy -> Diamond Reset, capability `run_payroll`, but the SQL needs the Master / Super Admin role as well; a lower role cannot open the path). Pick a finished month, see
what each button would take, press **Reset gifting diamonds**, **Reset reward diamonds** or **Reset both**, type the month to confirm; the history table has Undo. Pure rules (months, button states, confirmation) in
`lib/diamondResetRules.js` (tested), database calls in `lib/diamondReset.js`. The first card is the **automatic monthly reset** (a toggle, a Gifting and a Reward checkbox, the day of the month; `AutoResetCard`; pure rules `checkAutoSettings` / `nextAutoRun` in `diamondResetRules.js`, calls `getAutoSettings` / `saveAutoSettings`):
saved with a button, turning it ON asks once more, and it names the next run and what it will reset. The page says so while sabalive migration `20261026120000` (buttons) or `20261026130000` (automatic) is missing. Full story: `sabalive/docs/DIAMOND_RESET.md`.

## SVG uploads, the iOS coin seller switch and the reset permission (2026-10-26)
- Every asset upload accepts **.svg** as well as SVGA / MP4 / GIF / WebP / PNG (`UPLOAD_ACCEPT`, `TAG_IMAGE_ACCEPT`). `lib/mediaTypes.js` holds the pure rules (`mediaKind`, `looksLikeSvg`, `svgProblem`, tested): an SVG is checked
  to be a real drawing and refused if it carries a script, an event handler, embedded HTML or a javascript: link, then sent as `application/octet-stream` (like SVGA: the buckets only accept a fixed list of types, and a generic binary is
  never run by a browser). The panel draws it with `components/SvgPreview.jsx` (reads the file and shows it as an image; used by `MediaPreview`, the upload field, the banners table and the Tags page). The banners bucket was widened
  (migration `20261026140000`) so a banner can be a GIF / SVG / SVGA too.
- Config -> Release controls has **"Coin sellers on iOS"** (`coin_seller_ios`, default OFF since 2026-10-27: Apple requires In-App Purchase for coins): on shows "Buy from Offline Seller" on iPhones too (Android always shows it). Find it as Super Admin: Application Config -> "Release Settings" (left list) -> the switch list -> **Save release controls**.
- Config -> Release controls also has **"Force Google Play updates"** (`play_update_check`, default ON, 2026-11-12): the app asks Google Play at every open / return to the front and covers itself with "Update required" until the phone has the version Play offers it (a build that has the check; Android, installed from Play). It is the emergency OFF button for that: if an update ever traps people, turn it off and Save; phones are let in at their next open. The minimum version fields above are separate and still work. Details: `sabalive/CLAUDE.md` "Google Play's own update check".
- **Diamond reset is its own permission**, `reset_diamonds` (`lib/capabilities.js`: Operations group, on by default for a Master, an explicit false blocks it; a lower role can never use it). The menu item and the route use it instead of `run_payroll`.

## User page levels (2026-10-27)
The user detail page (`pages/master/users.jsx`, `UserProfileBody`) shows **Wealth and Charm separately** (`components/LevelProgress.jsx`): the level, the XP they have, the XP the NEXT level needs, a bar and "N XP to go" (or "Top level"). The users list has a Wealth level and a Charm level
column instead of the old combined one (the old combined `profiles.level` is no longer shown anywhere in the panel). Pure rules in `lib/userLevels.js` (`trackProgress`, `userLevelCards`, `laddersFromRows`; tested in `userLevels.test.js` with the SAME fixture as the app's
`my_level_panel_levels_test.dart`): the next level is level + 1 and a person is at the highest level whose XP they reached, exactly like the app's My Level screen and the database (`recompute_track_levels`). `getUserDetail` also reads `track_levels` (the page still loads without it).
The page flags a stored level that is not the one its XP reaches. Cross-check done 2026-10-27 on staging: 82 cases (real users and synthetic XP at every threshold, both tracks) gave the same level, next-level XP, XP to go and progress in the database, the panel code and the app code.

## Invite page (2026-10-26)
`landing/src/pages/Invite.jsx` at `/invite` and `/invite/:code` (inside the site layout) is where the app's invite link and QR code land (`sabalive/lib/core/utils/share_links.dart` `inviteShareUrl`). Pure rules in `landing/src/lib/invite.js`
(`cleanInviteCode`, `platformFor`, `playStoreUrl`, `inviteTarget`; tested in `landing/src/lib/invite.test.js`, part of `npm test`): Android is sent to `STORE_LINKS.android` with the code as the Play referrer, an iPhone sees "coming soon"
until `STORE_LINKS.ios` (`landing/src/lib/site.js`) is set and is then redirected there, a computer sees both buttons. The code is shown with a Copy button. Vercel's rewrite to `/index.html` already covers the path.

## Leaderboards (2026-11-01, built, not shipped)
`pages/master/leaderboards.jsx` at `/admin/rankings` (menu: Platform -> Leaderboards, next to Leaderboard Frame, which is the picture frames) and `/super/rankings` (Monitoring -> Leaderboards). Master and Super Admin only: the one database call, `admin_leaderboard` (sabalive migration `20261101120000`),
checks the role itself, so a lower role cannot read it even by typing the path; the page rides on the `view_dashboards` switch, no new permission. Three boards (Hosts = diamonds received, Gifters = coins spent, Agencies = diamonds of all their hosts), Daily / Weekly / Monthly, "Now" or the board that just ended
("Yesterday" / "Last week" / "Last month"), search, Excel / CSV export (needs Export data) with the app User ID. They reset at 00:10 India time and the page says so and counts down to it. The numbers are the app's own (same windows, same sums); nothing is computed in the browser.
Pure words and clock reading (always India time, never the computer's) in `lib/leaderboardRules.js` (tested), the call in `lib/leaderboard.js` (says "not on this database yet" while the migration is missing).

## Each admin sees only their own chain (2026-11-02, built, switch off by default)
Release Settings has **Limit each admin to their own chain** (`limit_staff_to_own_chain`, `pages/master/config.jsx` `RELEASE_FLAGS`). On: a Global, Country, Sub Admin or Agency account sees only the people under it (and the staff above it, peers of its rank, and people named on a
coin transfer of its chain) in every list, count and report; Master and Super Admin see everyone; the app is untouched. The limiting is done by the database (sabalive migration `20261102100000`, restrictive row policies; `docs/STAFF_SCOPE.md` there has the table, the
steps to turn it on and the known limits), so the panel needed almost nothing: `lib/staffScope.js` (tested) words the note above the Users list (`UsersList`) and reads digits typed in a coin picker as an exact app User ID, which `searchProfileOptions` (`lib/coins.js`) looks up with
`find_user_for_coins` so a coin sender can still reach an ordinary user. A Country Admin without a Global Admin (`staff_roles.global_admin_id`) is seen by Master / Super Admin only: assign them on Transfer Global before turning the switch on.

## Panel batch (2026-11-24, built, tested on staging, not shipped; needs sabalive migrations `20261124100000`, `20261124110000`, `20261124120000`, in that DB-first order)
- **Agency photo**: Master / Super Admin -> Agencies -> Edit has **Agency profile photo** (`components/EditAgency.jsx`, uploads to `gift-assets/agencies`, JPG / PNG / WebP via `AVATAR_ACCEPT`); stored in `agencies.avatar_url`, shown in the Agency list (`listAgencies` in `lib/admin.js`), the details page and the owned-agency lists (`lib/cascade.js`). Both reads retry without the column while the migration is missing (`missesColumn`), and the form hides the box then.
- **Agency admin names**: the Master / Super Agency list and the Global / Country / Sub Admin Agency lists have **Sub Admin / Country Admin / Global Admin** columns (names only, "Not assigned" when unknown; searchable). `lib/agencyAdmins.js` (pure, tested) + `lib/agencyAdminsApi.js` merge `salary_agency_map()` (the same chain the Salary exports use) into the rows.
- **Store lock on every item**: `pages/master/store.jsx` offers Lock / Unlock and the Locked toggle on every Store page (Frames, Lucky ID tiers, Entry Effects, Garage, Room Skins) to Master / Super Admin; the database already enforced `store_items.locked` for every category (sabalive `20261031100000`).
- **Diamond reset at 05:00 India time**: the automatic monthly reset's cron moved from 00:05 to 05:00 IST (`30 23 * * *` UTC, sabalive `20261124110000`; the function and the chosen day are unchanged, it still resets the month before, once per kind). `nextAutoRun` / the card say "05:00 India time"; tests updated. It does not switch the automatic reset on.
- **Lucky Box rewards by month** (`pages/master/luckyBoxMonth.jsx`, replaces the old "newest 500 wins" card on the Lucky Box page): pick an India month (last 12), tiles (people / wins / diamonds won / pulled back / net kept), **By person** (click a person for their wins) and **Every reward** (date, exact time in IST, diamonds, live, Paid / Pulled back, Pull back action), search, Excel / CSV export. Data: `lucky_box_month_people` / `lucky_box_month_rewards` (sabalive `20261124120000`, gate `staff_can('manage_lucky_box')`, read in pages by `lib/luckyBox.js`); pure rules (month list, IST date / time, totals, export columns) in `lib/luckyBoxMonth.js` (tested). The card says it needs the database update while the functions are missing. A win pulled back in a LATER month still shows as pulled back in its own month.

## Go Live and Featured lives (2026-11-29; needs sabalive migration `20261129100000` and the `staff-live-token` Edge Function)
`pages/master/goLive.jsx` at `/admin/go-live` (Platform -> Go Live) and `/super/go-live` (Monitoring -> Go Live), Master and Super Admin only (no permission key: the database checks `is_admin_or_above()` itself). Two cards:
**Start a live** (pick a host account with the live search, a title, turn on this device's camera + microphone, Go live; the page shows the picture first, asks to confirm, then calls `admin_start_live`, `staff-live-token` and publishes to MS cloud with
`livekit-client` as the Stream Test does; heartbeat every 20 s, viewer count, mic / camera mute, End live; closing the page ends the live) and **Lives right now** (every running live with its host, viewers, server, "Started from" Panel / App,
and a Feature / Move / Remove menu; refreshes every 15 s). Pure rules in `lib/staffLiveRules.js` (tested: form check, the app's list order `featuredFirst`, `reorderFeatured`, labels, error sentences), database and function calls in `lib/staffLive.js`,
camera and LiveKit in `lib/staffLivePublisher.js` (portrait 720 x 1280 asked for; a laptop camera gives landscape and the page says so). It is the HOST's live (followers notified, gifts to the host, live hours count). Featuring: a build with the
featured order lists those lives first; older apps only sort by viewers, so (2026-11-30, sabalive migration `20261130110000`, TEMPORARY) a featured running live is shown with a lifted viewer number (`live_streams.featured_boost`)
that puts it just above the most watched live; the table's **Watching** column is the REAL audience (`viewer_count - featured_boost`) with "apps show N" in brackets (`listRunningLives` reads `featured_boost` and drops a column the project lacks, `columnNamedInError`, `watchingLabel`).
**Live type** (2026-11-30, `20261130100000`): a Video live or an Audio live (microphone only, a level bar, an audio room with 8 seats in the app; `startStaffLive(host, title, kind)` calls `admin_start_live_v2` and falls back to `admin_start_live` for video); the table has a Type column.
Checked with a fake camera and fake network in the browser pane (preview, host search, confirm, the "function not deployed" path, the table, the rank calls); NOT run with a real
camera or against a real MS cloud room. Details and the database side: `sabalive/CLAUDE.md` "Go live from the Master panel".

## Salary page opens on the current month (2026-11-29)
`components/SalaryReport.jsx` starts on the month in progress (a live preview; Assign Salary Payment stays disabled until a month has ended) and has **This month / Last month** buttons next to the month box. The By-month table already listed the current month
("In progress"). The By-month timeout itself was fixed in the database (sabalive `20261128100000`).

## Password reset by email (2026-11-30, built, not shipped; needs Supabase dashboard settings, see below)
Panel accounts can reset their own password on **Supabase's own recovery email** (no email service of our own): a **Forgot password?** link on every sign-in page opens `/forgot-password` (`pages/passwordReset.jsx` `ForgotPassword`: `resetPasswordForEmail`, `redirectTo` = this host + `/reset-password`, always says "if that email belongs to an account...");
the emailed link opens `/reset-password` (`ResetPassword`: reads the link's recovery session from the address once, at load; a good link shows the new-password form, `updateUser({ password })`, then signs out and goes to sign-in with "Password changed"; an expired / used / unusable link says so and offers a new one). Rules in `lib/passwordReset.js` (tested); `vercel.json` serves both paths as the panel on every host.
**Delivery needs the dashboard (owner only, checked 2026-11-30 through the management API, read-only):** the project had NO custom SMTP (Supabase's built-in sender only delivers to Supabase TEAM members, 2 emails per hour) and Site URL `http://localhost:3000`. So (1) Authentication -> Emails -> SMTP Settings: any SMTP server (a Gmail account with an App Password works: smtp.gmail.com, 587), then raise the email rate limit; (2) Authentication -> URL Configuration: Site URL `https://admin.sabalive.in` and the Redirect URLs `https://admin.sabalive.in/**`, `https://sabalive.in/**`, `https://www.sabalive.in/**` (keep the existing two). The staging project has its own copy of both settings.
The APP's own "Forgot Password?" (`AuthController.resetPassword`, no redirect, PKCE links) cannot be finished on a web page: it needs the app to catch the recovery link and show a set-new-password screen (an app release, not done). A Master / Super Admin can still set a staff password in the panel (`admin-update-staff-auth`).

## Environment switch (production <-> staging)
`src/lib/environments.js` picks the Supabase project; `components/EnvironmentSwitch.jsx` is the top-bar pill (Master and
Super Admin only), the orange STAGING strip and the sign-in notice. A normal build is "home = production" and gets the switch
only when `VITE_STAGING_SUPABASE_URL` / `_ANON_KEY` are set (public values; in Vercel too). A `--mode staging` build is staging
only and can never reach production (guard in `supabase.js`). Each project keeps its own session, so switching signs nobody
out; the page reloads and you sign in once with that project's own account. `npm test` runs the pure selection logic.

## Stream Test (2026-11-11, built, tested on staging, not shipped)
`pages/streamTest.jsx` at `/admin/stream-test` (Platform) and `/super/stream-test` (Monitoring), gated by `monitor_lives` like the Live Monitor (SQL: `staff_can_ghost_watch()`: a Super Admin, or a Master / lower role granted it). Runs ONE synthetic test against Agora, then MS cloud (LiveKit),
A B / B A over 1 to 3 rounds, from the browser, and shows the two side by side (Good / OK / Poor chips, a winner per row, a score line), with a Save button and a Saved tests table (Remove).
How it measures (all in `lib/streamTest/`): the tab is BOTH host and viewer. The host paints a canvas with a numbered "frame barcode" (`frameCode.js`: 32 black / white squares, 24-bit number + CRC-8) and a 1 kHz beep every 3 s (WebAudio), no camera or microphone; the viewer joins the same
`probe-<id>` room, reads the barcode off every frame it is shown (`media.js`, `requestVideoFrameCallback`) and listens for the beeps. Same page = same clock, so delay = receive time - send time, exact to one frame. Round trip, jitter, loss, bitrate, freezes come from the browser's WebRTC
stats through one reader for both providers (`statsReport.js`); `stats.js` holds the metric list, the guidance thresholds (OURS, not a standard), `compareMetric`, `mergeRuns`, `groupBatches`; `runner.js` runs one provider (never throws, always closes, takes fakes for tests); `adapters.js` has the two providers
(Agora: `agora-rtc-sdk-ng` live mode vp8; MS cloud: `livekit-client` 2.23.0 pinned, `singlePeerConnection: false` because LiveCore's server only answers the old `/rtc` path; the default `/rtc/v1` 404s and the SDK's fallback is blocked by CORS: "could not establish signal connection: Failed to fetch").
Tokens: `tokens.js` calls the app's own `agora-token` and `livekit-token` with a `probe-` room name. `livekit-token` (sabalive `probe.ts`) lets a probe room be joined only by staff and adds `~tx` / `~rx` to the identity (LiveKit would push a second join with the same identity out); the page refuses a `livekit-token` that does not do this.
Results table: `rtc_test_runs` (sabalive migration `20261111110000`, `save_rtc_test_runs`, `delete_rtc_test_batch`); the page says so while it is missing and still runs and shows a test.
Known limits: a hidden / reduced-rate tab shows the page only a few frames a second (the run says so and leaves "frames delivered" blank); the sound delay needs the browser to let WebAudio read the incoming track (blank otherwise); Agora does not report jitter or freezes to the web page; the Agora side has NOT been run against a server yet (needs a staff login); these are the WEB SDKs on this device's network, not the phone app's SDKs.
Verified 2026-11-11 against MS cloud on staging in a visible browser pane: 225 of 225 frames read, delay about 28 ms, beeps heard, round trip 7 ms. Tests: `npm test` (frameCode, stats, runner: 40 tests).

## Still pictures of gifts and entry effects (2026-12-08, LIVE; sabalive migration `20261208130000` applied)
Uploading an SVGA or MP4 on Gift Settings, or on Store entry effects / vehicles, makes a still picture in the browser and saves it as `picture_url` (`gift-assets/effect-pictures/`); the app shows it while the animation loads or if it can't play. Rules in `lib/effectPicture.js` (tested; same frame choosing as the app's `tool/gift_thumbs`), drawing in `effectPictureMaker.js`, form fields in `effectPictureUpload.js`; an `EntityForm` image field with `fills` does it and keeps Save off until done. Staff can replace or remove the picture (the automatic moment is weak for some animations). "Make pictures" appears when an animation has none (VIP's hidden items too); the 44 files whose picture is inside the app are skipped (`BUILT_INTO_APP`). Pages and saves still work on a database without the column. Not done: a VIP product save does not make a picture itself.

## Official 24/7 audio room (2026-12-08; LIVE since 2026-12-10, sabalive migration `20261208150000` applied)
A card on Go Live (`components/OfficialRoomCard.jsx`): open a room for an app account (title, 4 / 8 / 12 / 16 seats), add or remove up to 5 room admins, close it. Rules in `lib/officialRoomRules.js` (tested), calls in `lib/officialRoom.js`. The card is not drawn while the database lacks `official_rooms`.

## Live Monitor on Insanger lives: SHIPPED 2026-12-14 (owner: "deploy livekit-token and push monitor-parked")
Insanger has no hidden-viewer option, so the panel's Monitor (Master / Super Admin, `ghost_watch_mode = 'staff'`) opens an Insanger live as an ordinary LISTEN-ONLY participant: nothing in the app shows it (viewer list, count, chat and seats come from the database, which the panel never writes) but the media server sees a participant and bills it as one monthly active user per staff account.
The access is the app's `livekit-token` function (production version 8, `listenerIfNoHiding` in `mint.ts` / `index.ts`); this panel change (`lib/livekitServer.js` `hiddenOnServer` / `watchBadge`, `GhostWatchModal.jsx`) only makes the badge honest: "Ghost view - invisible" on LiveCore / Agora, "View only - not shown in the app" on Insanger. A ghost account in the app is still refused on Insanger.
**Drift to know about:** production's `livekit-token` (versions 7 and 8) carries a vendor fix that is in NO git commit (the App Certificate sent to the Insanger gateway since 2026-12-09, `gatewayRefusalNote`); the app repo's copy of the function does not have it and has an unreleased "room is over" check. Version 8 was built from the DOWNLOADED production source plus only the Monitor change; a copy of version 7 is in `~/sabalive-backups/livekit-token-v7-deployed-20261209/`. Do not deploy the repo's folder as it is: it would undo the vendor fix and Insanger joins would be refused.


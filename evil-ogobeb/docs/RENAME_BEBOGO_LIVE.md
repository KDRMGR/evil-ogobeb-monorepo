# Rename: SABALIVE -> BEBOGO LIVE (2026-12-14)

Owner's decision (2026-12-14): the product is now called **BEBOGO LIVE** (written in capitals, two words).
Scope chosen by the owner: **visible text only** (app display name, app content, site content). Every technical
identifier, link and vendor / game setting keeps its old name ON PURPOSE. Do not "fix" the ones listed under
"Left alone" unless the owner says so; several of them are registered with Google, Apple or a game vendor and a
change breaks old apps that stay in pockets for months.

State: edited in the working trees, tests green, NOT committed, NOT pushed, NOT deployed, no new build.

## Changed (visible text)
App (`sabalive/`)
- Display name: Android `android:label`, iOS `CFBundleDisplayName` + `CFBundleName` + the three permission texts, `web/manifest.json`, `web/index.html`, `lib/app.dart` title, home header (`home_screen.dart`).
- App texts: settings (About, `applicationName`), invite text and screen, "is live on ..." share titles (5 screens), permission prompt, update-required message, under-13 message, game bet text, coin-seller message, the two default live warnings (`live_warning_store.dart`).
- Translations: the English sentence is the key, so the 11 sentences were changed in `tool/i18n/keys.json` + the 7 `tr_*.tsv`, then `python3 tool/i18n/gen.py` rewrote the 7 `strings_*.dart`. "Welcome to SABALIVE Live!" became "Welcome to BEBOGO LIVE!" in every language.
- Push titles: `supabase/functions/send-push/index.ts` ("BEBOGO LIVE Wallet", "BEBOGO LIVE"). **Repo file only, NOT deployed.** Before deploying, download the live function and diff it against the repo (the livekit-token repo copy was found to be behind production on 2026-12-14).
- Tests updated to the new text: `live_warning_test`, `profile_completion_test`, `sud_games_test`. `pubspec.yaml` description. Code comments.

Panel (`sabaliveadmin/`)
- Default `appName` (`src/config/settings.jsx`), `index.html` title, maintenance default message, Super / Handover / Staff / Ghosts texts, update-message placeholder (`master/config.jsx`), `lib/liveWarning.js` defaults (must stay equal to the app's `kDefault*Warning`).

Public site (`sabaliveadmin/landing/`)
- `site.js` name + description, `index.html` title / og / twitter, Home, About, Features, FAQ, Contact, Invite, Live, Delete account, **Privacy and Terms** (name only; the owner should still read them), `site.test.js`.

## Left alone on purpose (sensitive; note only)
Identifiers registered with stores / Google / Apple:
- Android application id + namespace `com.sabalive.in`, the 40 Kotlin files under `com/sabalive/in`, ProGuard path, iOS bundle id `com.sabalive.in` (and `.RunnerTests`), Apple Team `TUKQ9KBCN8`.
- Firebase: `google-services.json`, `GoogleService-Info.plist` (project `sabalive-d1d95`), Google OAuth client ids, `google_config.dart`.
- Play listing URL `kPlayListingUrl`, `app_config.android_store_url` (database row), `landing/src/lib/site.js` `STORE_LINKS`.
- Signing: `~/sabalive-secrets/android/key.properties` and the keystore.
Links and schemes (old apps use them):
- `sabalive://live/<id>` scheme, `com.sabalive.in://login-callback/` (Supabase auth redirect), iOS `apple-app-site-association`, the `admin.` / `staging.` URLs, `vercel.json`, password-reset redirect URLs. (**Moved 2026-12-15, see "Links moved to bebogolive.com" below:** the share / invite host `shareHost`, the Android App Links host, the site's canonical / og:url / sitemap / robots. `sabalive.in` is still ACCEPTED for old links.)
- Native channel names `com.sabalive.in/...` (6 channels, Dart + Kotlin must match).
Games and vendors:
- SUD: page `https://www.sabalive.in/sud/play` (`sud` function default + `SUD_GAME_PAGE_URL` secret), bundle id `sabalive.in` registered in SUD's console (`landing/src/lib/sudParams.js`; another host is refused, error 10005), `sud_games` config.
- Leader: its game path `.../sabalive_games/...` on the vendor's server, `leader_games` config, `LEADER_*` secrets.
- Tulasi, Agora, Insanger / LiveKit, `merchant_games`: untouched.
Build / dev:
- Dart package name `name: sabalive` and its 493 `package:sabalive/...` imports in 149 files; class names `SabaLiveApp`, `SabaLogo`.
- `SABALIVE_ENV`, `SABALIVE_API_*`, `SABALIVE_BACKUP_DIR`, `SABALIVE_RELEASES_DIR`; folders `~/sabalive-secrets`, `~/sabalive-backups`, `~/sabalive-releases`, `~/.sabalive-staging-workdir` and every script that reads them; staging test accounts `@staging.sabalive.test`.
- `supabase/config.toml` project id, ghost account emails `@ghost.sabalive.in`, panel localStorage keys `sabalive.settings` / `sabalive.panel.env`.
- Windows / macOS targets (names, `com.example.sabalive`): not shipped.
- Repos and names: GitHub `KDR9MGR/sabalive`, `sabaliveadmin`, `sabalivemonorepo`; Vercel projects `sabaliveadmin`, `sabalive-admin-staging`; Supabase project names; `.gitmodules`.
- The demo list in `src/data/index.js` (`sabalive.app`, `admin@sabalive.app`). (The support email is NOT in this list any more: changed to `bebogolive@gmail.com` on 2026-12-15, see "Links moved to bebogolive.com" below.)
- Old migrations and docs (history; they only mention the name in comments).

## Still to do (owner-side or needs the owner's word)
1. **Art**: DONE 2026-12-14 (see "Brand art" below) for the app icon, in-app logo, native splash, splash video, site and panel icons. Still not changed: any gift / banner / notice picture with the old name drawn into it, the Play listing graphics (feature graphic, screenshots), and the macOS / Windows icons (not shipped).
2. **Domain**: DONE for share and invite links on 2026-12-15 (the site answers on `bebogolive.com`): see "Links moved to bebogolive.com" below. `sabalive.in` must keep working (old apps and old shared links, SUD's registered web bundle id, the games page, the panel at `admin.sabalive.in`, Supabase redirect URLs).
3. **Stored text in the database / panel** (not visible from code): Application Config -> Live welcome (`video_warning_text`, `audio_warning_text`: clear them to get the new built-in text), the update-required message, maintenance message, banners, notices, support-chat greetings, notification texts. Check each in the panel; a data scan on production needs the owner's word.
4. **Consoles**: Google Play listing (name, descriptions, screenshots, feature graphic), App Store Connect name, Firebase display name, Supabase auth email templates + SMTP sender name, Google OAuth consent screen name, vendor console display names (SUD, Leader, Agora, Insanger).
5. **Release**: a new Play bundle (version bump is the owner's call) for the app text; panel deploy `vercel deploy --prod --yes` from `sabaliveadmin/` (Hobby plan builds nothing from a push); `send-push` deploy after the drift check above. Old apps keep showing the old name until updated.
6. **Review**: Privacy / Terms / Delete-account pages (legal text, name only was changed); Play's privacy policy and data-deletion URLs point at them.

## Links moved to bebogolive.com (2026-12-15, owner: "invite and share link still shows sabalive ... we already got new site up and running")
Changed (front-end only, no backend, no game config):
- App: `shareHost` in `lib/core/utils/share_links.dart` is `bebogolive.com`, so the invite link / QR code is `https://bebogolive.com/invite/<CODE>` and a shared live is `https://bebogolive.com/live/<id>`. `legacyShareHost = 'sabalive.in'` is still ACCEPTED by `liveIdFromUri` (links already sent keep opening the live, with or without `www.`).
- Android manifest: a new App Links filter for `bebogolive.com` `/live/` (autoVerify); the old `sabalive.in` filter is kept as it was, in its own filter. `test/share_links_test.dart` fails if the host the app shares is missing from the manifest.
- Site (`sabaliveadmin/landing`): `SITE.domain` / `SITE.url`, `index.html` canonical + og:url + og:image + twitter:image, `public/sitemap.xml`, `public/robots.txt`. `useSeo` builds each page's canonical from `SITE.url`.
- NOT changed on purpose: SUD (`/sud/play` page host, `sudParams.js` bundle id `sabalive.in`, the `sud` function's page URL), `SITE.adminUrl` (`admin.bebogolive.com` does not exist: 404; the panel stays on `admin.sabalive.in`), `vercel.json` host rules, support email, the `sabalive://` scheme.
- `https://bebogolive.com/.well-known/assetlinks.json` already answers 200 with no redirect and the same package + signing fingerprint as before (the landing project serves it on every host). `https://sabalive.in/.well-known/assetlinks.json` answers a 308 to `www.` (Android's verifier does not follow redirects), so direct-open for the OLD host may never have verified; the new host is set up the way verification needs.
- Needs: a NEW app build (the host is compiled in; installed apps keep sharing `sabalive.in` links until updated, and those links keep working because the site still answers there) and a site deploy (so the canonical / sitemap on bebogolive.com say bebogolive.com). Phone check after the build: `adb shell pm get-app-links com.sabalive.in` (Android 12+) should list `bebogolive.com` as verified; tap a `https://bebogolive.com/live/<id>` link in a chat.
- Keep `sabalive.in` attached to the Vercel project: do not redirect it to bebogolive.com while SUD games, old links and the panel depend on it.
- **Support email (2026-12-15, owner): `bebogolive@gmail.com`.** App: the Help & Support dialog in `settings_screen.dart` (English key in `tool/i18n/keys.json`, the 7 `tr_*.tsv` lines, regenerated `strings_*.dart`, `test/ios_review_rules_test.dart`). Site / panel: `SITE.supportEmail` and the panel Config page (done in panel commit `a35b355`). Not changed (owner-side): Play listing contact, Supabase auth email sender / templates, Firebase, vendor consoles, store privacy contact.
- **Admin panel host (2026-12-15):** panel commit `a35b355` moved `vercel.json`'s host rules and `SITE.adminUrl` to `admin.bebogolive.com`. `vercel.json` first REPLACED the old `admin.sabalive.in` rules; the same day (owner: "add both admin hosts") they were added back beside the new ones, so both hosts serve the panel after the next deploy (`lib/panelHost.js` reads the label `admin` on either). Supabase Auth -> URL Configuration must list `https://admin.bebogolive.com/**` (password-reset links use the host the page runs on). The app and Edge Functions do not use the admin host.

## Brand art (2026-12-14, owner supplied a logo image and an intro video)
Sources kept in `docs/brand/`: `bebogo_live_logo_master.webp` (the owner's 1254x1254 logo, black square background) and `play_store_icon_512.png` (512x512, no alpha: upload it as the Play Console app icon).
Installed from them (all derived with ffmpeg, no AI redraw):
- `assets/video/splash.mp4` = the owner's video (576x1024, 10 s, with sound). `splash_screen.dart` now plays it at NORMAL speed (the old clip was sped up 1.5x) and keeps its proportions (`BoxFit.contain`; the old code stretched it to the screen, which would squash a logo). A tap still skips it; the 16 s failsafe is unchanged.
- `assets/images/app_icon.png` = the full square logo (iOS 1024, legacy Android). `app_icon_foreground.png` = the logo at 94% of a transparent canvas (flutter_launcher_icons adds its own 16% inset, so the emblem ends inside Android's 66dp safe circle); adaptive background colour is now BLACK.
- `assets/images/sabalive_logo.png` (file name kept on purpose) = the in-app / native-splash / site logo: the emblem cut to a circle with a soft edge (768x768, RGBA). `SabaLogo` (home header, sign-in screens) now draws its glow as a circle.
- `assets/images/splash_android12.png`: the Android 12 splash icon (the system masks it to a circle 2/3 of the canvas wide, so the logo is at 69%). Native splash colour is black (`#000000`) so the logo's black background is seamless.
- Regenerate with: `dart run flutter_launcher_icons` then `dart run flutter_native_splash:create`. **The splash tool re-indents the whole `ios/Runner/Info.plist`**: restore it with `git checkout ios/Runner/Info.plist` and re-apply the five brand-text edits (or copy your own version back).
- Site and panel: `landing/public/{icon-32,icon-192,icon-512,logo-600}.png` and `public/icon-*.png` (the site header / footer logo is round now: `h-14` / `h-12`).
**Not looked at on a phone.** Checked: generated images viewed, Flutter tests, analyze, site build.
**Things the owner should know:** the logo image reads "Bebo / Go Live" but the VIDEO ends on "Bebo / Live Pro" (a different plate), and the product name is BEBOGO LIVE. The video also carries a small grey sparkle mark of the video generator at the bottom right. Neither was changed.


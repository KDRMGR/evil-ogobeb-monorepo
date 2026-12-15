# SABALIVE 1.0.0 (27), release notes

Built 2026-12-09 from commit `a335b5f` (local, not pushed, not tagged yet). Version code **27**: the owner says Play Console's highest is 26, so this is the next free code. If Play ever refuses 27, the next is 28.
File: `~/sabalive-releases/sabalive-1.0.0+27-release.aab` (250 MB, sha256 starts `103f421d`), signed with the release key, talks only to production, VIP "coming soon", Leader games open.
Not uploaded, not installed on any phone. (The first +27 bundle, with the face filters visible, is in `superseded/` and must not be uploaded.)

**Baseline of these notes:** Play's +26. The "+26" APKs built on 8 and 9 December were test builds of the working tree, not what Play has; what Play has is the +26 bundle of 2026-11-20 (see `RELEASE_NOTES_1.0.0+26.md`). If Play's +26 turns out to be something else, compare against that instead.

## Play Store "What's new" (English, under 500 characters)

> Live lists now show pinned lives first, then the hosts who received the most gifts today.
> Gift and entry effects show a picture straight away and start sooner.
> A cleaner, one-colour entry banner in rooms.
> Wallet history has a Games tab and shows your local time.
> Fixes: your voice no longer cuts when you change seat, fewer false weak-internet warnings, clearer music controls, agency pictures on the rankings.

(7 other languages: the text inside the app is translated; the store text needs translating by whoever owns the listing.)

## What changed since Play's +26, for players

**Live lists**
- Order is now: pinned lives (set in the panel's Go Live page), then the hosts who received the most gifts today (it resets at 00:10 India time), then viewers, then newest. Before it was by viewers.
- The number of viewers shown is the real one everywhere. The temporary "lift" the panel puts on pinned lives for old apps is never shown by this build.

**Gifts and entry effects**
- Every gift and entry effect can have a still picture. 44 of today's effects carry one inside the app, and a picture added in the panel wins. It shows in the gift list, in the big-gift strip, and in a room only when the phone cannot play the animation (never as a flash while it loads).
- Choosing a gift in the sheet starts fetching its file at once, and a file already downloading is not downloaded twice, so the effect starts sooner.
- A gift or entry effect that cannot play now shows a small sparkle instead of the gift-box emoji.
- The entry banner in a room is one solid blue with a gold edge and the person's photo in a gold ring (the level picture is no longer drawn inside it; a level still needs its picture so its people are announced).

**Audio and video rooms**
- Changing seat no longer cuts your voice: seat and role changes run one at a time and a failed rejoin is retried once. In a video live on MS cloud, losing your seat now also closes your microphone.
- Weak-internet notice is calmer: "weak" must last 12 seconds before it shows, "lost" 5 seconds, and it clears after 3 seconds of good internet.
- Music: the sheet says when your microphone is off (nobody can hear the song) and has a button to turn it on. A new "Hear it on this phone too" switch plays the song on your own phone (on by default only with headphones).
- Audio room only: in the official 24/7 room, "Still nothing from the host" is not shown (it only matters once the panel's official room is switched on).

**Wallet and rankings**
- Transaction History has two tabs: "Gifts & more" (as before) and "Games". Times now show in the phone's own time (they showed UTC).
- The Agencies ranking shows the picture the panel set for each agency (initials if none).

**Beauty filter**
- This build keeps the **old beauty filter**: the four sliders, exactly like Play's version. The new Looks row and the AR face filters are built but switched off (build setting `ADVANCED_BEAUTY`), and the face finder never starts.
- New in the filter: if it cannot start on a phone, the screen says so once ("The beauty filter could not start on this phone (reason)") and the reason goes to Crashlytics. The skin finder is also stricter, so white clothes and walls are not treated as skin.

## Backend and panel (nothing here needs this build, nothing is applied for it)
Held until Google has reviewed the build (the owner's order: app, then build, then review, then backend). The step-by-step plan is `docs/PROMOTION_2026-12.md`. Eight migrations are waiting on production:
`20261111110000` (Stream Test table), `20261124110000` (diamond reset at 05:00 India time: apply or record only, ask first), `20261124120000` (Lucky Box month pick), `20261206120000` (new MS cloud lives always on Insanger), `20261208100000` (Leader bonus rewards paid), `20261208110000` (repays refused bonus claims: moves real coins, the figure must be confirmed again that day), `20261208120000` (game payout limit 100), `20261208150000` (official 24/7 audio room). Then the panel from a branch off `origin/main`, never a plain push.
The app was written to fail open on a database without these, so it works before they are applied.

## Things to know before this goes to Play
1. **Not seen on a real phone yet:** the gift pictures, the new live order, the entry banner, the seat-change fix, the music monitor, the weak-internet timing, the beauty change. Install the matching test APK (not built yet; ask) or use the internal test track first.
2. **The "filter not working" cause is still unproven.** This build only reports the reason. With the sliders-only setting the face finder never runs, which removes the heaviest part, but it is not a proven fix.
3. **Gift sound is unchanged** (17 of 29 gifts carry sound; only the receivers and a sender who is not on the microphone hear it; Room Effect mutes it per phone). The corrected gift files in `~/sabalive-releases/gift-audio-fix/` were never uploaded.
4. **Brand risk for Play review:** a few gift pictures or names may look like third-party brands. Check them in the panel (details are in HANDOFF.md, which is not in git) and change any that could be a trademark problem.
5. **Not done, by the owner's order:** the 4G/5G label and the UK-country sound (owner does these last). The panel's Live Monitor is parked and is not in this build.
6. **Sideloaded APKs:** a phone with an APK installed (any version) must uninstall it before it can take the Play version.
7. **Google's update check** (`in_app_update`) answers only for a copy installed from Play, so its first real proof is the internal test track.
8. **After upload:** turn Managed publishing ON, roll out in steps (10 / 25 / 50 / 100 %), tag the commit `play-27` (on the owner's word), and only after 100 % set the minimum Android version code and turn the featured "lift" Off.

## Phone test list (about 20 minutes)
Filter sliders on a video live (and see the on-screen reason if it fails), gift sound with Popcorn then Cola, entry banner, a gift with no flash of a picture while loading, music with headphones and the "Hear it on this phone too" switch, agency ranking picture, live list order (pinned, then most gifts today), a seat change keeps the voice, Wallet history Games tab.

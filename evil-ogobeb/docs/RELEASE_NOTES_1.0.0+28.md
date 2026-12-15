# SABALIVE 1.0.0 (28), release notes

Built 2026-12-15 (local, not pushed, not tagged). Version code **28**: Google Play has +27 (`~/sabalive-releases/sabalive-1.0.0+27-release.aab`), so this is the next upload. Two test APKs made on the way (a first +28 with diamonds for ONE live, and a +29 with Daily / Weekly / Monthly tabs) are in `~/sabalive-releases/superseded/` and are NOT this build; the +29 APK is also what is installed on the owner's test phone RMX1992 (versionCode 29), so that phone needs the app removed before this bundle's build (or Play's copy) can replace it.
File: `~/sabalive-releases/sabalive-1.0.0+28-release.aab` (the bundle to upload to Play).
Needs sabalive migrations `20261214130000` (profile status) and `20261215100000` (host diamonds and who sent them) on the database: **both are on production since 2026-12-15**.

## What changed since +27, for players
- **Host diamonds for the month:** everybody in a live sees the host's diamonds for the whole month (it used to be a pill only the host saw, showing their wallet). Tap it for **Diamonds received**: who sent the diamonds, biggest first, with how many gifts and when the last one came. The month starts where the Rankings boards start (India time).
- **Profile status:** another person's profile says if they are **in a live** (the live's title and host, and a **Join** button that opens it) or **playing a game**.
- **New name:** the visible brand is BEBOGO LIVE, with the new icon, logo, splash and intro video.

## Play Store "What's new" (English)
> See the host's diamonds for the month in every live; tap to see who sent them.
> Open someone's profile to see if they are in a live or playing a game, and join their live in one tap.
> New BEBOGO LIVE look.

## Checks made
Full app test suite passes. Both new database functions were tested on a scratch database and on staging with real roles before production; the diamonds pill and the sheet were opened on a real phone with this code.

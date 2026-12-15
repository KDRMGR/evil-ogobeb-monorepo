# Still pictures for gifts and entry effects

`render_test.dart` draws one still picture from each gift / entry effect file (SVGA with the app's own animation library; MP4 frames
taken with ffmpeg first) and two numbered overview pages, so a person can approve them. It is a hand-run tool, not part of `flutter test`.

1. Make `list.json`: `[{"n": 1, "kind": "gift" | "entry", "name": "...", "ext": "svga" | "mp4", "url": "..."}]` from `gifts.icon_url`
   and the entry effects' `store_items.asset_url`. Put each file at `<downloads>/<nn>/effect.<ext>` (nn = two digits).
2. For each MP4, write 16 evenly spaced frames to `<out>/mp4/<nn>/00.png` ... `15.png`.
3. `flutter test tool/gift_thumbs/render_test.dart --dart-define=LIST=... --dart-define=FILES=<downloads> --dart-define=OUT=<out>`
4. Look at `<out>/review/page*.png` (16 numbered frames per file). Where the automatic choice is weak, run again with
   `--dart-define=PICKS=<item>:<frame>,...`.

Output: `<out>/thumbs/<nn>.png` (longest side 400 px). `cwebp -q 80` makes the 44 of 2026-12-08 about 1.4 MB in all.

Frames chosen by hand on 2026-12-08 (item numbers of that day's list, gifts by sort order then entry effects):
`1:13,2:11,4:0,5:3,8:15,11:10,12:8,13:12,17:8,20:4,26:13,27:13,28:10,32:11,36:10,40:12,43:1,44:14`

import 'dart:async';

import '../../data/models.dart';
import '../widgets/remote_media.dart' show MediaKind, mediaKindFor;
import 'disk_cached_image.dart';
import 'effect_file_cache.dart';
import 'gift_movie_cache.dart';

/// Puts the gifts' artwork on the phone BEFORE anyone opens the gift sheet, so its tiles draw at once instead of showing a stand-in while each file downloads.
///
/// Every gift is one file the panel uploaded (an SVGA, MP4, GIF / WebP, SVG or picture) and the sheet draws its first frame, so the first time a phone shows the grid it
/// used to fetch dozens of files together. This reads them quietly in the background, four at a time, once the gift list has loaded (and again when the list changes):
///  - pictures, SVG and GIF / WebP go into the picture cache, MP4 into the effect cache, SVGA into the SVGA cache (raw file only: nothing is decoded here, so it costs no
///    CPU worth the name and cannot make a live room stutter);
///  - a file already on the phone is skipped, so a later start downloads nothing;
///  - at most [limit] gifts, the first ones in the panel's order (the Popular tab), and one pass at a time.
/// Nothing here can fail loudly: a file that cannot be fetched is simply fetched when it is needed, as before.
class GiftArtworkWarmer {
  GiftArtworkWarmer({
    this.limit = 100,
    this.parallel = 4,
    Future<bool> Function(String url, MediaKind kind)? warmOne,
  }) : _warmOne = warmOne ?? _defaultWarmOne;

  static final GiftArtworkWarmer instance = GiftArtworkWarmer();

  final int limit;
  final int parallel;
  final Future<bool> Function(String url, MediaKind kind) _warmOne;

  final Set<String> _done = {};
  bool _running = false;
  List<Gift>? _pending;

  /// How many files this has fetched (or found on the phone) so far: for tests and diagnostics.
  int get warmed => _done.length;

  /// Warms [gifts]' artwork. A call while a pass is running replaces what is still waiting (the newest list wins). Returns when the pass ends.
  Future<void> warm(List<Gift> gifts) async {
    _pending = gifts;
    if (_running) return;
    _running = true;
    try {
      while (_pending != null) {
        final batch = _pending!;
        _pending = null;
        final urls = <(String, MediaKind)>[];
        // the panel's still pictures first: a few kilobytes each, and what is on screen while the big files arrive
        for (final g in batch.take(limit)) {
          final picture = g.pictureUrl;
          if (picture != null && !_done.contains(picture)) urls.add((picture, MediaKind.image));
        }
        for (final g in batch.take(limit)) {
          final url = g.iconUrl;
          if (url == null || _done.contains(url)) continue;
          urls.add((url, mediaKindFor(url)));
        }
        var next = 0;
        Future<void> worker() async {
          while (next < urls.length) {
            // a newer list arrived: stop this pass and start from that one
            if (_pending != null) return;
            final (url, kind) = urls[next++];
            try {
              if (await _warmOne(url, kind)) _done.add(url);
            } catch (_) {
              // fetched later, when it is needed
            }
          }
        }

        await Future.wait([for (var i = 0; i < parallel; i++) worker()]);
      }
    } finally {
      _running = false;
    }
  }

  /// The gift somebody has just picked in the gift sheet: its animation is fetched now, ahead of the queue, so that it plays as soon as they press Send.
  /// A file that is already on the phone costs nothing.
  Future<void> warmNow(Gift gift) async {
    final url = gift.iconUrl;
    if (url == null) return;
    try {
      if (await _warmOne(url, mediaKindFor(url))) _done.add(url);
    } catch (_) {
      // fetched when it plays, as before
    }
  }

  static Future<bool> _defaultWarmOne(String url, MediaKind kind) async {
    switch (kind) {
      case MediaKind.video:
        return (await EffectFileCache.instance.cached(url) ?? await EffectFileCache.instance.fetch(url)) != null;
      case MediaKind.svga:
        return GiftMovieCache.instance.fetchFile(url);
      case MediaKind.svg:
      case MediaKind.animatedImage:
      case MediaKind.image:
        return (await imageFileCache.cached(url) ?? await imageFileCache.fetch(url)) != null;
    }
  }
}

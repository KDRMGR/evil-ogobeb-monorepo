import 'dart:ui' as ui;

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/widgets.dart';

import 'bundled_effect_pictures.dart';
import 'disk_cached_image.dart';

/// The still picture of a gift or entry effect (owner, 2026-12-08: a picture of the gift kept on the phone, so loading is not an issue).
///
/// It comes from one of two places:
///  - the panel made it when the animation was uploaded (`picture_url`; kept on the phone after the first download), or
///  - it came inside the app ([kBundledEffectPictures]: what existed on 2026-12-08), found by the name of the animation file.
/// The panel's picture wins; the one inside the app stands in while that loads or if it cannot be fetched.

/// `…/gift-assets/gifts/5959.svga?x=1` is the file `5959`.
String? effectFileName(String? mediaUrl) {
  if (mediaUrl == null) return null;
  final path = mediaUrl.split('?').first.split('#').first;
  final file = path.substring(path.lastIndexOf('/') + 1);
  final dot = file.lastIndexOf('.');
  final name = dot < 0 ? file : file.substring(0, dot);
  return name.isEmpty ? null : name;
}

/// The picture that came with the app for [mediaUrl], or null.
String? bundledEffectPicture(String? mediaUrl) {
  final name = effectFileName(mediaUrl);
  return name != null && kBundledEffectPictures.contains(name) ? 'assets/effect_pictures/$name.webp' : null;
}

bool hasEffectPicture(String? mediaUrl, String? pictureUrl) => pictureUrl != null || bundledEffectPicture(mediaUrl) != null;

/// The panel's pictures by animation file, for the places that only know the animation (the big-gift strip). Filled from the gift list.
final Map<String, String> _panelPictures = {};

void rememberEffectPicture(String? mediaUrl, String? pictureUrl) {
  if (mediaUrl == null) return;
  if (pictureUrl == null) {
    _panelPictures.remove(mediaUrl);
  } else {
    _panelPictures[mediaUrl] = pictureUrl;
  }
}

String? knownEffectPicture(String? mediaUrl) => mediaUrl == null ? null : _panelPictures[mediaUrl];

/// The picture as an image for drawing on a canvas: the panel's through [load], else the one inside the app. Null when there is none.
Future<ui.Image?> effectPictureImage(String? mediaUrl, {required Future<ui.Image?> Function(String url) load}) async {
  final panel = knownEffectPicture(mediaUrl);
  if (panel != null) {
    try {
      final image = await load(panel);
      if (image != null) return image;
    } catch (_) {
      // the one inside the app, below
    }
  }
  final asset = bundledEffectPicture(mediaUrl);
  if (asset == null) return null;
  try {
    final bytes = await rootBundle.load(asset);
    final codec = await ui.instantiateImageCodec(bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes));
    return (await codec.getNextFrame()).image;
  } catch (_) {
    return null;
  }
}

class EffectPicture extends StatelessWidget {
  const EffectPicture({
    super.key,
    required this.mediaUrl,
    this.pictureUrl,
    this.loading = const SizedBox.shrink(),
    this.failed = const SizedBox.shrink(),
    this.fit = BoxFit.contain,
  });

  final String? mediaUrl;
  final String? pictureUrl;

  /// Drawn while the panel's picture is on its way and there is none inside the app.
  final Widget loading;

  /// Drawn when there is no picture at all.
  final Widget failed;

  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    final asset = bundledEffectPicture(mediaUrl);
    Widget inApp(Widget otherwise) => asset == null ? otherwise : Image.asset(asset, fit: fit, gaplessPlayback: true, errorBuilder: (_, _, _) => otherwise);
    final url = pictureUrl;
    if (url == null) return inApp(failed);
    return Image(
      image: DiskCachedNetworkImage(url),
      fit: fit,
      gaplessPlayback: true,
      frameBuilder: (_, child, frame, syncLoaded) => frame == null && !syncLoaded ? inApp(loading) : child,
      errorBuilder: (_, _, _) => inApp(failed),
    );
  }
}

import 'ids.dart';

/// The website that share links point at. A plain `https://` link is what
/// WhatsApp, SMS and the rest recognise as a link and make tappable; the
/// app's own `sabalive://` scheme is shown as plain text there.
const shareHost = 'bebogolive.com';

/// The site the share links pointed at until the BEBOGO LIVE rename (2026-12-15). Links already sent
/// with it are still sitting in chats, so a tap on one still opens the live ([liveIdFromUri] accepts it,
/// and so does the Android manifest). The site keeps answering on it: do NOT take the domain off Vercel.
const legacyShareHost = 'sabalive.in';

/// The hosts whose `/live/<id>` links this app opens: the current one and the old one, each with its `www.` twin.
const _liveLinkHosts = <String>{shareHost, legacyShareHost};

/// The link shared for a live stream: `https://bebogolive.com/live/<streamId>`.
///
/// On a phone with the app, Android opens it straight in the app (App Links,
/// see AndroidManifest.xml and the site's assetlinks.json); anywhere else the
/// page it lands on offers "Open in BEBOGO LIVE" and tries to open the app itself.
String liveShareUrl(String streamId) => 'https://$shareHost/live/$streamId';

/// The link a person shares to invite a friend (and the QR code on the invite screen): `https://bebogolive.com/invite/<code>`. It is a page of our site
/// (`sabaliveadmin/landing/src/pages/Invite.jsx`) that looks at the phone it is opened on: Android goes straight to the app's Google Play page (with the invite code as the
/// Play "referrer", which Play keeps with the install), an iPhone is told the iPhone app is coming soon (and goes to the App Store once the site has that link), and a
/// computer is offered both. One link works for everybody the person sends it to, which a Play link could not (it was no use on an iPhone). The page does not exist for old
/// app versions' links: they keep pointing where they pointed. The friend still types the code until the app reads the Play referrer on first launch.
String inviteShareUrl(String code) {
  final clean = code.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '');
  return clean.isEmpty ? 'https://$shareHost/invite' : 'https://$shareHost/invite/$clean';
}

/// The message that goes out with the invite link.
String inviteShareText(String code) => 'Join me on BEBOGO LIVE! Use my invite code $code. ${inviteShareUrl(code)}';

/// The stream id inside a live link, or null if [uri] isn't one. Understands
/// the shared https link (on the current site or on the old one it replaced) and the
/// older `sabalive://live/<id>` form.
String? liveIdFromUri(Uri uri) {
  final List<String> segments;
  if (uri.scheme == 'sabalive' && uri.host == 'live') {
    segments = uri.pathSegments;
  } else if ((uri.scheme == 'https' || uri.scheme == 'http') &&
      _liveLinkHosts.any((h) => uri.host == h || uri.host == 'www.$h') &&
      uri.pathSegments.isNotEmpty &&
      uri.pathSegments.first == 'live') {
    segments = uri.pathSegments.skip(1).toList();
  } else {
    return null;
  }
  if (segments.isEmpty) return null;
  final id = segments.first;
  return isRealId(id) ? id : null;
}

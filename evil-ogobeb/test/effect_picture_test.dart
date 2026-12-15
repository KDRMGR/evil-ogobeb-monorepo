import 'dart:io';

import 'package:flutter/material.dart' hide Text;
import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/core/media/bundled_effect_pictures.dart';
import 'package:sabalive/core/media/effect_picture.dart';
import 'package:sabalive/core/media/gift_artwork_warmer.dart';
import 'package:sabalive/core/widgets/remote_media.dart';
import 'package:sabalive/data/models.dart';
import 'package:sabalive/data/store_repository.dart';
import 'package:sabalive/features/live/widgets/gift_icon.dart';
import 'package:sabalive/features/live/widgets/room_effect.dart';

/// The still pictures of gifts and entry effects: where they come from, and that they stand in while an animation loads or when it cannot play.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const base = 'https://x.supabase.co/storage/v1/object/public/gift-assets/gifts';
  final bundled = kBundledEffectPictures.first;

  test('the file name is what identifies an animation', () {
    expect(effectFileName('$base/abc-123.svga'), 'abc-123');
    expect(effectFileName('$base/abc-123.mp4?width=2#x'), 'abc-123');
    expect(effectFileName('$base/'), isNull);
    expect(effectFileName(null), isNull);
  });

  test('every name in the list has its picture in the app, and no picture is left over', () {
    final files = Directory('assets/effect_pictures').listSync().whereType<File>().map((f) => f.uri.pathSegments.last).toSet();
    expect(files, {for (final n in kBundledEffectPictures) '$n.webp'});
    expect(kBundledEffectPictures, isNotEmpty);
    expect(File('pubspec.yaml').readAsStringSync(), contains('- assets/effect_pictures/'));
  });

  test('a known animation has the picture that came with the app, an unknown one has none', () {
    expect(bundledEffectPicture('$base/$bundled.svga'), 'assets/effect_pictures/$bundled.webp');
    expect(bundledEffectPicture('$base/something-new.svga'), isNull);
    expect(hasEffectPicture('$base/something-new.svga', null), isFalse);
    expect(hasEffectPicture('$base/something-new.svga', '$base/p.webp'), isTrue);
  });

  test('the panel picture is read from the rows, and a database without the column changes nothing', () {
    final row = {'id': 'g', 'name': 'Rose', 'emoji': '🎁', 'price_coins': 1, 'icon_url': '$base/r.svga'};
    expect(Gift.fromRow(row).pictureUrl, isNull);
    expect(Gift.fromRow({...row, 'picture_url': '  '}).pictureUrl, isNull);
    expect(Gift.fromRow({...row, 'picture_url': '$base/r.webp'}).pictureUrl, '$base/r.webp');
    final item = {'id': 'i', 'category': 'entry_effect', 'name': 'Car', 'emoji': '🎁', 'price_coins': 1, 'duration_days': 7};
    expect(StoreItem.fromRow(item).pictureUrl, isNull);
    expect(StoreItem.fromRow({...item, 'picture_url': '$base/c.webp'}).pictureUrl, '$base/c.webp');
  });

  testWidgets('a picture inside the app can be drawn, and the panel one is preferred when it loads', (t) async {
    await t.runAsync(() async {
      final fromApp = await effectPictureImage('$base/$bundled.svga', load: (_) async => null);
      expect(fromApp, isNotNull);
      expect(fromApp!.width, greaterThan(10));
      expect(await effectPictureImage('$base/unknown.svga', load: (_) async => null), isNull);
      rememberEffectPicture('$base/$bundled.svga', '$base/panel.webp');
      addTearDown(() => rememberEffectPicture('$base/$bundled.svga', null));
      final asked = <String>[];
      expect(await effectPictureImage('$base/$bundled.svga', load: (u) async {
        asked.add(u);
        return null; // cannot be fetched: the one inside the app stands in
      }), isNotNull);
      expect(asked, ['$base/panel.webp']);
    });
  });

  testWidgets('a gift tile shows the still picture and does not open the animation', (t) async {
    await t.pumpWidget(MaterialApp(home: Scaffold(body: GiftIcon(Gift('g', 'Rose', '🎁', 1, iconUrl: '$base/$bundled.svga'), size: 28))));
    expect(find.byType(RemoteMedia), findsNothing);
    expect(
      find.byWidgetPredicate((w) => w is Image && w.image is AssetImage && (w.image as AssetImage).assetName == 'assets/effect_pictures/$bundled.webp'),
      findsOneWidget,
    );
    expect(find.text('🎁'), findsNothing);
  });

  Widget room(RoomEffectController c) => MaterialApp(home: Scaffold(body: Stack(children: [RoomEffectLayer(controller: c)])));
  const still = ValueKey('effect-still');

  testWidgets('while an animation is still loading, no still picture stands in for it (owner, 2026-12-09)', (t) async {
    final c = RoomEffectController(prefetch: (_) {});
    await t.pumpWidget(room(c));
    c.enqueue(RoomEffect.gift(gift: const Gift('g', 'Rose', '🎁', 1, iconUrl: '$base/slow-one.png', pictureUrl: '$base/slow-one.webp'), senderName: 'Sam'));
    await t.pump();
    for (final wait in const [300, 300, 2000, 3000]) {
      await t.pump(Duration(milliseconds: wait));
      expect(find.byType(RemoteMedia), findsOneWidget, reason: 'still loading');
      expect(find.byKey(still), findsNothing);
    }
    c.dispose();
    await t.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('when the animation cannot be played the picture is the effect, not a box', (t) async {
    final c = RoomEffectController(prefetch: (_) {});
    await t.pumpWidget(room(c));
    c.enqueue(RoomEffect.gift(gift: Gift('g', 'Rose', '🎁', 1, iconUrl: '$base/$bundled.png'), senderName: 'Sam'));
    await t.pump();
    final failed = find.byWidgetPredicate((w) => w.key == still);
    for (var i = 0; i < 30; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50))); // the test network refuses the file
      await t.pump();
      if (find.byType(RemoteMedia).evaluate().isEmpty) break;
    }
    expect(find.byType(RemoteMedia), findsNothing);
    expect(failed, findsOneWidget);
    expect(find.text('🎁'), findsNothing);
    expect(find.text('✨'), findsNothing);
    c.dispose();
    await t.pumpWidget(const SizedBox.shrink());
  });

  test('the panel pictures are put on the phone before the big animation files', () async {
    final asked = <String>[];
    final warmer = GiftArtworkWarmer(parallel: 1, warmOne: (url, kind) async {
      asked.add(url);
      return true;
    });
    await warmer.warm([
      const Gift('1', 'A', '🎁', 1, iconUrl: '$base/a.svga'),
      const Gift('2', 'B', '🎁', 1, iconUrl: '$base/b.svga', pictureUrl: '$base/b.webp'),
    ]);
    expect(asked, ['$base/b.webp', '$base/a.svga', '$base/b.svga']);
  });
}

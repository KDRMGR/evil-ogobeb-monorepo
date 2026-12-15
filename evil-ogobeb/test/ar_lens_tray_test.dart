import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:sabalive/features/live/widgets/ar_lens_tray.dart';
import 'package:sabalive/services/ar_filters.dart';

/// The host's filter tray (owner, 2026-11-29, "consider Snapchat way"): a row of round lenses with None first, the one in the middle is on the face, labels for Beauty and the
/// four categories under it, a status pill above it, and an arrow that closes it.
void main() {
  /// Stands in for the live screen: it keeps the chosen filter and hands it back to the tray, as the real screen does.
  final external = ValueNotifier<String?>(null);

  Future<List<String?>> show(
    WidgetTester tester, {
    String? selected,
    Future<ArStatus> Function()? status,
    VoidCallback? onClose,
    Size? size,
  }) async {
    if (size != null) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
    }
    final picked = <String?>[];
    external.value = selected;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          backgroundColor: Colors.grey,
          body: Align(
            alignment: Alignment.bottomCenter,
            child: ValueListenableBuilder<String?>(
              valueListenable: external,
              builder: (context, sel, _) => ArLensTray(
                selected: sel,
                onPick: (id) {
                  picked.add(id);
                  external.value = id;
                },
                statusLoader: status ?? () async => const ArStatus(ArState.off),
                onClose: onClose ?? () {},
                beautyBuilder: (_) => const Text('BEAUTY-CONTENT'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    return picked;
  }

  final row = find.byKey(const ValueKey('lens-row'));

  testWidgets('starts on None with the first lenses beside it, the four categories and Beauty under the row', (tester) async {
    await show(tester);
    expect(find.byKey(const ValueKey('lens-none')), findsOneWidget);
    expect(find.byKey(const ValueKey('lens-heart_eyes')), findsOneWidget);
    expect(find.byKey(const ValueKey('lens-kiss_hearts')), findsOneWidget);
    expect(find.text('Beauty'), findsOneWidget);
    for (final c in ArCategory.values) {
      expect(find.text(c.label), findsOneWidget, reason: c.name);
    }
    expect(find.byKey(const ValueKey('lens-name')), findsNothing, reason: 'None has no name under the row');
  });

  testWidgets('the row holds None and the twelve filters, in the picker order, one swipe at a time', (tester) async {
    await show(tester);
    final seen = <String>[];
    for (var i = 0; i < 13; i++) {
      for (final f in kArFilters) {
        if (find.byKey(ValueKey('lens-${f.id}')).evaluate().isNotEmpty && !seen.contains(f.id)) seen.add(f.id);
      }
      await tester.drag(row, const Offset(-160, 0));
      await tester.pumpAndSettle();
    }
    expect(seen, [for (final f in kArFilters) f.id], reason: 'every filter shows up, in order');
  });

  testWidgets('tapping a lens puts it on at once, without waiting for the row to settle', (tester) async {
    final picked = await show(tester);
    await tester.tap(find.byKey(const ValueKey('lens-kiss_hearts')));
    expect(picked, ['kiss_hearts']);
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle * 2);
    expect(picked, ['kiss_hearts'], reason: 'the row arriving there does not put it on a second time');
    expect(find.byKey(const ValueKey('lens-name')), findsOneWidget);
    expect(find.text('Kiss hearts'), findsOneWidget, reason: 'the lens in the middle is named under the row');
  });

  testWidgets('tapping the lens that is on takes it off and the row goes back to None', (tester) async {
    final picked = await show(tester, selected: 'halo');
    expect(find.byKey(const ValueKey('lens-halo')), findsOneWidget, reason: 'the row opens on the lens that is on');
    await tester.tap(find.byKey(const ValueKey('lens-halo')));
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle * 2);
    expect(picked, [null]);
    expect(find.byKey(const ValueKey('lens-none')), findsOneWidget);
  });

  testWidgets('tapping None when nothing is on does nothing', (tester) async {
    final picked = await show(tester);
    await tester.tap(find.byKey(const ValueKey('lens-none')));
    await tester.pumpAndSettle();
    expect(picked, isEmpty);
  });

  testWidgets('swiping by one lens puts the lens that rests in the middle on, after a short rest and not before', (tester) async {
    final picked = await show(tester);
    await tester.drag(row, const Offset(-160, 0));
    await tester.pump();
    expect(picked, isEmpty, reason: 'still moving: nothing yet');
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle + const Duration(milliseconds: 20));
    expect(picked, ['heart_eyes']);
  });

  testWidgets('a swipe through several lenses puts only the last one on (the face finder is not asked to load each)', (tester) async {
    final picked = await show(tester);
    await tester.drag(row, const Offset(-480, 0));
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle + const Duration(milliseconds: 20));
    expect(picked.length, 1, reason: '$picked');
    expect(picked.single, 'sparkle_cheeks');
  });

  testWidgets('swiping back to None takes the filter off', (tester) async {
    final picked = await show(tester, selected: 'heart_eyes');
    await tester.drag(row, const Offset(160, 0));
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle + const Duration(milliseconds: 20));
    expect(picked, [null]);
  });

  testWidgets('a category label jumps to its first lens and puts it on', (tester) async {
    final picked = await show(tester, size: const Size(1800, 600)); // wide, so all five labels are on screen in the test font
    await tester.tap(find.byKey(const ValueKey('tray-face3d')));
    expect(picked, ['crown_3d']);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('tray-headTracking')));
    expect(picked, ['crown_3d', 'halo']);
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle * 2);
    expect(picked, ['crown_3d', 'halo'], reason: 'the row passing the lenses in between puts none of them on');
  });

  testWidgets('the label of the category of the lens in the middle is the lit one', (tester) async {
    await show(tester, selected: 'halo');
    FontWeight weightOf(String text) => tester.widget<Text>(find.text(text)).style!.fontWeight!;
    expect(weightOf('Head Tracking'), FontWeight.w700);
    expect(weightOf('Face Effects'), FontWeight.w500);
    expect(weightOf('Beauty'), FontWeight.w500);
  });

  testWidgets('a filter put on or taken off by the screen moves the row without calling onPick', (tester) async {
    final picked = await show(tester);
    external.value = 'orbiting_hearts';
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle * 2);
    expect(find.byKey(const ValueKey('lens-orbiting_hearts')), findsOneWidget);
    external.value = null;
    await tester.pumpAndSettle();
    await tester.pump(kLensSettle * 2);
    expect(find.byKey(const ValueKey('lens-none')), findsOneWidget);
    expect(picked, isEmpty);
  });

  testWidgets('the Beauty label shows the screen\'s beauty controls instead of the row, and a category brings the row back', (tester) async {
    await show(tester, size: const Size(1800, 600));
    expect(find.text('BEAUTY-CONTENT'), findsNothing);
    await tester.tap(find.byKey(const ValueKey('tray-beauty')));
    await tester.pump();
    expect(find.text('BEAUTY-CONTENT'), findsOneWidget);
    expect(row, findsNothing, reason: 'the row is hidden (but kept) while Beauty shows');
    await tester.tap(find.byKey(const ValueKey('tray-faceAccessories')));
    await tester.pumpAndSettle();
    expect(find.text('BEAUTY-CONTENT'), findsNothing);
    expect(row, findsOneWidget);
  });

  testWidgets('the row keeps its place while Beauty is open', (tester) async {
    final picked = await show(tester, selected: 'halo', size: const Size(1800, 600));
    await tester.tap(find.byKey(const ValueKey('tray-beauty')));
    await tester.pump();
    expect(find.byKey(const ValueKey('lens-halo')), findsNothing, reason: 'Beauty is open: the row is hidden');
    await tester.tap(find.byKey(const ValueKey('tray-headTracking')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('lens-halo')), findsOneWidget, reason: 'back on the lens that was on');
    expect(picked, isEmpty, reason: 'it was already on');
  });

  testWidgets('on a narrow phone the label row scrolls the lit label into view as the row is swiped', (tester) async {
    await show(tester, selected: 'halo', size: const Size(320, 640));
    await tester.pumpAndSettle();
    expect(tester.getRect(find.byKey(const ValueKey('tray-headTracking'))).right, lessThanOrEqualTo(320), reason: 'Head Tracking is lit and in view');
    await tester.drag(row, const Offset(1500, 0));
    await tester.pumpAndSettle();
    await tester.drag(row, const Offset(1500, 0));
    await tester.pumpAndSettle();
    external.value = 'heart_eyes';
    await tester.pumpAndSettle();
    expect(tester.getRect(find.byKey(const ValueKey('tray-faceEffects'))).left, greaterThanOrEqualTo(0), reason: 'Face Effects is lit and in view');
  });

  testWidgets('the arrow closes the tray', (tester) async {
    var closed = 0;
    await show(tester, onClose: () => closed++);
    await tester.tap(find.byKey(const ValueKey('lens-close')));
    expect(closed, 1);
  });

  group('the status pill', () {
    testWidgets('says what the face finder is doing with the chosen filter', (tester) async {
      var state = ArState.loading;
      await show(tester, selected: 'heart_eyes', status: () async => ArStatus(state));
      await tester.pump();
      expect(find.text('Loading the face finder…'), findsOneWidget);
      state = ArState.searching;
      await tester.pump(const Duration(milliseconds: 1300));
      expect(find.text('Show your face to the camera'), findsOneWidget);
      state = ArState.tracking;
      await tester.pump(const Duration(milliseconds: 1300));
      expect(find.text('Smile to make hearts'), findsOneWidget, reason: 'a filter that reacts to the face says what to do');
      state = ArState.failed;
      await tester.pump(const Duration(milliseconds: 1300));
      expect(find.text('Face filters are not available on this phone'), findsOneWidget);
    });

    testWidgets('shows the reason the phone gave when the filters failed, and nothing extra when it gave none', (tester) async {
      ArStatus status = const ArStatus(ArState.failed, 'the face model did not load: UnsatisfiedLinkError');
      await show(tester, selected: 'butterfly_3d', status: () async => status);
      await tester.pump();
      expect(find.byKey(const ValueKey('ar-status-reason')), findsOneWidget);
      expect(find.text('the face model did not load: UnsatisfiedLinkError'), findsOneWidget);
      status = const ArStatus(ArState.failed);
      await tester.pump(const Duration(milliseconds: 1300));
      expect(find.byKey(const ValueKey('ar-status')), findsOneWidget);
      expect(find.byKey(const ValueKey('ar-status-reason')), findsNothing);
    });

    testWidgets('is not there with nothing chosen, and a filter with no hint says nothing while it tracks', (tester) async {
      await show(tester);
      expect(find.byKey(const ValueKey('ar-status')), findsNothing);
      await show(tester, selected: 'halo', status: () async => const ArStatus(ArState.tracking));
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.byKey(const ValueKey('ar-status')), findsNothing);
    });

    testWidgets('a status call that throws is treated as off and breaks nothing', (tester) async {
      await show(tester, selected: 'halo', status: () async => throw StateError('boom'));
      await tester.pump(const Duration(milliseconds: 1300));
      expect(tester.takeException(), isNull);
      expect(find.byKey(const ValueKey('ar-status')), findsNothing);
    });

    testWidgets('asks the phone every 1.2 s while a filter is on, and stops when the tray goes away', (tester) async {
      var calls = 0;
      await show(tester, selected: 'halo', status: () async {
        calls++;
        return const ArStatus(ArState.tracking);
      });
      await tester.pump(const Duration(milliseconds: 1300));
      final before = calls;
      expect(before, greaterThanOrEqualTo(2));
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
      expect(calls, before);
    });
  });

  testWidgets('fits a narrow phone without overflowing, row and Beauty both', (tester) async {
    await show(tester, selected: 'glasses_3d', status: () async => const ArStatus(ArState.failed, 'the face model did not load: UnsatisfiedLinkError'), size: const Size(320, 640));
    await tester.pump(const Duration(milliseconds: 100));
    expect(tester.takeException(), isNull);
    await tester.ensureVisible(find.byKey(const ValueKey('tray-beauty'))); // the lit label scrolled it out of view to the left
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('tray-beauty')));
    await tester.pump();
    expect(find.text('BEAUTY-CONTENT'), findsOneWidget, reason: 'the tap really opened Beauty');
    expect(tester.takeException(), isNull);
  });
}

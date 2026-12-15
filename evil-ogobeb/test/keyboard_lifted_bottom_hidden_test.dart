import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:sabalive/core/widgets/keyboard_lift.dart';

/// `KeyboardLiftedBottom.hidden` (the host's filter tray owns the bottom of the screen): neither drawn nor touchable, but still in the tree, so a half-typed message survives.
void main() {
  Widget host({required bool hidden, required VoidCallback onRail}) => MaterialApp(
    home: Scaffold(
      body: Stack(
        children: [
          KeyboardLiftedBottom(
            hidden: hidden,
            chat: const Text('chat line'),
            rail: GestureDetector(onTap: onRail, child: const SizedBox(width: 60, height: 60, child: Text('rail'))),
            bar: const TextField(key: ValueKey('bar')),
          ),
        ],
      ),
    ),
  );

  testWidgets('shown by default', (tester) async {
    await tester.pumpWidget(host(hidden: false, onRail: () {}));
    expect(find.text('chat line'), findsOneWidget);
    expect(find.byKey(const ValueKey('bar')), findsOneWidget);
  });

  testWidgets('hidden: not drawn and not touchable, but kept in the tree', (tester) async {
    var taps = 0;
    await tester.pumpWidget(host(hidden: true, onRail: () => taps++));
    expect(find.text('chat line'), findsNothing);
    expect(find.text('chat line', skipOffstage: false), findsOneWidget);
    await tester.tap(find.text('rail', skipOffstage: false), warnIfMissed: false);
    expect(taps, 0, reason: 'an off-stage rail takes no touch');
  });

  testWidgets('a half-typed message survives the bar being hidden and shown again', (tester) async {
    await tester.pumpWidget(host(hidden: false, onRail: () {}));
    await tester.enterText(find.byKey(const ValueKey('bar')), 'half a mess');
    await tester.pumpWidget(host(hidden: true, onRail: () {}));
    await tester.pumpWidget(host(hidden: false, onRail: () {}));
    expect(find.text('half a mess'), findsOneWidget);
  });
}

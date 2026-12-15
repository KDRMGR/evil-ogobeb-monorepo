import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/features/live/widgets/live_diamonds.dart';

// Everybody in a live sees the host's diamonds for the whole MONTH as a pill; tapping it opens "Diamonds received": who sent them, biggest first (the month only, no Daily / Weekly
// tabs). The server decides the numbers (host_diamond_total / host_diamond_senders); these tests check how the app reads a row, the pill, the month helper and the sheet's states.
DiamondSender sender(String name, int diamonds, int gifts) => DiamondSender(
  id: 'id-$name',
  name: name,
  username: 'u_$name',
  diamonds: diamonds,
  gifts: gifts,
);

Widget host(Widget child) => MaterialApp(home: Scaffold(body: child));

void main() {
  test('a row of the server list is read into a sender', () {
    final s = DiamondSender.fromRow({
      'sender_id': 'abc',
      'name': 'Bela',
      'username': 'bela_1',
      'avatar_url': 'https://x/y.png',
      'diamonds': 300,
      'gifts': 2,
      'last_at': '2026-12-14T15:00:00+00:00',
    });
    expect(
      [s.id, s.name, s.username, s.avatarUrl, s.diamonds, s.gifts],
      ['abc', 'Bela', 'bela_1', 'https://x/y.png', 300, 2],
    );
    expect(s.lastAt, isNotNull);
    expect(s.toUser().id, 'abc');
    expect(s.toUser().name, 'Bela');
  });

  test(
    'a row with missing fields still reads (a name falls back, numbers are zero, the time is empty)',
    () {
      final s = DiamondSender.fromRow({'sender_id': 'abc'});
      expect(
        [s.name, s.username, s.diamonds, s.gifts, s.avatarUrl, s.lastAt],
        ['Someone', '', 0, 0, null, null],
      );
      expect(
        DiamondSender.fromRow({
          'sender_id': 'a',
          'diamonds': 12.0,
          'gifts': 3.0,
        }).diamonds,
        12,
      );
    },
  );

  test('the gift count says gift or gifts', () {
    expect(giftCountLabel(1), '1 gift');
    expect(giftCountLabel(2), '2 gifts');
    expect(giftCountLabel(40), '40 gifts');
  });

  testWidgets(
    'the pill shows the number compactly and opens the list when tapped',
    (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        host(LiveDiamondsPill(diamonds: 12500, onTap: () => taps++)),
      );
      expect(find.text('12.5K'), findsOneWidget);
      expect(find.byIcon(Icons.diamond_rounded), findsOneWidget);
      await tester.tap(find.byType(LiveDiamondsPill));
      expect(taps, 1);
      await tester.pumpWidget(
        host(LiveDiamondsPill(diamonds: 0, onTap: () {})),
      );
      expect(find.text('0'), findsOneWidget);
    },
  );

  group('the month number', () {
    testWidgets(
      'is read when the screen opens, and again shortly after a gift (a burst reads once)',
      (tester) async {
        var reads = 0;
        var changes = 0;
        var next = 1000;
        final asked = <String>[];
        final d = HostMonthDiamonds(
          'h1',
          onChanged: () => changes++,
          loader: (id) async {
            asked.add(
              id,
            ); // (checked at the end: an expect() inside a timer callback is not allowed)
            reads++;
            return next;
          },
        );
        expect(d.total, 0);
        d.start();
        await tester.pump();
        expect([reads, d.total, changes], [1, 1000, 1]);

        // three gifts in a burst: one read, 800 ms after the last
        next = 1500;
        d.onGift();
        d.onGift();
        d.onGift();
        await tester.pump(const Duration(milliseconds: 700));
        expect(reads, 1);
        await tester.pump(const Duration(milliseconds: 200));
        expect([reads, d.total, changes], [2, 1500, 2]);
        expect(asked, ['h1', 'h1']);
        d.dispose();
      },
    );

    testWidgets(
      'a read that gives the same number does not redraw, and the 30 second safety read keeps it fresh',
      (tester) async {
        var changes = 0;
        var reads = 0;
        final d = HostMonthDiamonds(
          'h1',
          onChanged: () => changes++,
          loader: (_) async {
            reads++;
            return 700;
          },
        );
        d.start();
        await tester.pump();
        expect([reads, changes], [1, 1]);
        await tester.pump(const Duration(seconds: 30));
        expect([reads, d.total, changes], [2, 700, 1]);
        d.dispose();
      },
    );

    testWidgets(
      'a server that cannot be reached leaves the number at 0 and never throws; nothing is read after dispose',
      (tester) async {
        var reads = 0;
        final d = HostMonthDiamonds(
          'h1',
          onChanged: () {},
          loader: (_) async {
            reads++;
            throw Exception('offline');
          },
        );
        d.start();
        await tester.pump();
        expect([reads, d.total], [1, 0]);
        d.dispose();
        await tester.pump(const Duration(seconds: 60));
        expect(reads, 1);
      },
    );
  });

  group('the sheet', () {
    Future<DiamondBoard> board(String hostId) async {
      expect(hostId, 'h1');
      return DiamondBoard(
        total: 470,
        senders: [
          sender('Bela', 300, 1),
          sender('Asha', 150, 2),
          sender('Chandra', 20, 1),
        ],
      );
    }

    testWidgets(
      'shows the month: the total and the senders biggest first, with their gifts, and no Daily / Weekly choice',
      (tester) async {
        var reads = 0;
        await tester.pumpWidget(
          host(
            DiamondSendersSheet(
              hostId: 'h1',
              monthTotal: 470,
              loader: (h) {
                reads++;
                return board(h);
              },
            ),
          ),
        );
        // while the read is on its way the pill's month number is already in the title
        expect(find.text('470'), findsOneWidget);
        await tester.pumpAndSettle();
        expect(reads, 1);
        expect(find.text('Diamonds received'), findsOneWidget);
        expect(find.text('Monthly'), findsOneWidget);
        expect(find.text('Daily'), findsNothing);
        expect(find.text('Weekly'), findsNothing);
        expect(find.text('470'), findsOneWidget);
        expect(find.text('Bela'), findsOneWidget);
        expect(find.text('300'), findsOneWidget);
        expect(find.textContaining('2 gifts'), findsOneWidget);
        double y(String n) => tester.getTopLeft(find.text(n)).dy;
        expect(y('Bela') < y('Asha') && y('Asha') < y('Chandra'), isTrue);
      },
    );

    testWidgets('a month with no gifts says so', (tester) async {
      await tester.pumpWidget(
        host(
          DiamondSendersSheet(
            hostId: 'h1',
            loader: (_) async =>
                const DiamondBoard(total: 0, senders: <DiamondSender>[]),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('No diamonds received yet.'), findsOneWidget);
    });

    testWidgets('a failed read offers a retry that reads again', (
      tester,
    ) async {
      var calls = 0;
      await tester.pumpWidget(
        host(
          DiamondSendersSheet(
            hostId: 'h1',
            loader: (h) async {
              calls++;
              if (calls == 1) throw Exception('network');
              return board(h);
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text("Couldn't load. Tap to try again."), findsOneWidget);
      await tester.tap(find.text("Couldn't load. Tap to try again."));
      await tester.pumpAndSettle();
      expect(calls, 2);
      expect(find.text('Asha'), findsOneWidget);
    });
  });
}

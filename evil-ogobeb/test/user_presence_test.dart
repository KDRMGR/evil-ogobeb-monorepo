import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/data/presence_repository.dart';
import 'package:sabalive/features/games/game_presence.dart';
import 'package:sabalive/features/profile/widgets/presence_card.dart';

// Another person's profile says what they are doing: in a live (with a Join button), playing a game, or nothing. The server decides (user_presence); these tests check how
// the app reads the answer, what the card draws, and that the game reporter never throws.
Widget host(Widget child) => MaterialApp(home: Scaffold(body: child));

void main() {
  group('reading the server row', () {
    test('a live carries its id, title, mode and host', () {
      final p = UserPresence.fromRow({
        'state': 'live',
        'stream_id': 's1',
        'title': 'Chill Sunday',
        'mode': 'audio',
        'host_name': 'Asha',
      });
      expect(
        [p.state, p.isLive, p.isGame, p.streamId, p.title, p.mode, p.hostName],
        [
          PresenceState.live,
          true,
          false,
          's1',
          'Chill Sunday',
          'audio',
          'Asha',
        ],
      );
    });

    test('a game carries its name', () {
      final p = UserPresence.fromRow({'state': 'game', 'game': 'Ludo'});
      expect(
        [p.state, p.isGame, p.isLive, p.game],
        [PresenceState.game, true, false, 'Ludo'],
      );
    });

    test(
      'offline, an unknown word, a live with no id and a game with no name all read as nothing to show',
      () {
        for (final row in [
          {'state': 'offline'},
          {'state': 'something new'},
          {'state': 'live'}, // no stream id: nothing to open
          {'state': 'game'}, // no name: nothing to say
          <String, dynamic>{},
        ]) {
          final p = UserPresence.fromRow(row);
          expect(p.isLive, false, reason: '$row');
          expect(p.isGame, false, reason: '$row');
        }
        expect(UserPresence.offline.state, PresenceState.offline);
      },
    );
  });

  group('the card', () {
    testWidgets(
      'a live shows its title and host with a Join button that opens it',
      (tester) async {
        var joins = 0;
        await tester.pumpWidget(
          host(
            PresenceCard(
              presence: const UserPresence(
                state: PresenceState.live,
                streamId: 's1',
                title: 'Chill Sunday',
                mode: 'audio',
                hostName: 'Asha',
              ),
              onJoin: () => joins++,
            ),
          ),
        );
        expect(find.text('In a live'), findsOneWidget);
        expect(find.text('Chill Sunday'), findsOneWidget);
        expect(find.text('Hosted by Asha'), findsOneWidget);
        expect(find.byIcon(Icons.mic_rounded), findsOneWidget); // an audio live
        await tester.tap(find.text('Join'));
        expect(joins, 1);
      },
    );

    testWidgets(
      'a video live has the broadcast icon, and a missing title or host is left out',
      (tester) async {
        await tester.pumpWidget(
          host(
            PresenceCard(
              presence: const UserPresence(
                state: PresenceState.live,
                streamId: 's1',
                mode: 'video',
              ),
              onJoin: () {},
            ),
          ),
        );
        expect(find.byIcon(Icons.podcasts_rounded), findsOneWidget);
        expect(find.text('In a live'), findsOneWidget);
        expect(find.textContaining('Hosted by'), findsNothing);
      },
    );

    testWidgets('a game says what is being played, with no Join button', (
      tester,
    ) async {
      await tester.pumpWidget(
        host(
          PresenceCard(
            presence: const UserPresence(
              state: PresenceState.game,
              game: 'Ludo',
            ),
            onJoin: () {},
          ),
        ),
      );
      expect(find.text('Playing Ludo'), findsOneWidget);
      expect(find.text('Join'), findsNothing);
    });

    testWidgets('nothing to show draws nothing', (tester) async {
      await tester.pumpWidget(
        host(PresenceCard(presence: UserPresence.offline, onJoin: () {})),
      );
      expect(find.text('In a live'), findsNothing);
      expect(find.textContaining('Playing'), findsNothing);
      expect(find.text('Join'), findsNothing);
    });
  });

  group('the game reporter', () {
    test(
      'starting with a blank name does nothing, and stopping without starting does nothing',
      () {
        final g = GamePresence();
        g.start('   ');
        expect(g.active, false);
        g.stop(); // nothing to clear: must not throw or call the server
        expect(g.active, false);
      },
    );

    test(
      'start marks it active and stop clears it, even when the server cannot be reached (a status never throws)',
      () async {
        final g = GamePresence();
        g.start(
          'Ludo',
        ); // the unit test has no Supabase: the report fails quietly
        expect(g.active, true);
        g.stop();
        expect(g.active, false);
        await Future<void>.delayed(const Duration(milliseconds: 50));
      },
    );
  });
}

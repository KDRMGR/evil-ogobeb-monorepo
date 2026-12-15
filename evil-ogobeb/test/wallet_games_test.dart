import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/data/game_coins.dart';
import 'package:sabalive/data/models.dart';
import 'package:sabalive/features/wallet/wallet_screen.dart';

Map<String, dynamic> _row(String id, String kind, int amount, String note, String at) => {'id': id, 'kind': kind, 'amount': amount, 'note': note, 'created_at': at};

class _Api implements GameCoinsApi {
  _Api(this.all, {this.fail = false});

  /// Newest first, as the database sends them.
  final List<Map<String, dynamic>> all;
  bool fail;
  final asked = <String?>[];

  @override
  Future<List<Map<String, dynamic>>> rows({String? until, required int limit}) async {
    if (fail) throw Exception('offline');
    asked.add(until);
    return all.where((r) => until == null || (r['created_at'] as String).compareTo(until) <= 0).take(limit).toList();
  }

  @override
  Future<Map<String, String>> names() async => {'fishingPro': 'Fishing', 'leader:101': 'Fruit Party'};
}

void main() {
  test('a game is named however the wallet record carries it', () {
    final names = gameNamesByRecord(
      merchant: [{'identification': 'fishingPro', 'name': 'Fishing'}],
      sud: [{'provider_game_id': '77', 'name': 'Ludo'}],
      leader: [{'provider_game_id': '101', 'name': 'Fruit Party'}, {'provider_game_id': '102', 'name': '  '}],
    );
    expect(names, {'fishingPro': 'Fishing', 'sud:77': 'Ludo', 'leader:101': 'Fruit Party'});
  });

  test('a bet is coins used, a win is coins won, and an unknown game still shows', () {
    final bet = GameCoinRow.fromRow(_row('a', 'game_bet', -500, 'fishingPro', '2026-12-08T10:00:00+00:00'), {'fishingPro': 'Fishing'});
    final win = GameCoinRow.fromRow(_row('b', 'game_win', 900, 'gone', '2026-12-08T10:00:01+00:00'), const {});
    expect((bet.won, bet.amount, bet.game), (false, -500, 'Fishing'));
    expect((win.won, win.amount, win.game), (true, 900, null));
    expect(bet.at.isUtc, isFalse, reason: 'shown on the phone\'s clock');
  });

  test('more() continues from the last row without repeating it, and stops at the end', () async {
    final api = _Api([
      for (var i = 5; i >= 1; i--) _row('r$i', 'game_bet', -i, 'fishingPro', '2026-12-08T10:00:0$i+00:00'),
    ]);
    final history = GameCoinHistory(api: api, pageSize: 2);
    await history.load();
    expect(history.rows.map((r) => r.id), ['r5', 'r4']);
    expect(history.hasMore, isTrue);
    await history.more();
    expect(history.rows.map((r) => r.id), ['r5', 'r4', 'r3', 'r2']);
    await history.more();
    expect(history.rows.map((r) => r.id), ['r5', 'r4', 'r3', 'r2', 'r1']);
    expect(history.hasMore, isFalse);
    expect(api.asked.first, isNull);
    expect(api.asked.last, '2026-12-08T10:00:02+00:00');
    history.dispose();
  });

  test('a read that fails says so and can be tried again', () async {
    final api = _Api([_row('r1', 'game_win', 10, 'leader:101', '2026-12-08T10:00:00+00:00')], fail: true);
    final history = GameCoinHistory(api: api);
    await history.load();
    expect(history.failed, isTrue);
    expect(history.loading, isFalse);
    api.fail = false;
    await history.more();
    expect(history.failed, isFalse);
    expect(history.rows.single.game, 'Fruit Party');
    history.dispose();
  });

  testWidgets('gifts show first; the Games tab says Game and Game win with the game\'s name', (t) async {
    final history = GameCoinHistory(api: _Api([
      _row('w', 'game_win', 900, 'leader:101', '2026-12-08T10:00:01+00:00'),
      _row('b', 'game_bet', -500, 'fishingPro', '2026-12-08T10:00:00+00:00'),
    ]));
    await t.pumpWidget(MaterialApp(
      home: Scaffold(
        body: ListView(children: [
          WalletHistory(transactions: [WalletTx(TxType.giftSent, 'Gift sent', -200, '8 Dec, 3:00 PM')], games: history),
        ]),
      ),
    ));
    expect(find.text('Gift sent'), findsOneWidget);
    await t.tap(find.text('Games'));
    await t.pumpAndSettle();
    expect(find.text('Gift sent'), findsNothing);
    expect(find.text('Game win · Fruit Party'), findsOneWidget);
    expect(find.text('Game · Fishing'), findsOneWidget);
    expect(find.text('-500'), findsOneWidget);
    expect(find.text('+900'), findsOneWidget);
  });
}

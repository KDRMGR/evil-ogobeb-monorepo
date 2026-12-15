import 'package:flutter/foundation.dart';

import '../config/supabase_client.dart';

/// The coins a person used and won in games, for Wallet -> Games (owner, 2026-12-08: "if it is used in a game, it should be written as game"). A game plays a round
/// every few seconds, so these rows are kept apart from the rest of the history, which they would push out of sight, and are only read when the tab is opened.
@immutable
class GameCoinRow {
  const GameCoinRow({required this.id, required this.won, required this.amount, required this.at, this.game});

  factory GameCoinRow.fromRow(Map<String, dynamic> row, Map<String, String> names) => GameCoinRow(
        id: '${row['id']}',
        won: row['kind'] == 'game_win',
        amount: (row['amount'] as num).toInt(),
        at: (DateTime.tryParse('${row['created_at']}') ?? DateTime.now()).toLocal(),
        game: names['${row['note']}'],
      );

  final String id;
  final bool won;
  final int amount; // signed coins
  final DateTime at;

  /// The game's name, or null when it is not in the games lists any more.
  final String? game;
}

/// The names of the games, keyed the way the wallet record carries the game: a plain code, `sud:<id>` or `leader:<id>`.
Map<String, String> gameNamesByRecord({
  List<Map<String, dynamic>> merchant = const [],
  List<Map<String, dynamic>> sud = const [],
  List<Map<String, dynamic>> leader = const [],
}) {
  final names = <String, String>{};
  void add(String key, Object? name) {
    if (name is String && name.trim().isNotEmpty) names[key] = name.trim();
  }

  for (final g in merchant) {
    add('${g['identification']}', g['name']);
  }
  for (final g in sud) {
    add('sud:${g['provider_game_id']}', g['name']);
  }
  for (final g in leader) {
    add('leader:${g['provider_game_id']}', g['name']);
  }
  return names;
}

abstract class GameCoinsApi {
  /// The newest [limit] game rows of the signed-in person, at or before [until] (a `created_at` value) when given.
  Future<List<Map<String, dynamic>>> rows({String? until, required int limit});
  Future<Map<String, String>> names();
}

class SupabaseGameCoinsApi implements GameCoinsApi {
  @override
  Future<List<Map<String, dynamic>>> rows({String? until, required int limit}) async {
    final uid = supabase.auth.currentUser?.id;
    if (uid == null) return const [];
    var query = supabase.from('wallet_ledger').select('id, kind, amount, note, created_at').eq('profile_id', uid).inFilter('kind', const ['game_bet', 'game_win']);
    // by time, not by position: skipping rows by position makes the database read all of them again
    if (until != null) query = query.lte('created_at', until);
    return query.order('created_at', ascending: false).limit(limit);
  }

  @override
  Future<Map<String, String>> names() async {
    // a list that cannot be read only costs the names of its games
    Future<List<Map<String, dynamic>>> read(String table, String columns) async {
      try {
        return await supabase.from(table).select(columns);
      } catch (e) {
        debugPrint('game names from $table: $e');
        return const [];
      }
    }

    final all = await Future.wait([read('merchant_games', 'identification, name'), read('sud_games', 'provider_game_id, name'), read('leader_games', 'provider_game_id, name')]);
    return gameNamesByRecord(merchant: all[0], sud: all[1], leader: all[2]);
  }
}

/// The Games tab's list: the first page when it opens, more on request.
class GameCoinHistory extends ChangeNotifier {
  GameCoinHistory({GameCoinsApi? api, this.pageSize = 30}) : _api = api ?? SupabaseGameCoinsApi();

  final GameCoinsApi _api;
  final int pageSize;
  Map<String, String>? _names;
  String? _until;
  int _generation = 0;
  bool _disposed = false;

  List<GameCoinRow> rows = const [];
  bool loading = false;
  bool failed = false;
  bool hasMore = false;

  /// Reads the list again from the newest row.
  Future<void> load() {
    _generation++;
    _until = null;
    rows = const [];
    hasMore = false;
    loading = false;
    return more();
  }

  Future<void> more() async {
    if (loading) return;
    final generation = _generation;
    loading = true;
    failed = false;
    _tell();
    try {
      _names ??= await _api.names();
      // rows that share the last row's moment come back again, so ask for that many more and drop the ones already shown
      final seen = {for (final r in rows) r.id};
      final again = _until == null ? 0 : 1;
      final raw = await _api.rows(until: _until, limit: pageSize + again);
      if (generation != _generation) return;
      final fresh = [
        for (final r in raw)
          if (!seen.contains('${r['id']}')) GameCoinRow.fromRow(r, _names!),
      ];
      rows = [...rows, ...fresh];
      hasMore = raw.length >= pageSize + again && fresh.isNotEmpty;
      if (raw.isNotEmpty) _until = '${raw.last['created_at']}';
    } catch (e) {
      debugPrint('game coin history: $e');
      if (generation == _generation) failed = true;
    } finally {
      if (generation == _generation) {
        loading = false;
        _tell();
      }
    }
  }

  void _tell() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

import '../config/supabase_client.dart';

enum PresenceState { live, game, offline }

/// What another person is doing right now (the server's user_presence): in a live (hosting, on a seat or watching), playing a game, or nothing.
class UserPresence {
  const UserPresence({
    required this.state,
    this.streamId,
    this.title,
    this.mode,
    this.hostName,
    this.game,
  });

  final PresenceState state;
  final String? streamId;
  final String? title;
  final String? mode; // 'video' | 'audio'
  final String? hostName;
  final String? game;

  static const offline = UserPresence(state: PresenceState.offline);

  bool get isLive => state == PresenceState.live && streamId != null;
  bool get isGame => state == PresenceState.game && (game ?? '').isNotEmpty;

  factory UserPresence.fromRow(Map<String, dynamic> row) {
    switch (row['state']) {
      case 'live':
        final id = row['stream_id'] as String?;
        if (id == null) return offline; // a live we cannot open says nothing
        return UserPresence(
          state: PresenceState.live,
          streamId: id,
          title: row['title'] as String?,
          mode: row['mode'] as String?,
          hostName: row['host_name'] as String?,
        );
      case 'game':
        return UserPresence(
          state: PresenceState.game,
          game: row['game'] as String?,
        );
      default:
        return offline;
    }
  }
}

class PresenceRepository {
  /// The status of [userId]. Anything that goes wrong (an older database without the function, no network) reads as "offline": a status is a nicety, never an error.
  Future<UserPresence> of(String userId) async {
    try {
      final rows = await supabase.rpc(
        'user_presence',
        params: {'p_user': userId},
      );
      final list = rows as List;
      if (list.isEmpty) return UserPresence.offline;
      return UserPresence.fromRow(Map<String, dynamic>.from(list.first as Map));
    } catch (_) {
      return UserPresence.offline;
    }
  }
}

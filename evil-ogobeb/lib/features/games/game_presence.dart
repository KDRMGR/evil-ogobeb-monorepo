import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../config/supabase_client.dart';

/// Tells the server "this person has a game open" while a game screen is up, so their profile can say "Playing Ludo" (the server's touch_game_presence /
/// clear_game_presence). It reports at once, then every 45 seconds (the server treats a report older than 90 seconds as "not playing", so a killed app or a
/// lost connection clears itself), and clears when the screen closes. Never throws: this is a status, not something a game may fail on.
class GamePresence {
  Timer? _timer;
  String? _game;

  bool get active => _game != null;

  void start(String game) {
    final name = game.trim();
    if (name.isEmpty) return;
    _timer?.cancel();
    _game = name;
    unawaited(_touch());
    _timer = Timer.periodic(
      const Duration(seconds: 45),
      (_) => unawaited(_touch()),
    );
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
    if (_game == null) return;
    _game = null;
    unawaited(_clear());
  }

  Future<void> _touch() async {
    final game = _game;
    if (game == null) return;
    try {
      await supabase.rpc('touch_game_presence', params: {'p_game': game});
    } catch (e) {
      debugPrint('game presence: $e');
    }
  }

  Future<void> _clear() async {
    try {
      await supabase.rpc('clear_game_presence');
    } catch (e) {
      debugPrint('game presence clear: $e');
    }
  }
}

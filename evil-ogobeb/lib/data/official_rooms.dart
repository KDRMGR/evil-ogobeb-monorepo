import '../config/supabase_client.dart';

/// Is this live one of the panel's official 24/7 audio rooms (migration 20261208150000)? Such a room has no host phone on air, so hearing nothing from the host is normal there.
/// Any problem (an older database, no network) answers no, which is how every room behaved before.
Future<bool> isOfficialRoom(String streamId) async {
  try {
    return await supabase.from('official_rooms').select('stream_id').eq('stream_id', streamId).maybeSingle() != null;
  } catch (_) {
    return false;
  }
}

/// What takes the place of an audio room's seats, if anything: a failure to join, or the wait for a silent host (never in an official room).
String? audioRoomBlockingNotice({String? joinError, required bool waitingTooLong, required bool officialRoom}) =>
    joinError ??
    (waitingTooLong && !officialRoom
        ? "Still nothing from the host — they may have ended, "
              "or there's a connection issue."
        : null);

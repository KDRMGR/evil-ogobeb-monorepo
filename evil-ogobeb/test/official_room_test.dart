import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/data/official_rooms.dart';

void main() {
  test('in an ordinary room a silent host still replaces the seats with the notice', () {
    expect(audioRoomBlockingNotice(waitingTooLong: true, officialRoom: false), startsWith('Still nothing from the host'));
    expect(audioRoomBlockingNotice(waitingTooLong: false, officialRoom: false), isNull);
  });

  test('an official room never hides its seats because no host phone is there', () {
    expect(audioRoomBlockingNotice(waitingTooLong: true, officialRoom: true), isNull);
  });

  test('a failure to join is shown in either', () {
    expect(audioRoomBlockingNotice(joinError: 'Not allowed', waitingTooLong: true, officialRoom: true), 'Not allowed');
    expect(audioRoomBlockingNotice(joinError: 'Not allowed', waitingTooLong: false, officialRoom: false), 'Not allowed');
  });

  test('the audio room asks which rooms are official and uses that rule', () {
    final screen = File('lib/features/live/watch_audio_room_screen.dart').readAsStringSync();
    expect(screen, contains('isOfficialRoom(widget.stream.id)'));
    expect(screen, contains('audioRoomBlockingNotice(joinError: _joinError, waitingTooLong: _waitingTooLong, officialRoom: _officialRoom)'));
  });
}

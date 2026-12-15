import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/core/utils/one_at_a_time.dart';

void main() {
  test('a job waits for the one asked before it, whichever is quicker', () async {
    final queue = OneAtATime();
    final log = <String>[];
    final slow = Completer<void>();
    final first = queue.run(() async {
      log.add('first starts');
      await slow.future;
      log.add('first ends');
    });
    final second = queue.run(() async => log.add('second'));
    await Future<void>.delayed(Duration.zero);
    expect(log, ['first starts'], reason: 'the second change must not start while the first is still reconnecting');
    slow.complete();
    await Future.wait([first, second]);
    expect(log, ['first starts', 'first ends', 'second']);
  });

  test('a job that fails reports its error to the caller and the next one still runs', () async {
    final queue = OneAtATime();
    final failing = queue.run<void>(() async => throw StateError('no network'));
    final next = queue.run(() async => 'ran');
    await expectLater(failing, throwsStateError);
    expect(await next, 'ran');
  });
}

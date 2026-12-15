import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Owner, 2026-12-09: "keep old beauty filter and hide AR filters" for the Play bundle. The host screen is too heavy to build in a widget test, so this holds the two doors that
/// show the Looks row and the AR lens tray: both must stay behind FeatureFlags.advancedBeauty (the phone side is held by test/beauty_filter_test.dart).
void main() {
  test('the host screen shows the lens tray and the Looks row only with the advanced beauty', () {
    final src = File('lib/features/live/live_broadcast_screen.dart').readAsStringSync();
    expect(RegExp(r'_onLiveKit && FeatureFlags\.advancedBeauty\) \{\s*FocusManager').hasMatch(src), isTrue, reason: 'the Beauty button opens the lens tray only with the advanced beauty');
    expect(src.contains('if (_onLiveKit && FeatureFlags.advancedBeauty) ...[\n          BeautyLooksRow('), isTrue, reason: 'the Looks row is drawn only with the advanced beauty');
    expect(RegExp(r'if \(_onLiveKit\) \.\.\.\[\s*BeautyLooksRow').hasMatch(src), isFalse);
  });
}

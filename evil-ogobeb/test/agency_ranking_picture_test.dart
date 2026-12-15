import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/data/rankings_repository.dart';

void main() {
  final rows = <Map<String, dynamic>>[
    {'agency_id': 'a', 'agency_name': 'Alpha', 'score': 900},
    {'agency_id': 'b', 'agency_name': 'Beta', 'score': 500},
    {'agency_id': 'c', 'agency_name': 'Gamma', 'score': 100},
  ];

  test('each agency gets the picture set for it in the panel, in the board order', () {
    final entries = agencyEntries(rows, [
      {'agency_id': 'c', 'avatar_url': 'https://x/c.webp'},
      {'agency_id': 'a', 'avatar_url': ' https://x/a.webp '},
    ]);
    expect([for (final e in entries) e.name], ['Alpha', 'Beta', 'Gamma']);
    expect([for (final e in entries) e.score], [900, 500, 100]);
    expect([for (final e in entries) e.avatarUrl], ['https://x/a.webp', null, 'https://x/c.webp']);
  });

  test('no pictures (an older database, or the read failed) leaves initials', () {
    final entries = agencyEntries(rows, const []);
    expect(entries.length, 3);
    expect(entries.every((e) => e.avatarUrl == null), isTrue);
  });

  test('a blank address counts as no picture', () {
    final entries = agencyEntries(rows, [
      {'agency_id': 'a', 'avatar_url': '   '},
      {'agency_id': 'b', 'avatar_url': null},
    ]);
    expect(entries.every((e) => e.avatarUrl == null), isTrue);
  });
}

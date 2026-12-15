import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sabalive/data/models.dart';
import 'package:sabalive/state/blocks_controller.dart';
import 'package:sabalive/state/live_streams_controller.dart';

/// The live list's cost control: how often it reads, and when it listens to Realtime at all.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  LiveStream live(String id, int viewers, {int? featuredRank}) =>
      LiveStream(id: id, host: AppUser(id: 'h$id', name: 'H$id', username: '@h$id'), title: 't', category: 'Chat', viewers: viewers, featuredRank: featuredRank);

  late int reads;
  late int listens;
  late int stops;
  void Function()? emit;
  late List<LiveStream> served;
  late Map<String, int> gifted; // host id -> diamonds received today
  late int giftReads;
  late bool giftsFail;
  var clock = DateTime(2026, 12, 9, 12);

  LiveStreamsController make({Duration gap = const Duration(seconds: 8)}) {
    gifted = {};
    giftReads = 0;
    giftsFail = false;
    clock = DateTime(2026, 12, 9, 12);
    reads = 0;
    listens = 0;
    stops = 0;
    emit = null;
    served = [live('a', 5), live('b', 50)];
    return LiveStreamsController(
      reloadGap: gap,
      blocks: BlocksController.test(() async => <String>{}),
      now: () => clock,
      todayGifts: (hostIds) async {
        giftReads++;
        if (giftsFail) throw Exception('no network');
        return {for (final id in hostIds) if (gifted[id] != null) id: gifted[id]!};
      },
      fetch: () async {
        reads++;
        return List.of(served);
      },
      listen: (onChange) {
        listens++;
        emit = onChange;
        return () async {
          stops++;
          emit = null;
        };
      },
    );
  }

  testWidgets('it reads once at start, listens, and lists the most watched first', (t) async {
    final c = make();
    await t.pump();
    expect(reads, 1);
    expect(listens, 1);
    expect(c.listening, isTrue);
    expect(c.loading, isFalse);
    expect([for (final s in c.streams) s.id], ['b', 'a']);
    c.dispose();
  });

  testWidgets('lives the Master panel featured come first, in rank order; the rest stay most watched first', (t) async {
    final c = make();
    await t.pump();
    served = [live('a', 5), live('b', 50), live('c', 500), live('d', 1, featuredRank: 2), live('e', 9000, featuredRank: 1), live('f', 700, featuredRank: 2)];
    emit!.call();
    await t.pump();
    // rank 1 first; the two with rank 2 tie, so the more watched (f) goes before d; then the rest by viewers
    expect([for (final s in c.streams) s.id], ['e', 'f', 'd', 'c', 'b', 'a']);
    c.dispose();
  });

  testWidgets('a live with no featured order is listed exactly as before (an older database has no column)', (t) async {
    final c = make();
    await t.pump();
    expect(c.streams.every((s) => s.featuredRank == null), isTrue);
    expect([for (final s in c.streams) s.id], ['b', 'a']);
    c.dispose();
  });

  testWidgets('after the featured ones, the host with the most gifts today is on top, however few are watching; no gifts yet = most watched first', (t) async {
    final c = make();
    await t.pump();
    gifted = {'ha': 500, 'hb': 20, 'hd': 9000};
    served = [live('a', 1), live('b', 900), live('c', 40), live('d', 3), live('e', 2, featuredRank: 1), live('f', 60)];
    emit!.call();
    await t.pump(const Duration(seconds: 9));
    // e is pinned; then d (9000), a (500), b (20); f and c received nothing, so the more watched first
    expect([for (final s in c.streams) s.id], ['e', 'd', 'a', 'b', 'f', 'c']);
    c.dispose();
  });

  testWidgets('gift totals are reused for a minute, read again after it, and at once when a new host goes live', (t) async {
    final c = make();
    await t.pump();
    expect(giftReads, 1);
    gifted = {'ha': 10};
    clock = clock.add(const Duration(seconds: 30));
    await c.refresh();
    expect(giftReads, 1);
    expect([for (final s in c.streams) s.id], ['b', 'a']);
    clock = clock.add(const Duration(seconds: 31));
    await c.refresh();
    expect(giftReads, 2);
    expect([for (final s in c.streams) s.id], ['a', 'b']);
    served = [...served, live('c', 0)];
    await c.refresh();
    expect(giftReads, 3);
    c.dispose();
  });

  testWidgets('a gift total that cannot be read leaves the list there, in the last known order', (t) async {
    final c = make();
    await t.pump();
    gifted = {'ha': 10};
    clock = clock.add(const Duration(minutes: 2));
    await c.refresh();
    expect([for (final s in c.streams) s.id], ['a', 'b']);
    giftsFail = true;
    clock = clock.add(const Duration(minutes: 2));
    served = [live('a', 5), live('b', 50), live('c', 7)];
    await c.refresh();
    expect([for (final s in c.streams) s.id], ['a', 'b', 'c']);
    c.dispose();
  });

  test('the lift of a pinned live is never shown: the number is the real audience', () {
    final host = AppUser(id: 'h', name: 'H', username: '@h');
    final base = {'id': 'x', 'title': 't', 'category': 'Chat'};
    expect(LiveStream.fromRow({...base, 'viewer_count': 203, 'featured_boost': 200}, host).viewers, 3);
    expect(LiveStream.fromRow({...base, 'viewer_count': 7, 'featured_boost': 0}, host).viewers, 7);
    expect(LiveStream.fromRow({...base, 'viewer_count': 7}, host).viewers, 7); // a database without the column
    expect(LiveStream.fromRow({...base, 'viewer_count': 2, 'featured_boost': 200}, host).viewers, 0);
    expect(realViewerCount({'featured_boost': 200}), isNull); // no number in the row: the screen keeps the one it has
  });

  test('a database row without the column or with a number reads as null or that number', () {
    final host = AppUser(id: 'h', name: 'H', username: '@h');
    final base = {'id': 'x', 'title': 't', 'category': 'Chat', 'viewer_count': 3};
    expect(LiveStream.fromRow(base, host).featuredRank, isNull);
    expect(LiveStream.fromRow({...base, 'featured_rank': null}, host).featuredRank, isNull);
    expect(LiveStream.fromRow({...base, 'featured_rank': 4}, host).featuredRank, 4);
  });

  testWidgets('a stream of Realtime events reads at most once every 8 seconds (it used to be up to 40 a minute)', (t) async {
    final c = make();
    await t.pump();
    final before = reads;
    // an event every 200 ms for a minute: 300 events
    for (var i = 0; i < 300; i++) {
      emit?.call();
      await t.pump(const Duration(milliseconds: 200));
    }
    final extra = reads - before;
    expect(extra, inInclusiveRange(6, 9), reason: 'about 60 s / 8 s, got $extra');
    c.dispose();
  });

  testWidgets('a single event after a quiet spell is read at once (a new live shows without waiting)', (t) async {
    final c = make();
    await t.pump(const Duration(seconds: 20));
    final before = reads;
    served = [live('a', 5), live('b', 50), live('c', 500)];
    emit!.call();
    await t.pump();
    expect(reads, before + 1);
    expect(c.streams.first.id, 'c');
    c.dispose();
  });

  testWidgets('in the background it stops listening, and on return it listens again and reads fresh', (t) async {
    final c = make();
    await t.pump();
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await t.pump();
    expect(c.listening, isFalse);
    expect(stops, 1);
    final readsBefore = reads;
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pump();
    expect(c.listening, isTrue);
    expect(listens, 2);
    expect(reads, readsBefore + 1, reason: 'whatever changed while away is read once');
    c.dispose();
  });

  testWidgets('while a live is open full-screen it does not listen; when it closes it listens again and reads fresh', (t) async {
    final c = make();
    await t.pump();
    c.setInLiveRoom(true);
    expect(c.listening, isFalse);
    expect(stops, 1);
    final readsBefore = reads;
    c.setInLiveRoom(true); // the same state again changes nothing
    expect(stops, 1);
    c.setInLiveRoom(false);
    await t.pump();
    expect(c.listening, isTrue);
    expect(reads, readsBefore + 1);
    c.dispose();
  });

  testWidgets('it listens only when it is neither in the background nor in a live room', (t) async {
    final c = make();
    await t.pump();
    c.setInLiveRoom(true);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pump();
    expect(c.listening, isFalse, reason: 'back in the app, but still inside the live');
    c.setInLiveRoom(false);
    await t.pump();
    expect(c.listening, isTrue);
    c.dispose();
  });

  testWidgets('a failed read keeps the list that is showing and does not throw', (t) async {
    final c = make();
    await t.pump();
    expect(c.streams, hasLength(2));
    served = []; // not used: the next read throws
    final failing = LiveStreamsController(
      blocks: BlocksController.test(() async => <String>{}),
      fetch: () async => throw Exception('offline'),
      listen: (_) => () async {},
    );
    await t.pump();
    expect(failing.loading, isTrue, reason: 'never loaded: the spinner stays, as before');
    expect(failing.refresh, returnsNormally);
    failing.dispose();
    c.dispose();
  });

  testWidgets('dispose stops listening and cancels what is pending', (t) async {
    final c = make();
    await t.pump();
    emit!.call();
    emit!.call();
    c.dispose();
    expect(stops, 1);
    final before = reads;
    await t.pump(const Duration(seconds: 30));
    expect(reads, before, reason: 'a pending run does not fire after dispose');
  });
}

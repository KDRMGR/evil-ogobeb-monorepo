import 'dart:async';

import 'package:flutter/material.dart' hide Text;

import '../../../config/supabase_client.dart';
import '../../../core/i18n/text.dart';
import '../../../core/utils/formatters.dart';
import '../../../core/widgets/app_avatar.dart';
import '../../../data/models.dart';
import '../../../router/app_nav.dart';
import '../../../theme/app_colors.dart';

/// One person who sent diamonds to the host (a row of the server's host_diamond_senders).
class DiamondSender {
  const DiamondSender({
    required this.id,
    required this.name,
    required this.username,
    required this.diamonds,
    required this.gifts,
    this.avatarUrl,
    this.lastAt,
  });

  final String id;
  final String name;
  final String username;
  final String? avatarUrl;
  final int diamonds;
  final int gifts;
  final DateTime? lastAt;

  factory DiamondSender.fromRow(Map<String, dynamic> row) => DiamondSender(
    id: row['sender_id'] as String,
    name: (row['name'] as String?) ?? 'Someone',
    username: (row['username'] as String?) ?? '',
    avatarUrl: row['avatar_url'] as String?,
    diamonds: (row['diamonds'] as num?)?.toInt() ?? 0,
    gifts: (row['gifts'] as num?)?.toInt() ?? 0,
    lastAt: DateTime.tryParse(row['last_at'] as String? ?? '')?.toLocal(),
  );

  AppUser toUser() =>
      AppUser(id: id, name: name, username: username, avatarUrl: avatarUrl);
}

/// The month's total and the people behind it, biggest first.
class DiamondBoard {
  const DiamondBoard({required this.total, required this.senders});

  final int total;
  final List<DiamondSender> senders;
}

/// The month starts where the Rankings boards start (India time, the 1st at 00:10), so the pill and the Hosts ranking agree.
/// (The server also understands 'day' and 'week'; the app only shows the month, the owner's decision 2026-12-15.)
const _kPeriod = 'month';

Future<int> loadHostDiamondTotal(String hostId) async {
  final v = await supabase.rpc(
    'host_diamond_total',
    params: {'p_host': hostId, 'p_period': _kPeriod},
  );
  return (v as num?)?.toInt() ?? 0;
}

Future<List<DiamondSender>> loadHostDiamondSenders(String hostId) async {
  final rows = await supabase.rpc(
    'host_diamond_senders',
    params: {'p_host': hostId, 'p_period': _kPeriod},
  );
  return [
    for (final r in rows as List)
      DiamondSender.fromRow(Map<String, dynamic>.from(r as Map)),
  ];
}

/// The month's total and list, read together.
Future<DiamondBoard> loadDiamondBoard(String hostId) async {
  final results = await Future.wait<Object>([
    loadHostDiamondTotal(hostId),
    loadHostDiamondSenders(hostId),
  ]);
  return DiamondBoard(
    total: results[0] as int,
    senders: results[1] as List<DiamondSender>,
  );
}

/// The host's diamonds for the whole MONTH (every live, not just this one): the number in the pill that everybody in a room sees.
/// Read when the screen opens, shortly after every gift in the room, and every 30 seconds as a safety net; the server sums a month in a few milliseconds.
class HostMonthDiamonds {
  HostMonthDiamonds(
    this.hostId, {
    required this.onChanged,
    Future<int> Function(String hostId)? loader,
  }) : _loader = loader ?? loadHostDiamondTotal;

  final String hostId;
  final VoidCallback onChanged;
  final Future<int> Function(String hostId) _loader;

  int _total = 0;
  Timer? _poll;
  Timer? _debounce;
  bool _disposed = false;

  /// The month's diamonds (0 until the first answer, or when the server cannot be reached).
  int get total => _total;

  void start() {
    unawaited(_load());
    _poll = Timer.periodic(
      const Duration(seconds: 30),
      (_) => unawaited(_load()),
    );
  }

  /// A gift was just sent in this room: read again shortly (one read for a burst).
  void onGift() {
    _debounce?.cancel();
    _debounce = Timer(
      const Duration(milliseconds: 800),
      () => unawaited(_load()),
    );
  }

  Future<void> _load() async {
    try {
      final next = await _loader(hostId);
      if (_disposed || next == _total) return;
      _total = next;
      onChanged();
    } catch (e) {
      debugPrint('host month diamonds: $e');
    }
  }

  void dispose() {
    _disposed = true;
    _poll?.cancel();
    _debounce?.cancel();
  }
}

/// "1 gift" / "5 gifts" (both are translated strings).
String giftCountLabel(int n) => n == 1 ? '1 gift' : '$n gifts';

/// The host's diamonds for the month, drawn as a small pill that everybody in the room sees. Tapping it opens [showDiamondSendersSheet].
class LiveDiamondsPill extends StatelessWidget {
  const LiveDiamondsPill({
    super.key,
    required this.diamonds,
    required this.onTap,
  });

  final int diamonds;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.fromLTRB(9, 4, 6, 4),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.42),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.diamond_rounded,
              size: 12,
              color: AppColors.diamond,
            ),
            const SizedBox(width: 4),
            Text(
              compactCount(diamonds),
              style: const TextStyle(
                fontFamily: 'Poppins',
                fontWeight: FontWeight.w600,
                fontSize: 11,
                color: Colors.white,
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              size: 14,
              color: Colors.white70,
            ),
          ],
        ),
      ),
    );
  }
}

/// "Diamonds received": the host's diamonds for the month and who sent them, biggest first (the number in the pill).
/// Public to everybody in the room (who sent a gift is already written in the live's chat).
Future<void> showDiamondSendersSheet(
  BuildContext context, {
  required String hostId,
  int? monthTotal,
}) {
  return showModalBottomSheet<void>(
    context: context,
    backgroundColor: AppColors.bgElevated,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (_) => DiamondSendersSheet(hostId: hostId, monthTotal: monthTotal),
  );
}

class DiamondSendersSheet extends StatefulWidget {
  const DiamondSendersSheet({
    super.key,
    required this.hostId,
    this.monthTotal,
    this.loader,
  });

  final String hostId;

  /// The month's total the pill already knows: shown in the title while the first read is on its way.
  final int? monthTotal;

  /// What reads the month (the server by default; a test passes its own).
  final Future<DiamondBoard> Function(String hostId)? loader;

  @override
  State<DiamondSendersSheet> createState() => _DiamondSendersSheetState();
}

class _DiamondSendersSheetState extends State<DiamondSendersSheet> {
  late Future<DiamondBoard> _future = _load();

  Future<DiamondBoard> _load() {
    final loader = widget.loader;
    return loader != null
        ? loader(widget.hostId)
        : loadDiamondBoard(widget.hostId);
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            FutureBuilder<DiamondBoard>(
              future: _future,
              builder: (context, snap) {
                final total = snap.data?.total ?? widget.monthTotal;
                return Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(
                      Icons.diamond_rounded,
                      size: 18,
                      color: AppColors.diamond,
                    ),
                    const SizedBox(width: 6),
                    const Text(
                      'Diamonds received',
                      style: TextStyle(
                        fontFamily: 'Poppins',
                        fontWeight: FontWeight.w700,
                        fontSize: 16,
                      ),
                    ),
                    if (total != null) ...[
                      const SizedBox(width: 8),
                      Text(
                        compactCount(total),
                        style: const TextStyle(
                          fontFamily: 'Poppins',
                          fontWeight: FontWeight.w700,
                          fontSize: 16,
                          color: AppColors.diamond,
                        ),
                      ),
                    ],
                  ],
                );
              },
            ),
            const SizedBox(height: 2),
            const Text(
              'Monthly',
              style: TextStyle(
                fontFamily: 'Poppins',
                fontSize: 12,
                color: AppColors.textMuted,
              ),
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: 380,
              child: FutureBuilder<DiamondBoard>(
                future: _future,
                builder: (context, snap) {
                  if (snap.connectionState != ConnectionState.done) {
                    return const Center(child: CircularProgressIndicator());
                  }
                  if (snap.hasError) {
                    return Center(
                      child: TextButton(
                        onPressed: () => setState(() {
                          _future = _load();
                        }),
                        child: const Text("Couldn't load. Tap to try again."),
                      ),
                    );
                  }
                  final senders = snap.data?.senders ?? const <DiamondSender>[];
                  if (senders.isEmpty) {
                    return const Center(
                      child: Text(
                        'No diamonds received yet.',
                        style: TextStyle(color: AppColors.textMuted),
                      ),
                    );
                  }
                  return ListView.builder(
                    itemCount: senders.length,
                    itemBuilder: (context, i) =>
                        _SenderRow(rank: i + 1, sender: senders[i]),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SenderRow extends StatelessWidget {
  const _SenderRow({required this.rank, required this.sender});

  final int rank;
  final DiamondSender sender;

  @override
  Widget build(BuildContext context) {
    final last = sender.lastAt;
    final lastText = last == null
        ? ''
        : ' · ${TimeOfDay.fromDateTime(last).format(context)}';
    return ListTile(
      onTap: () {
        // the sheet is about to close: use the screen's own context for what opens next
        final outer = Navigator.of(context).context;
        Navigator.pop(context);
        AppNav.userProfile(outer, sender.toUser());
      },
      leading: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: 22,
            child: Text(
              '$rank',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontFamily: 'Poppins',
                fontWeight: FontWeight.w700,
                fontSize: 13,
                color: rank <= 3 ? AppColors.diamond : AppColors.textMuted,
              ),
            ),
          ),
          const SizedBox(width: 6),
          AppAvatar(name: sender.name, imageUrl: sender.avatarUrl, size: 42),
        ],
      ),
      title: Text(
        sender.name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          fontFamily: 'Poppins',
          fontWeight: FontWeight.w600,
          fontSize: 13.5,
        ),
      ),
      subtitle: Text(
        '${tr(giftCountLabel(sender.gifts))}$lastText',
        style: const TextStyle(fontSize: 11.5, color: AppColors.textMuted),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.diamond_rounded, size: 13, color: AppColors.diamond),
          const SizedBox(width: 3),
          Text(
            compactCount(sender.diamonds),
            style: const TextStyle(
              fontFamily: 'Poppins',
              fontWeight: FontWeight.w700,
              fontSize: 13,
            ),
          ),
        ],
      ),
    );
  }
}

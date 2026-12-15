import 'package:flutter/material.dart' hide Text;

import '../../../core/i18n/text.dart';
import '../../../core/widgets/gradient_button.dart';
import '../../../data/presence_repository.dart';
import '../../../theme/app_colors.dart';

/// What the person is doing, under their follow / message buttons: "In a live" (with the live's title, who hosts it, and a Join button that opens it) or
/// "Playing" plus the game. Draws nothing when they are doing neither.
class PresenceCard extends StatelessWidget {
  const PresenceCard({super.key, required this.presence, required this.onJoin});

  final UserPresence presence;
  final VoidCallback onJoin;

  @override
  Widget build(BuildContext context) {
    if (presence.isLive) return _live(context);
    if (presence.isGame) return _game();
    return const SizedBox.shrink();
  }

  Widget _shell(Widget child) => Container(
    padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
    decoration: BoxDecoration(
      color: AppColors.bgElevated,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: Colors.white10),
    ),
    child: child,
  );

  Widget _live(BuildContext context) {
    final title = (presence.title ?? '').trim();
    final host = (presence.hostName ?? '').trim();
    return _shell(
      Row(
        children: [
          Icon(
            presence.mode == 'audio'
                ? Icons.mic_rounded
                : Icons.podcasts_rounded,
            color: AppColors.live,
            size: 22,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  'In a live',
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                  ),
                ),
                if (title.isNotEmpty)
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                if (host.isNotEmpty)
                  Text(
                    'Hosted by $host',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.textMuted,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 92,
            child: GradientButton(label: 'Join', height: 38, onPressed: onJoin),
          ),
        ],
      ),
    );
  }

  Widget _game() => _shell(
    Row(
      children: [
        const Icon(
          Icons.sports_esports_rounded,
          color: AppColors.diamond,
          size: 22,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            'Playing ${presence.game}',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontFamily: 'Poppins',
              fontWeight: FontWeight.w600,
              fontSize: 13.5,
            ),
          ),
        ),
      ],
    ),
  );
}

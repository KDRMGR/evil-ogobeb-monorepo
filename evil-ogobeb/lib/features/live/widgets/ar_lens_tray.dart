import 'dart:async';

import 'package:flutter/material.dart' hide Text;

import '../../../core/i18n/text.dart';
import '../../../services/ar_filters.dart';
import '../../../theme/app_colors.dart';

/// The host's filter tray (owner, 2026-11-29: "the way we are selecting filter is not optimal, consider Snapchat way"). It replaces the tall sheet that dimmed the picture: the
/// tray sits at the bottom of the live with NO barrier, so the host's own face stays fully visible while they choose.
///
///  * one row of round lenses with "None" first; the lens in the middle is the one on the face and wears the big ring (Snapchat's). Swipe the row to browse (the lens that
///    settles in the middle goes on), tap a lens to bring it to the middle, tap the one that is on to take it off;
///  * a row of labels under it: Beauty (its looks and sliders replace the row) and the four categories, which jump along the row; the category of the lens in the middle is
///    the lit one;
///  * a small pill above the row says what the face finder is doing (and the real reason when it failed);
///  * the arrow at the right end closes the tray.
///
/// Pure UI: it never talks to the phone's filter itself (the screen does, through [onPick]).
class ArLensTray extends StatefulWidget {
  const ArLensTray({
    super.key,
    required this.selected,
    required this.onPick,
    required this.statusLoader,
    required this.onClose,
    required this.beautyBuilder,
  });

  /// The id of the filter on the face, or null.
  final String? selected;

  /// A lens went on (its id) or came off (null). Never called for the lens that is already on.
  final ValueChanged<String?> onPick;

  /// Asks the phone for the face finder's state.
  final Future<ArStatus> Function() statusLoader;

  /// The arrow at the right end of the label row.
  final VoidCallback onClose;

  /// What the Beauty label shows (the switch, the looks and the sliders); rebuilt with the screen.
  final WidgetBuilder beautyBuilder;

  @override
  State<ArLensTray> createState() => _ArLensTrayState();
}

/// How long the row must rest on a lens before it goes on: a swipe through five lenses must not make the face finder load five effects.
const Duration kLensSettle = Duration(milliseconds: 140);

/// One lens is this share of the row's width (five across, the middle one is the one on the face).
const double kLensViewport = 0.2;
const double kLensSmall = 52;
const double kLensBig = 74;

class _ArLensTrayState extends State<ArLensTray> {
  /// "None" first, then the twelve filters in their picker order (grouped by category).
  static final List<ArFilter?> _lenses = <ArFilter?>[null, ...kArFilters];

  late final PageController _pages = PageController(viewportFraction: kLensViewport, initialPage: _indexOf(widget.selected));
  late int _center = _indexOf(widget.selected);
  bool _beauty = false;

  /// How many scroll animations of the row are running. A COUNT, not a flag: a tap starts one, and the screen's rebuild (the filter changed) starts another to the same place
  /// which interrupts the first; the first one finishing must not read as "nothing is moving" while the second still is.
  int _animations = 0;
  bool get _animating => _animations > 0;
  Timer? _settle;

  /// One key per label, so the row of labels can scroll the lit one into view (the five labels are wider than a phone).
  final Map<String, GlobalKey> _labelKeys = <String, GlobalKey>{
    'beauty': GlobalKey(),
    for (final c in ArCategory.values) c.name: GlobalKey(),
  };

  @override
  void initState() {
    super.initState();
    _revealLit();
  }

  /// Scrolls the lit label (Beauty, or the category of the lens in the middle) into the middle of the label row once this frame is laid out.
  void _revealLit() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final key = _beauty ? _labelKeys['beauty'] : (_center > 0 ? _labelKeys[_lenses[_center]!.category.name] : null);
      final context = key?.currentContext;
      if (context != null && context.mounted) {
        Scrollable.ensureVisible(context, alignment: 0.5, duration: const Duration(milliseconds: 180), curve: Curves.easeOut);
      }
    });
  }

  static int _indexOf(String? id) {
    if (id == null) return 0;
    final i = _lenses.indexWhere((f) => f?.id == id);
    return i < 0 ? 0 : i;
  }

  @override
  void didUpdateWidget(ArLensTray old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected) {
      // the filter changed from outside (cleared by the screen, or put on another way): the row follows without calling onPick again
      final target = _indexOf(widget.selected);
      if (target != _center) _animateTo(target);
    }
  }

  @override
  void dispose() {
    _settle?.cancel();
    _pages.dispose();
    super.dispose();
  }

  Future<void> _animateTo(int index) async {
    if (!_pages.hasClients) {
      _center = index;
      return;
    }
    _animations++;
    try {
      await _pages.animateToPage(index, duration: const Duration(milliseconds: 260), curve: Curves.easeOutCubic);
    } finally {
      _animations--;
    }
  }

  void _emit(int index) {
    final id = _lenses[index]?.id;
    if (id != widget.selected) widget.onPick(id);
  }

  /// Goes to a lens and puts it on at once (a tap, or a label): no waiting for the row to settle.
  void _go(int index) {
    _settle?.cancel();
    if (_beauty) setState(() => _beauty = false);
    _emit(index);
    _animateTo(index);
    _revealLit();
  }

  void _onPage(int index) {
    if (index == _center) return;
    setState(() => _center = index);
    _revealLit();
    if (_animating) return; // a tap or a label is already taking it there and has put it on
    _settle?.cancel();
    _settle = Timer(kLensSettle, () => _emit(index));
  }

  void _tapLens(int index) {
    if (index == _center) {
      // the lens that is on: tapping it takes it off (like the old chips); the middle None has nothing to take off
      if (index != 0 && widget.selected != null) _go(0);
      return;
    }
    _go(index);
  }

  /// How far (0 = in the middle, 1 or more = a lens away) this lens is from the middle, in lenses.
  double _distance(int index) {
    final page = (_pages.hasClients && _pages.position.haveDimensions ? _pages.page : null) ?? _center.toDouble();
    return (page - index).abs().clamp(0.0, 1.0).toDouble();
  }

  @override
  Widget build(BuildContext context) {
    final centerFilter = _lenses[_center];
    final screen = MediaQuery.sizeOf(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Colors.black.withValues(alpha: 0), Colors.black.withValues(alpha: 0.66)],
        ),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // the lens row stays mounted while Beauty shows, so it comes back where it was
              Offstage(
                offstage: _beauty,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ArStatusPill(selected: widget.selected, statusLoader: widget.statusLoader),
                    SizedBox(
                      height: 92,
                      child: PageView.builder(
                        key: const ValueKey('lens-row'),
                        controller: _pages,
                        itemCount: _lenses.length,
                        onPageChanged: _onPage,
                        clipBehavior: Clip.none,
                        itemBuilder: (context, i) => AnimatedBuilder(
                          animation: _pages,
                          builder: (context, _) => _LensItem(
                            filter: _lenses[i],
                            nearness: 1 - _distance(i),
                            on: widget.selected != null && widget.selected == _lenses[i]?.id,
                            onTap: () => _tapLens(i),
                          ),
                        ),
                      ),
                    ),
                    SizedBox(
                      height: 20,
                      child: centerFilter == null
                          ? null
                          : Center(
                              child: Text(
                                centerFilter.label,
                                key: const ValueKey('lens-name'),
                                maxLines: 1,
                                style: const TextStyle(
                                  fontFamily: 'Poppins',
                                  fontWeight: FontWeight.w600,
                                  fontSize: 12.5,
                                  color: Colors.white,
                                  shadows: [Shadow(blurRadius: 6, color: Colors.black87)],
                                ),
                              ),
                            ),
                    ),
                  ],
                ),
              ),
              if (_beauty)
                Container(
                  key: const ValueKey('beauty-panel'),
                  width: double.infinity,
                  constraints: BoxConstraints(maxHeight: screen.height * 0.46),
                  margin: const EdgeInsets.fromLTRB(10, 0, 10, 6),
                  decoration: BoxDecoration(
                    color: AppColors.bgElevated.withValues(alpha: 0.94),
                    borderRadius: BorderRadius.circular(22),
                  ),
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
                    child: widget.beautyBuilder(context),
                  ),
                ),
              _labels(),
            ],
          ),
        ),
      ),
    );
  }

  Widget _labels() {
    Widget label(String text, {required bool lit, required VoidCallback onTap, required Key key, required GlobalKey? anchor}) {
      return GestureDetector(
        key: key,
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: Padding(
          key: anchor,
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
          child: Text(
            text,
            style: TextStyle(
              fontFamily: 'Poppins',
              fontWeight: lit ? FontWeight.w700 : FontWeight.w500,
              fontSize: 13,
              color: lit ? Colors.white : Colors.white70,
              shadows: const [Shadow(blurRadius: 6, color: Colors.black87)],
            ),
          ),
        ),
      );
    }

    final litCategory = (!_beauty && _center > 0) ? _lenses[_center]!.category : null;
    return Row(
      children: [
        Expanded(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.only(left: 6),
            child: Row(
              children: [
                label(
                  'Beauty',
                  key: const ValueKey('tray-beauty'),
                  anchor: _labelKeys['beauty'],
                  lit: _beauty,
                  onTap: () {
                    setState(() => _beauty = true);
                    _revealLit();
                  },
                ),
                for (final c in ArCategory.values)
                  label(
                    c.label,
                    key: ValueKey('tray-${c.name}'),
                    anchor: _labelKeys[c.name],
                    lit: litCategory == c,
                    onTap: () => _go(1 + kArFilters.indexWhere((f) => f.category == c)),
                  ),
              ],
            ),
          ),
        ),
        GestureDetector(
          key: const ValueKey('lens-close'),
          onTap: widget.onClose,
          behavior: HitTestBehavior.opaque,
          child: const Padding(
            padding: EdgeInsets.fromLTRB(10, 6, 14, 6),
            child: Icon(Icons.keyboard_arrow_down_rounded, color: Colors.white, size: 30, shadows: [Shadow(blurRadius: 6, color: Colors.black87)]),
          ),
        ),
      ],
    );
  }
}

/// One round lens: the bigger and brighter the nearer it is to the middle, with a white ring (thick in the middle).
class _LensItem extends StatelessWidget {
  const _LensItem({required this.filter, required this.nearness, required this.on, required this.onTap});

  /// Null = "None".
  final ArFilter? filter;

  /// 1 in the middle, 0 a whole lens away or more.
  final double nearness;

  /// True when this lens is the one on the face.
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final size = kLensSmall + (kLensBig - kLensSmall) * nearness;
    final id = filter?.id ?? 'none';
    return Semantics(
      button: true,
      selected: on,
      label: filter?.label ?? 'None',
      child: GestureDetector(
        key: ValueKey('lens-$id'),
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: Center(
          child: Container(
            width: size,
            height: size,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: Colors.black.withValues(alpha: 0.35 + 0.1 * nearness),
              border: Border.all(color: Colors.white.withValues(alpha: 0.55 + 0.45 * nearness), width: 1.5 + 2.5 * nearness),
              boxShadow: on ? [BoxShadow(color: AppColors.primaryBright.withValues(alpha: 0.7), blurRadius: 14)] : null,
            ),
            child: filter == null
                ? Icon(Icons.block_rounded, color: Colors.white.withValues(alpha: 0.9), size: 22 + 8 * nearness)
                : Text(filter!.emoji, style: TextStyle(fontSize: 24 + 10 * nearness)),
          ),
        ),
      ),
    );
  }
}

/// The small pill above the lens row: what the face finder is doing with the chosen filter (it asks the phone every 1.2 s while a filter is on), a hint for a filter that
/// reacts to the face, or, when it failed, the sentence plus the reason the phone gave. Nothing when no filter is on.
class ArStatusPill extends StatefulWidget {
  const ArStatusPill({super.key, required this.selected, required this.statusLoader});

  final String? selected;
  final Future<ArStatus> Function() statusLoader;

  @override
  State<ArStatusPill> createState() => _ArStatusPillState();
}

class _ArStatusPillState extends State<ArStatusPill> {
  ArStatus _status = const ArStatus(ArState.off);
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _poll();
    _timer = Timer.periodic(const Duration(milliseconds: 1200), (_) => _poll());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  void didUpdateWidget(ArStatusPill old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected) {
      if (widget.selected == null) _status = const ArStatus(ArState.off);
      _poll();
    }
  }

  Future<void> _poll() async {
    if (widget.selected == null) {
      if (_status.state != ArState.off && mounted) setState(() => _status = const ArStatus(ArState.off));
      return;
    }
    ArStatus s;
    try {
      s = await widget.statusLoader();
    } catch (_) {
      s = const ArStatus(ArState.off);
    }
    if (mounted && s != _status) setState(() => _status = s);
  }

  String? get _line {
    final f = arFilterById(widget.selected);
    if (f == null) return null;
    switch (_status.state) {
      case ArState.failed:
        return 'Face filters are not available on this phone';
      case ArState.loading:
        return 'Loading the face finder…';
      case ArState.searching:
        return 'Show your face to the camera';
      case ArState.tracking:
        return f.hint;
      case ArState.off:
        return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final line = _line;
    final failed = _status.state == ArState.failed;
    final reason = failed ? _status.reason : null;
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 36),
      child: line == null
          ? const SizedBox(height: 36)
          : Center(
              child: Container(
                margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.55), borderRadius: BorderRadius.circular(18)),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      line,
                      key: const ValueKey('ar-status'),
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontFamily: 'Poppins',
                        fontWeight: FontWeight.w500,
                        fontSize: 12.5,
                        color: failed ? const Color(0xFFFF8A80) : Colors.white,
                      ),
                    ),
                    if (reason != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          reason,
                          key: const ValueKey('ar-status-reason'),
                          textAlign: TextAlign.center,
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontFamily: 'Poppins', fontSize: 10.5, color: Colors.white70),
                        ),
                      ),
                  ],
                ),
              ),
            ),
    );
  }
}

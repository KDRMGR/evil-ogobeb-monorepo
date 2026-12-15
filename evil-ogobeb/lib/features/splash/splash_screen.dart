import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../../state/auth_controller.dart';
import '../../theme/app_colors.dart';

/// Brand intro video (`assets/video/splash.mp4`, 10 s, 576x1024, with sound; replaced 2026-12-14 with the BEBOGO LIVE intro, played at normal speed).
/// When it finishes — or after a hard timeout, or if it can't load — the app moves on; a tap skips it.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  VideoPlayerController? _controller;
  Timer? _failsafe;
  bool _advanced = false;

  @override
  void initState() {
    super.initState();
    // Never hang on the splash even if the video stalls.
    _failsafe = Timer(const Duration(seconds: 16), _advance);
    _start();
  }

  Future<void> _start() async {
    try {
      final c = VideoPlayerController.asset('assets/video/splash.mp4');
      _controller = c;
      await c.initialize();
      await c.setVolume(1);
      await c.setLooping(false);
      c.addListener(_onTick);
      if (!mounted) return;
      setState(() {});
      await c.play();
    } catch (_) {
      _advance();
    }
  }

  void _onTick() {
    final c = _controller;
    if (c == null) return;
    final v = c.value;
    if (v.isInitialized &&
        !v.isPlaying &&
        v.position >= v.duration - const Duration(milliseconds: 120)) {
      _advance();
    }
  }

  void _advance() {
    if (_advanced || !mounted) return;
    _advanced = true;
    context.read<AuthController>().completeSplash();
  }

  @override
  void dispose() {
    _failsafe?.cancel();
    _controller?.removeListener(_onTick);
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    final ready = c != null && c.value.isInitialized;
    return Scaffold(
      backgroundColor: Colors.black,
      body: GestureDetector(
        onTap: _advance, // let impatient users skip
        child: SizedBox.expand(
          // The clip keeps its own proportions (a logo must never be stretched); its background is near-black like the Scaffold,
          // so the bars on a taller phone are not noticeable.
          child: ready
              ? FittedBox(
                  fit: BoxFit.contain,
                  child: SizedBox(width: c.value.size.width, height: c.value.size.height, child: VideoPlayer(c)),
                )
              : Center(
                  child: CircularProgressIndicator(
                      color: AppColors.primaryBright),
                ),
        ),
      ),
    );
  }
}

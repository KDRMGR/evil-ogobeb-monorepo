// Makes one still picture for every gift and entry effect (see README.md). Run by hand, never part of `flutter test`:
//
//   flutter test tool/gift_thumbs/render_test.dart --dart-define=LIST=<list.json> --dart-define=FILES=<downloads> --dart-define=OUT=<folder>
//
// `list.json` is [{n, kind: "gift"|"entry", name, ext: "svga"|"mp4", url}], the downloads are <downloads>/<nn>/effect.<ext>,
// and an MP4's frames must already be in <OUT>/mp4/<nn>/<ii>.png (ffmpeg). `--dart-define=PICKS=7:5,12:9` uses sample 5 for
// item 7 and sample 9 for item 12 instead of the automatic choice.
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svga/flutter_svga.dart';
import 'package:flutter_test/flutter_test.dart';

const _list = String.fromEnvironment('LIST');
const _files = String.fromEnvironment('FILES');
const _out = String.fromEnvironment('OUT');
const _picks = String.fromEnvironment('PICKS');

const _samples = 16;
const _longSide = 400.0;

/// What one sampled frame holds: how much of it is drawn, how varied it is and where the drawing sits.
class _Frame {
  _Frame(this.image, this.coverage, this.colours, this.box);
  final ui.Image image;
  final double coverage;
  final int colours;
  final Rect box;

  /// Prefers a frame with a lot of varied drawing; a flash that fills the whole screen in one colour scores low.
  double get score {
    final filled = coverage <= 0.7 ? coverage : math.max(0.05, 0.7 - (coverage - 0.7) * 1.5);
    return filled * (0.15 + math.min(colours / 400, 1.0));
  }
}

Future<_Frame> _measure(ui.Image image, {required bool darkIsEmpty}) async {
  final data = (await image.toByteData(format: ui.ImageByteFormat.rawRgba))!.buffer.asUint8List();
  final w = image.width, h = image.height;
  var minX = w, minY = h, maxX = -1, maxY = -1, filled = 0;
  final colours = <int>{};
  for (var y = 0; y < h; y += 2) {
    for (var x = 0; x < w; x += 2) {
      final i = (y * w + x) * 4;
      final r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      final drawn = darkIsEmpty ? (r + g + b) > 60 : a > 40;
      if (!drawn) continue;
      filled++;
      colours.add((r >> 4) << 8 | (g >> 4) << 4 | (b >> 4));
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  final box = maxX < 0 ? Rect.fromLTWH(0, 0, w.toDouble(), h.toDouble()) : Rect.fromLTRB(minX.toDouble(), minY.toDouble(), maxX + 2.0, maxY + 2.0);
  return _Frame(image, filled / ((w / 2) * (h / 2)), colours.length, box);
}

/// The frame cut down to what is drawn on it (with a little air), no side longer than [longSide].
Future<ui.Image> _cut(_Frame f, double longSide) {
  final bounds = Rect.fromLTWH(0, 0, f.image.width.toDouble(), f.image.height.toDouble());
  final src = f.box.inflate(f.box.longestSide * 0.03).intersect(bounds);
  final scale = math.min(longSide / src.longestSide, 1.5);
  final size = Size(math.max(1, (src.width * scale).roundToDouble()), math.max(1, (src.height * scale).roundToDouble()));
  final recorder = ui.PictureRecorder();
  Canvas(recorder).drawImageRect(f.image, src, Offset.zero & size, Paint()..filterQuality = FilterQuality.high);
  return recorder.endRecording().toImage(size.width.toInt(), size.height.toInt());
}

Future<void> _save(ui.Image image, String path) async {
  final png = (await image.toByteData(format: ui.ImageByteFormat.png))!;
  File(path)
    ..createSync(recursive: true)
    ..writeAsBytesSync(png.buffer.asUint8List());
}

void _text(Canvas canvas, String text, Offset at, double width, {double size = 15, Color colour = Colors.white, TextAlign align = TextAlign.center}) {
  final builder = ui.ParagraphBuilder(ui.ParagraphStyle(textAlign: align, maxLines: 1, ellipsis: '…', fontFamily: 'sheet', fontSize: size))
    ..pushStyle(ui.TextStyle(color: colour, fontFamily: 'sheet', fontSize: size))
    ..addText(text);
  final paragraph = builder.build()..layout(ui.ParagraphConstraints(width: width));
  canvas.drawParagraph(paragraph, at);
}

/// Every sampled frame of several effects, one row each, to choose a better frame by eye (the number above a frame is its PICKS value).
Future<ui.Image> _review(List<(int, String, List<ui.Image>)> rows) {
  const cellW = 100.0, rowH = 200.0, left = 8.0;
  const width = _samples * cellW + left * 2;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRect(Rect.fromLTWH(0, 0, width, rows.length * rowH), Paint()..color = const Color(0xFF17122E));
  for (var r = 0; r < rows.length; r++) {
    final (n, name, frames) = rows[r];
    _text(canvas, '$n. $name', Offset(left, r * rowH + 2), 600, size: 14, colour: const Color(0xFFFFD76A), align: TextAlign.left);
    for (var i = 0; i < frames.length; i++) {
      final cell = Rect.fromLTWH(left + i * cellW + 2, r * rowH + 34, cellW - 4, rowH - 40);
      canvas.drawRect(cell, Paint()..color = const Color(0xFF2A2350));
      final image = frames[i];
      final size = Size(image.width.toDouble(), image.height.toDouble());
      final dst = Alignment.center.inscribe(applyBoxFit(BoxFit.contain, size, cell.size).destination, cell);
      canvas.drawImageRect(image, Offset.zero & size, dst, Paint()..filterQuality = FilterQuality.medium);
      _text(canvas, '$i', Offset(cell.left, r * rowH + 18), cell.width, size: 12, colour: Colors.white70);
    }
  }
  return recorder.endRecording().toImage(width.toInt(), (rows.length * rowH).toInt());
}

/// All the pictures of one kind on one page, numbered, on the app's dark colour.
Future<ui.Image> _sheet(String title, List<(int, String, String, ui.Image)> items) {
  const columns = 5, cellW = 232.0, cellH = 262.0, pad = 12.0, head = 56.0;
  final rows = (items.length / columns).ceil();
  const width = columns * cellW + pad * 2;
  final height = head + rows * cellH + pad;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRect(Rect.fromLTWH(0, 0, width, height), Paint()..color = const Color(0xFF17122E));
  _text(canvas, title, const Offset(pad, 16), width - pad * 2, size: 24, align: TextAlign.left);
  for (var i = 0; i < items.length; i++) {
    final (n, name, ext, image) = items[i];
    final x = pad + (i % columns) * cellW, y = head + (i ~/ columns) * cellH;
    final card = Rect.fromLTWH(x + 6, y + 4, cellW - 12, cellH - 40);
    canvas.drawRRect(RRect.fromRectAndRadius(card, const Radius.circular(14)), Paint()..color = const Color(0xFF2A2350));
    final inner = card.deflate(8);
    final fitted = applyBoxFit(BoxFit.contain, Size(image.width.toDouble(), image.height.toDouble()), inner.size);
    final dst = Alignment.center.inscribe(fitted.destination, inner);
    canvas.drawImageRect(image, Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble()), dst, Paint()..filterQuality = FilterQuality.high);
    _text(canvas, '$n. $name', Offset(x + 6, y + cellH - 30), cellW - 12);
  }
  return recorder.endRecording().toImage(width.toInt(), height.toInt());
}

void main() {
  testWidgets('make the still pictures', (tester) async {
    final items = (jsonDecode(File(_list).readAsStringSync()) as List).cast<Map<String, dynamic>>();
    final picks = {for (final p in _picks.split(',').where((p) => p.contains(':'))) int.parse(p.split(':')[0]): int.parse(p.split(':')[1])};
    await tester.runAsync(() async {
      final font = await File('/System/Library/Fonts/Supplemental/Arial.ttf').readAsBytes();
      await (FontLoader('sheet')..addFont(Future.value(ByteData.sublistView(font)))).load();
    });

    final info = <Map<String, dynamic>>[];
    final done = <String, List<(int, String, String, ui.Image)>>{'gift': [], 'entry': []};
    final reviews = <(int, String, List<ui.Image>)>[];

    for (final item in items) {
      final n = item['n'] as int, ext = item['ext'] as String;
      final nn = n.toString().padLeft(2, '0');
      final frames = <_Frame>[];
      final facts = <String, dynamic>{'n': n, 'name': item['name'], 'kind': item['kind'], 'ext': ext};
      try {
        if (ext == 'svga') {
          final movie = (await tester.runAsync(() => SVGAParser.shared.decodeFromBuffer(File('$_files/$nn/effect.svga').readAsBytesSync())))!;
          facts.addAll({
            'viewBox': '${movie.params.viewBoxWidth.toInt()}x${movie.params.viewBoxHeight.toInt()}',
            'frames': movie.params.frames,
            'fps': movie.params.fps,
            'sprites': movie.sprites.length,
            'imageKeys': [for (final e in movie.bitmapCache.entries) '${e.key}:${e.value.width}x${e.value.height}'],
            'sounds': movie.audios.length,
          });
          movie.audios.clear(); // no sound player on a computer
          final scale = math.min(1.0, 750 / math.max(1, movie.params.viewBoxWidth));
          final size = Size((movie.params.viewBoxWidth * scale).roundToDouble(), (movie.params.viewBoxHeight * scale).roundToDouble());
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = size;
          final controller = SVGAAnimationController(vsync: tester)..videoItem = movie;
          final key = GlobalKey();
          await tester.pumpWidget(Directionality(
            textDirection: TextDirection.ltr,
            child: RepaintBoundary(key: key, child: SizedBox.fromSize(size: size, child: SVGAImage(controller, clearsAfterStop: false, allowDrawingOverflow: false, filterQuality: FilterQuality.high))),
          ));
          for (var i = 0; i < _samples; i++) {
            final frame = ((i + 0.5) / _samples * movie.params.frames).floor();
            controller.value = (frame + 0.5) / movie.params.frames;
            await tester.pump();
            final boundary = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
            frames.add((await tester.runAsync(() async => _measure(await boundary.toImage(), darkIsEmpty: false)))!);
          }
          await tester.pumpWidget(const SizedBox.shrink());
          controller.dispose();
        } else {
          for (var i = 0; i < _samples; i++) {
            final file = File('$_out/mp4/$nn/${i.toString().padLeft(2, '0')}.png');
            if (!file.existsSync()) continue;
            frames.add((await tester.runAsync(() async {
              final codec = await ui.instantiateImageCodec(file.readAsBytesSync());
              return _measure((await codec.getNextFrame()).image, darkIsEmpty: true);
            }))!);
          }
        }

        var best = 0;
        for (var i = 1; i < frames.length; i++) {
          if (frames[i].score > frames[best].score) best = i;
        }
        final chosen = picks[n] ?? best;
        facts['chosen'] = chosen;
        facts['coverage'] = double.parse(frames[chosen].coverage.toStringAsFixed(2));
        await tester.runAsync(() async {
          reviews.add((n, item['name'] as String, [for (final f in frames) await _cut(f, 200)]));
          final picture = await _cut(frames[chosen], _longSide);
          await _save(picture, '$_out/thumbs/$nn.png');
          done[item['kind'] as String]!.add((n, item['name'] as String, ext, picture));
        });
      } catch (e) {
        facts['error'] = '$e';
      }
      info.add(facts);
    }

    await tester.runAsync(() async {
      await _save(await _sheet('Gifts (${done['gift']!.length})', done['gift']!), '$_out/gift_pictures.png');
      await _save(await _sheet('Entry effects (${done['entry']!.length})', done['entry']!), '$_out/entry_pictures.png');
    });
    await tester.runAsync(() async {
      for (var page = 0; page * 8 < reviews.length; page++) {
        await _save(await _review(reviews.skip(page * 8).take(8).toList()), '$_out/review/page${page + 1}.png');
      }
    });
    File('$_out/info.json').writeAsStringSync(const JsonEncoder.withIndent(' ').convert(info));
    tester.view.reset();
  }, timeout: const Timeout(Duration(minutes: 20)), skip: _list.isEmpty);
}

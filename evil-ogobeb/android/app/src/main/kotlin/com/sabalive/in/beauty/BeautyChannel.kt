package com.sabalive.`in`.beauty

import android.content.Context
import android.util.Log
import com.cloudwebrtc.webrtc.FlutterWebRTCPlugin
import com.cloudwebrtc.webrtc.video.LocalVideoTrack
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * The bridge between the app (lib/services/beauty_filter.dart) and [BeautyVideoProcessor]: "com.sabalive.in/beauty".
 *
 *   available()                        -> true when the video library's plugin is up (a live on MS cloud can be filtered)
 *   attach(trackId)                    -> puts the filter on that local camera track; true when it is there. A camera switch makes a NEW track, so the app attaches again.
 *   set(on, smooth, whiten, redness, sharpness, grade) -> the levels (0..1) and the colour stage of the chosen look (a map, see BeautyGrade; none = no look), plus ar (the id of the AR face filter or null), light (a budget phone) and faceAware (false = the face finder is never started); also kept for the next attach
 *   arStatus()                         -> the AR face filters' state: off / loading / searching / tracking / failed: ...
 *   health()                           -> "ok", or why the chosen filter is not changing the picture (see FilterHealth)
 *   detach()                           -> takes the filter off and frees it
 *
 * Every answer is a plain value and nothing here throws into Flutter: a failure answers false.
 */
class BeautyChannel(messenger: BinaryMessenger, private val appContext: Context) {
    private var track: LocalVideoTrack? = null
    private var processor: BeautyVideoProcessor? = null
    private var on = false
    private var smooth = 0.0
    private var whiten = 0.0
    private var redness = 0.0
    private var sharpness = 0.0
    private var grade = BeautyGrade.NONE
    private var arFilter: String? = null
    private var light = false
    // false = the face finder is never started (a build without the advanced beauty: the four sliders on the colour test alone); an older app sends nothing, which keeps it on
    private var faceAware = true
    private var lastStatus = ""

    init {
        MethodChannel(messenger, CHANNEL).setMethodCallHandler { call, result ->
            try {
                handle(call, result)
            } catch (t: Throwable) {
                Log.w(TAG, "beauty call ${call.method} failed: $t")
                result.success(false)
            }
        }
    }

    private fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "available" -> result.success(FlutterWebRTCPlugin.sharedSingleton != null)
            "attach" -> result.success(attach(call.argument<String>("trackId")))
            "set" -> {
                on = call.argument<Boolean>("on") ?: false
                smooth = call.argument<Double>("smooth") ?: 0.0
                whiten = call.argument<Double>("whiten") ?: 0.0
                redness = call.argument<Double>("redness") ?: 0.0
                sharpness = call.argument<Double>("sharpness") ?: 0.0
                grade = BeautyGrade.fromMap(call.argument<Map<*, *>>("grade"))   // an older app sends none: no colour stage
                val newAr = call.argument<String>("ar")?.takeIf { it.isNotEmpty() }
                // one line when the AR filter changes (not on every slider move): says whether there was a processor on the camera to give it to
                if (newAr != arFilter) Log.i(TAG, "AR filter ${arFilter ?: "none"} -> ${newAr ?: "none"} (processor ${if (processor != null) "attached" else "NOT attached"})")
                arFilter = newAr
                light = call.argument<Boolean>("light") ?: false
                faceAware = call.argument<Boolean>("faceAware") ?: true
                processor?.setParams(on, smooth, whiten, redness, sharpness, grade, arFilter, light, faceAware)
                result.success(processor?.isBroken != true)
            }
            "arStatus" -> {
                val status = processor?.arStatus ?: if (arFilter != null) "loading" else "off"
                if (status != lastStatus) {
                    lastStatus = status
                    Log.i(TAG, "AR status: $status")
                }
                result.success(status)
            }
            "health" -> {
                val health = processor?.health() ?: "the filter is not on the camera"
                Log.i(TAG, "filter health: $health")
                result.success(health)
            }
            "detach" -> {
                detach()
                result.success(true)
            }
            else -> result.notImplemented()
        }
    }

    private fun attach(trackId: String?): Boolean {
        if (trackId.isNullOrEmpty()) {
            Log.i(TAG, "attach: no track id")
            return false
        }
        val plugin = FlutterWebRTCPlugin.sharedSingleton
        if (plugin == null) {
            Log.i(TAG, "attach: the video plugin is not there")
            return false
        }
        val found = plugin.getLocalTrack(trackId)
        val local = found as? LocalVideoTrack
        if (local == null) {
            Log.i(TAG, "attach: track $trackId is ${if (found == null) "not a local track" else "not a local VIDEO track (${found.javaClass.simpleName})"}")
            return false
        }
        if (track === local && processor != null) return true
        detach()
        val created = BeautyVideoProcessor(appContext)
        created.setParams(on, smooth, whiten, redness, sharpness, grade, arFilter, light, faceAware)
        local.addProcessor(created)
        track = local
        processor = created
        Log.i(TAG, "attach: filter on camera track $trackId (AR ${arFilter ?: "none"})")
        return true
    }

    private fun detach() {
        val old = processor
        if (old != null) {
            track?.removeProcessor(old)
            old.release()
        }
        track = null
        processor = null
    }

    companion object {
        const val CHANNEL = "com.sabalive.in/beauty"
        private const val TAG = "SabaBeauty"
    }
}

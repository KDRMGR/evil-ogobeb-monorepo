package com.sabalive.`in`.beauty

/**
 * What a chosen filter is really doing, in a few words: [OK], or why the picture is going out unchanged. Everything here fails open (the live goes on without the filter),
 * which left "the filter does not work" with nothing to go by (owner, 2026-12-09). Pure, so the words are tested on a computer; the phone only supplies the facts.
 */
internal object FilterHealth {
    const val OK = "ok"
    const val STALE_MS = 2000L

    fun describe(
        wanted: Boolean,         // false = nothing is asked of the filter (every level at zero, no face filter)
        faceFilter: String,      // the face filter's own status (ArEngine.status)
        brokenBy: String?,       // the error that switched the filter off for good, or null
        sinceFrameMs: Long?,     // since a camera frame last reached the filter (null = never)
        sinceFilteredMs: Long?,  // since a frame last left it changed (null = never)
        wrongFrame: String?,     // what the last frame was, when it was not the camera picture the filter can read
        lastError: String?,
        noFreePicture: Boolean,
    ): String = when {
        brokenBy != null -> "switched off: $brokenBy"
        faceFilter.startsWith("failed") -> "face filter $faceFilter"
        !wanted -> OK
        sinceFrameMs == null || sinceFrameMs > STALE_MS -> "no camera frames reach the filter"
        sinceFilteredMs != null && sinceFilteredMs <= STALE_MS -> OK
        wrongFrame != null -> "the camera frame is $wrongFrame"
        lastError != null -> "error: $lastError"
        noFreePicture -> "every filter picture is still in use"
        else -> "not drawing"
    }
}

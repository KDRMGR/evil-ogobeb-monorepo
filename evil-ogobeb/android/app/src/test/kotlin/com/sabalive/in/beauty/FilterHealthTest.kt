package com.sabalive.`in`.beauty

import org.junit.Assert.assertEquals
import org.junit.Test

class FilterHealthTest {
    private fun say(
        wanted: Boolean = true,
        faceFilter: String = "off",
        brokenBy: String? = null,
        sinceFrame: Long? = 30,
        sinceFiltered: Long? = 30,
        wrongFrame: String? = null,
        lastError: String? = null,
        noFreePicture: Boolean = false,
    ) = FilterHealth.describe(wanted, faceFilter, brokenBy, sinceFrame, sinceFiltered, wrongFrame, lastError, noFreePicture)

    @Test fun `frames coming in and going out changed is ok, whatever happened before`() {
        assertEquals("ok", say())
        assertEquals("ok", say(noFreePicture = true, lastError = null))
    }

    @Test fun `a camera that never reaches the filter is named first`() {
        assertEquals("no camera frames reach the filter", say(sinceFrame = null, sinceFiltered = null))
        assertEquals("no camera frames reach the filter", say(sinceFrame = 5000, sinceFiltered = 5000))
    }

    @Test fun `a filter that switched itself off says with what`() {
        assertEquals("switched off: OpenGL error 1282", say(brokenBy = "OpenGL error 1282", sinceFiltered = null))
    }

    @Test fun `nothing asked of the filter is not a fault, and a face filter that failed says why`() {
        assertEquals("ok", say(wanted = false, sinceFiltered = null))
        assertEquals("face filter failed: the face model did not load", say(wanted = false, faceFilter = "failed: the face model did not load"))
        assertEquals("ok", say(faceFilter = "searching"))
    }

    @Test fun `frames that go through unchanged say why`() {
        assertEquals("the camera frame is not a texture", say(sinceFiltered = null, wrongFrame = "not a texture"))
        assertEquals("error: boom", say(sinceFiltered = 9000, lastError = "boom"))
        assertEquals("every filter picture is still in use", say(sinceFiltered = null, noFreePicture = true))
        assertEquals("not drawing", say(sinceFiltered = null))
    }
}

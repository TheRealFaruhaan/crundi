package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import mv.obitech.crundi.ui.shell.iconContentType
import mv.obitech.crundi.ui.shell.iconSourceWords
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** A project's own icon (2.6) against a server in memory: what goes up, what comes back, and the server's words. */
class ProjectIconApiTest {
    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3)

    @Test fun uploadSendsTheBytesAsTheyAreAndReadsTheNewAddress() = runBlocking {
        val t = FakeTransport().on("PUT /api/project-icon/own", """{"ok":true,"icon":"/api/project-icon?project=atlas&v=oabc-1f-0123abcd","iconSource":"own"}""")
        val r = CrundiClient(t).projectIcons.upload("atlas", png, "image/png")
        assertEquals(IconResult("/api/project-icon?project=atlas&v=oabc-1f-0123abcd", "own"), r)
        val req = t.requests.last()
        assertEquals("PUT", req.method)
        assertEquals("atlas", req.query["project"])
        assertEquals("image/png", req.upload!!.contentType)
        assertEquals(png.size.toLong(), req.upload!!.length)
        assertArrayEquals(png, t.lastUpload)
        assertNull("raw bytes, never JSON", req.json)
    }

    @Test fun removeGivesWhatIsFoundOrTheLetters() = runBlocking {
        val t = FakeTransport().on("DELETE /api/project-icon/own", """{"ok":true,"icon":"/api/project-icon?project=atlas&v=lx3k2a-1f4","iconSource":"found"}""")
        val api = CrundiClient(t).projectIcons
        assertEquals(IconResult("/api/project-icon?project=atlas&v=lx3k2a-1f4", "found"), api.remove("atlas"))
        assertEquals("atlas", t.requests.last().query["project"])
        t.on("DELETE /api/project-icon/own", """{"ok":true,"icon":null,"iconSource":null}""")
        assertEquals(IconResult(null, null), api.remove("atlas"))
    }

    @Test fun theServersWordsComeBackAsTheyAre() = runBlocking {
        val t = FakeTransport().on("PUT /api/project-icon/own", """{"ok":false,"error":"The picture is over 2 MB"}""", status = 413)
        try {
            CrundiClient(t).projectIcons.upload("atlas", png, "image/png")
            fail("a 413 is an error")
        } catch (e: ApiException) {
            assertEquals(413, e.status)
            assertEquals("The picture is over 2 MB", e.message)
        }
        t.on("PUT /api/project-icon/own", """{"ok":false,"error":"Not a square picture (300 × 200)"}""", status = 400)
        try { CrundiClient(t).projectIcons.upload("atlas", png, "image/png"); fail() } catch (e: ApiException) { assertEquals("Not a square picture (300 × 200)", e.message) }
        // An unknown project is a 404 of the route's own: said as it is, not "not supported".
        t.on("PUT /api/project-icon/own", """{"ok":false,"error":"Unknown project"}""", status = 404)
        try { CrundiClient(t).projectIcons.upload("nope", png, "image/png"); fail() } catch (e: ApiException) { assertEquals("Unknown project", e.message) }
        t.on("DELETE /api/project-icon/own", """{"ok":false,"error":"Only the owner can change a project's icon"}""", status = 403)
        try { CrundiClient(t).projectIcons.remove("atlas"); fail() } catch (e: ApiException) { assertTrue(e.forbidden); assertEquals("Only the owner can change a project's icon", e.message) }
    }

    @Test fun anOlderServerIsNotSupported() = runBlocking {
        val t = FakeTransport().on("PUT /api/project-icon/own", """{"ok":false,"error":"Method not allowed"}""", status = 405)
        try { CrundiClient(t).projectIcons.upload("atlas", png, "image/png"); fail("405 is not supported") } catch (e: ProjectIconsUnsupported) {
            assertEquals("This server does not support your own icons", e.message)
        }
        // No route at all: the fake answers what the router does, 404 "Not found".
        try { CrundiClient(FakeTransport()).projectIcons.remove("atlas"); fail("a missing route is not supported") } catch (e: ProjectIconsUnsupported) { assertEquals(ProjectIconsUnsupported.WORDS, e.message) }
    }

    @Test fun theSheetSaysWhereThePictureComesFrom() {
        assertEquals("Your own", iconSourceWords("own", null, "/api/project-icon?project=atlas&v=oa-1-0123abcd"))
        assertEquals("Found in assets/icon_512x512.png", iconSourceWords("found", "assets/icon_512x512.png", "/api/project-icon?project=atlas&v=a-1"))
        // An older server sends the address and no source: what it found, where unknown.
        assertEquals("Found in the project folder", iconSourceWords(null, null, "/api/project-icon?project=atlas&v=a-1"))
        assertEquals("Letters", iconSourceWords(null, null, null))
    }

    @Test fun theTypeIsReadFromTheBytes() {
        assertEquals("image/png", iconContentType("application/octet-stream", png))
        assertEquals("image/jpeg", iconContentType(null, byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())))
        assertEquals("image/webp", iconContentType(null, "RIFF\u0000\u0000\u0000\u0000WEBPVP8 ".toByteArray()))
        assertEquals("image/x-icon", iconContentType("image/vnd.microsoft.icon", byteArrayOf(0, 0, 1, 0, 1, 0)))
        assertEquals("image/svg+xml", iconContentType("text/xml", """<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>""".toByteArray()))
    }
}

package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A server update that did not finish says why (the update-failure capability); older servers send no such field.
 * The reason is the server's whole sentence, shown as it is: "was not installed" and "is installed, but could not
 * restart" need opposite openings, so the app adds none of its own.
 */
class UpdateFailureTest {
    @Test fun aStoppedUpdateCarriesItsReason() = runBlocking {
        val t = FakeTransport().on("GET /api/update/status", """{"ok":true,"update":{"current":"1.21.8-dev.10","latest":"1.21.8-dev.11","available":true,"applying":false,
            "failure":{"version":"1.21.8-dev.11","reason":"The update to 1.21.8-dev.11 was not installed. The update stopped while installing: node-pty does not load","at":1792320000000}},"log":"","canRestart":true}""")
        val u = CrundiClient(t).system.update().update
        assertFalse("a stopped update is no longer running, so it can be tried again", u.applying)
        assertEquals("1.21.8-dev.11", u.failure?.version)
        assertEquals("The update to 1.21.8-dev.11 was not installed. The update stopped while installing: node-pty does not load", u.failure?.reason)
        assertEquals(1792320000000, u.failure?.at)
    }

    @Test fun anUpdateThatInstalledAndCouldNotRestartIsNotCalledNotInstalled() = runBlocking {
        val t = FakeTransport().on("GET /api/update/status", """{"ok":true,"update":{"current":"1.21.8-dev.12","latest":"1.21.8-dev.12","available":false,"applying":false,
            "failure":{"version":"1.21.8-dev.12","reason":"Version 1.21.8-dev.12 is installed, but Crundi could not restart itself. Restart it to finish the update.","at":1792320000000}},"log":""}""")
        val f = CrundiClient(t).system.update().update.failure!!
        assertEquals("Version 1.21.8-dev.12 is installed, but Crundi could not restart itself. Restart it to finish the update.", f.reason)
        // The screen shows the reason alone; a sentence of the app's own in front of it would contradict this one.
        val screen = java.io.File("src/main/java/mv/obitech/crundi/ui/operations/SettingsServer.kt").readText()
        assertTrue("the Updates page shows the server's sentence as it is", screen.contains("DsAlertLine(DsAlertTone.Bad, failed)"))
        assertFalse("and adds no \"was not installed\" of its own", screen.contains("was not installed"))
    }

    @Test fun anOlderServerOrACleanOneHasNone() = runBlocking {
        val old = CrundiClient(FakeTransport().on("GET /api/update/status", """{"ok":true,"update":{"current":"1.21.7","latest":"1.21.7"},"log":""}""")).system.update().update
        assertNull(old.failure)
        val clean = CrundiClient(FakeTransport().on("GET /api/update/status", """{"ok":true,"update":{"current":"1.21.8","latest":"1.21.8","failure":null},"log":""}""")).system.update().update
        assertNull(clean.failure)
    }
}

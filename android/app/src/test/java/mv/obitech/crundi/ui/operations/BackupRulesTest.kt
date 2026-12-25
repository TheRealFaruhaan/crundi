package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.api.BackupAttempt
import mv.obitech.crundi.api.BackupLast
import mv.obitech.crundi.api.BackupRunning
import mv.obitech.crundi.api.BackupStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

/** The Backup page's words and checks. */
class BackupRulesTest {
    @Test fun whatIsHappening() {
        assertEquals("uploading, 50%", BackupRules.phase(BackupRunning("uploading", done = 512.0, total = 1024.0)))
        assertEquals("gathering files", BackupRules.phase(BackupRunning("collecting")))
        assertEquals("working", BackupRules.phase(BackupRunning("something-new")))
        assertEquals(0.5f, BackupRules.progress(BackupRunning("uploading", done = 512.0, total = 1024.0))!!, 0.001f)
        assertNull("unpacking cannot be measured", BackupRules.progress(BackupRunning("unpacking", done = 1.0, total = 2.0)))
    }

    @Test fun whenInWords() {
        val z = ZoneId.of("Indian/Maldives")
        val now = ZonedDateTime.of(2026, 11, 6, 12, 0, 0, 0, z).toInstant().toEpochMilli()
        val at = { y: Int, m: Int, d: Int, h: Int -> ZonedDateTime.of(y, m, d, h, 0, 0, 0, z).toInstant().toEpochMilli() }
        assertEquals("03:00", SettingsWhen.at(at(2026, 11, 6, 3), now, z))
        assertEquals("7 Nov, 03:00", SettingsWhen.at(at(2026, 11, 7, 3), now, z))
        assertEquals("5 Dec 2025, 15:00", SettingsWhen.at(at(2025, 12, 5, 15), now, z))
        assertEquals("", SettingsWhen.at(0, now, z))
    }

    @Test fun whenTheNextOneIs() {
        assertEquals("Set up the storage and a passphrase below", BackupRules.next(BackupStatus(), 0))
        assertEquals("Off", BackupRules.next(BackupStatus(configured = true), 0))
        assertEquals("None yet", BackupRules.last(null, 0))
        assertTrue(BackupRules.last(BackupLast(false, at = 1, error = "No space"), 0).endsWith(": No space"))
    }

    @Test fun theFormIsCheckedBeforeItIsSent() {
        assertEquals(emptyMap<String, String>(), BackupRules.errors("", "", null, "14"))
        assertEquals(mapOf("again" to "The two are not the same"), BackupRules.errors("abcdefgh", "abcdefgx", "12", "14"))
        assertEquals(mapOf("hours" to "1 to 168"), BackupRules.errors("", "", "0", "14"))
        assertEquals(mapOf("keep" to "0 to 1000"), BackupRules.errors("", "", "12", ""))
    }

    @Test fun whatIsSaidWhenOneEnds() {
        val was = BackupStatus(running = BackupRunning("uploading", reason = "scheduled"))
        assertNull(backupSaid(null, was)); assertNull(backupSaid(was, was)); assertNull(backupSaid(BackupStatus(), BackupStatus(last = BackupLast(true))))
        assertEquals("Backup uploaded", backupSaid(was, BackupStatus(last = BackupLast(true))))
        assertEquals("Backup failed: No space", backupSaid(was, BackupStatus(last = BackupLast(false, error = "No space"))))
        val restoring = BackupStatus(running = BackupRunning("unpacking", reason = "restore"))
        assertNull(backupSaid(restoring, BackupStatus(last = BackupLast(true))))
        assertEquals("Restore failed: Wrong passphrase", backupSaid(restoring, BackupStatus(restoreAttempt = BackupAttempt(false, error = "Wrong passphrase"))))
    }
}

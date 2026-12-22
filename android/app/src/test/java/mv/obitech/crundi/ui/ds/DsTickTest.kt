package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.FixedClock
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.File

/** D10: every live timer reads one shared second tick; nothing ticks in pictures or once nothing live is drawn. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsTickTest {
    @get:Rule val compose = createComposeRule()

    @Test fun manyTimersAreOneTick() {
        var now = FixedClock.NOW
        var shown by mutableStateOf(true)
        compose.mainClock.autoAdvance = false
        compose.setContent {
            if (shown) Column {
                DsWorkTimer(FixedClock.NOW - 42_000, now = { now })
                DsWorkTimer(FixedClock.NOW - 5_000, now = { now })
                DsWorkTimer(FixedClock.NOW - 61_000, now = { now })
            }
        }
        compose.mainClock.advanceTimeByFrame()
        assertEquals("three readers, one of them drives", 3, DsTick.readers.size)
        now += 1_000
        compose.mainClock.advanceTimeBy(1_100)
        val t = compose.onAllNodesWithTag(DS_WORK_TIMER)
        t[0].assertTextEquals("0:43"); t[1].assertTextEquals("0:06"); t[2].assertTextEquals("1:02")
        // Gone from the screen: nobody reads the tick, so no loop is left running.
        compose.runOnUiThread { shown = false }
        androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
        compose.mainClock.advanceTimeByFrame()
        compose.mainClock.advanceTimeByFrame()
        assertEquals(0, DsTick.readers.size)
    }

    @Test fun stillInPictures() {
        var now = FixedClock.NOW
        compose.mainClock.autoAdvance = false
        compose.setContent { CompositionLocalProvider(LocalInspectionMode provides true) { DsWorkTimer(FixedClock.NOW - 7_000, now = { now }) } }
        compose.mainClock.advanceTimeByFrame()
        assertEquals("a picture does not join the tick", 0, DsTick.readers.size)
        now += 5_000
        compose.mainClock.advanceTimeBy(5_000)
        compose.onAllNodesWithTag(DS_WORK_TIMER)[0].assertTextEquals("0:07")
    }

    @Test fun noScreenRunsALoopOfItsOwn() {
        // The 1 s loops of before (FactoryCards' rememberRunNow, DsWorkTimer) read the shared tick now; DsTick.kt holds the only one.
        val root = listOf("src/main/java/mv/obitech/crundi", "app/src/main/java/mv/obitech/crundi").map(::File).first { it.isDirectory }
        val files = listOf("ui/ds/DsChat.kt", "ui/planning/FactoryCards.kt").map { File(root, it).readText().replace("\r\n", "\n") }
        for (f in files) assertEquals(false, f.contains("while (true)"))
    }
}

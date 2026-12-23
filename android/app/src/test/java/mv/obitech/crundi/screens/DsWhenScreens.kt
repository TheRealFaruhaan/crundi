package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import java.time.LocalDate
import mv.obitech.crundi.ui.chats.ComposerInfo
import mv.obitech.crundi.ui.chats.ComposerMenu
import mv.obitech.crundi.ui.chats.ComposerMenuPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsWhenBody
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.DsWhenPanel
import mv.obitech.crundi.ui.ds.DsWhenState
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test
import org.robolectric.annotation.Config

/** The date and time picker (ui/ds/DsWhen.kt, build spec 7c 1.4), and Send later's use of it. Filed under ds/. */
class DsWhenScreens : ScreenshotTest() {
    private val today = LocalDate.of(2026, 12, 15)
    private fun state(kind: DsWhenKind, value: String = "", min: String = "", max: String = "") = DsWhenState(kind, value, min, max, today, first = 1)
    private fun page(name: String, content: @Composable () -> Unit) = shoot(name) { DsTheme { Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { content() } } }

    @Composable private fun Sheet(title: String, st: DsWhenState, optional: Boolean = false) =
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { DsSheetSurface(title = title) { DsWhenBody(st, {}, optional, phone = true) } }

    @Test fun fields() = page("ds-when-fields") {
        Column(Modifier.padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Text("A day, a time, both", style = DsType.Meta)
            DsWhenField("2026-12-24", {}, DsWhenKind.Date, "Date", Modifier.fillMaxWidth())
            DsWhenField("09:00", {}, DsWhenKind.Time, "Time", Modifier.fillMaxWidth())
            DsWhenField("2026-12-31T18:07", {}, DsWhenKind.DateTime, "Expires", Modifier.fillMaxWidth())
            Text("Not set, small, off", style = DsType.Meta)
            DsWhenField("", {}, DsWhenKind.DateTime, "Expires", Modifier.fillMaxWidth(), optional = true)
            DsWhenField("2026-12-24", {}, DsWhenKind.Date, "Date", Modifier.fillMaxWidth(), small = true)
            DsWhenField("09:00", {}, DsWhenKind.Time, "Time", Modifier.fillMaxWidth(), enabled = false)
        }
    }

    @Test fun dateSheet() = page("ds-when-date-sheet") { Sheet("Starts on", state(DsWhenKind.Date, "2026-12-24", min = "2026-12-10"), optional = true) }

    @Test fun timeSheet() = page("ds-when-time-sheet") { Sheet("Every night at", state(DsWhenKind.Time, "18:07")) }

    @Test fun bothSheet() = page("ds-when-datetime-sheet") { Sheet("Expires", state(DsWhenKind.DateTime, "2026-12-24T09:00"), optional = true) }

    @Test @Config(qualifiers = "+w1280dp-h800dp-land") fun popovers() = page("ds-when-popovers") {
        Row(Modifier.padding(DsDimens.S6), horizontalArrangement = Arrangement.spacedBy(DsDimens.S6)) {
            DsWhenPanel(state(DsWhenKind.Date, "2026-12-24", max = "2026-12-28"), {}, "Date")
            DsWhenPanel(state(DsWhenKind.Time, "09:00").apply { type("9:75"); settle() }, {}, "Time")
            DsWhenPanel(state(DsWhenKind.DateTime, "2026-12-24T09:00"), {}, "Expires", optional = true)
        }
    }

    @Composable private fun Pick(phone: Boolean) = DsTheme {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S2), contentAlignment = Alignment.BottomCenter) {
            ComposerMenuPanel(ComposerMenu.SendLaterPick, ComposerInfo(), phone, now = FixedClock.NOW)
        }
    }
    @Test fun sendLaterPick() = shoot("chat3-sendlater-pick") { Pick(phone = true) }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun sendLaterPickTablet() = shoot("chat3-sendlater-pick-tablet") { Pick(phone = false) }
}

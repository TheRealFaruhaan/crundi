package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNoMatch
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageWidth
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsWhenWidth
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test
import org.robolectric.annotation.Config

/** The page frame of redesign phase 7c (ui/ds/DsPage.kt, build spec 7c 1.1 and 1.2), a picture of each part, filed under ds/. */
class DsPageScreens : ScreenshotTest() {
    private fun page(name: String, content: @Composable () -> Unit) = shoot(name) { DsTheme { Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { content() } } }

    /** Samples one under another, each with its words over it. */
    private fun parts(name: String, content: @Composable ColumnScope.() -> Unit) = page(name) {
        Column(Modifier.fillMaxSize().padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3), content = content)
    }

    @Composable private fun Said(text: String) = Text(text, style = DsType.Meta)

    @Composable private fun Settings() {
        DsPage(width = DsPageWidth.Form, foot = { DsButton("Cancel", {}); DsButton("Save", {}, variant = DsButtonVariant.Primary) }) {
            DsAlertLine(DsAlertTone.Info, "1.22.1 is available", actionLabel = "Update", onAction = {})
            Column {
                DsSectionHead("Voice")
                DsListCard(null, Modifier.fillMaxWidth()) {
                    DsSettingRow("Voice", control = { DsSelectField("Ryan", {}, Modifier.fillMaxWidth()) })
                    DsSettingSwitch("Close the screen by itself", true, {}, desc = "After Cru has answered and nothing more is said")
                    DsSettingRow("Kid mode", value = "Uses your PIN", onClick = {})
                }
            }
            Column {
                DsSectionHead("Server")
                DsListCard(null, Modifier.fillMaxWidth()) {
                    DsSettingRow("Projects folder", stack = true, control = { DsSmallField("/home/crundi/projects", {}, Modifier.fillMaxWidth(), mono = true, height = 40.dp) })
                    DsKeyValue("Version", "1.22.0")
                    DsKeyValue("Address", "https://dev.faruhaan.com", copy = true)
                }
            }
        }
    }

    @Test fun pageOnThePhone() = page("ds-page-phone") { Column { DsPageBar("Voice assistant", onBack = {}) { DsIconButton("more", "More", {}, phone = true) }; Settings() } }

    @Test @Config(qualifiers = "+w1280dp-h800dp-land") fun pageWide() = page("ds-page-wide") {
        Column {
            DsPageBar("Services", search = DsSearch(), searchHint = "Search services", left = { DsSegmented(listOf("This project", "All projects"), 0, {}) }) {
                DsIconButton("refresh", "Refresh", {})
                DsButton("Add", {}, small = true, variant = DsButtonVariant.Primary, icon = "plus")
            }
            Settings()
        }
    }

    @Composable private fun Pages(open: String?) {
        val rows = listOf("Updates" to "server", "Backup and restore" to "backup", "New chats" to "chats", "Skills" to "skills", "Sign-in" to "signin")
        DsTwoPane(
            open, {},
            list = { both ->
                DsListPage(inColumns = both) { items(rows.size) { i -> val (n, id) = rows[i]; DsListRow(n, sub = if (id == "server") "1.22.1 is available" else null, lead = { DsStatusDot(if (i == 0) DsDotKind.Warn else DsDotKind.Idle) }, selected = both && id == open, divider = true, onClick = {}) } }
            },
        ) { _, both ->
            Column {
                DsPageBar("Backup and restore", onBack = if (both) null else ({}), left = if (both) ({ Text("Last one 3 h ago", style = DsType.Meta) }) else null)
                DsPage(width = DsPageWidth.Form) { DsListCard(null, Modifier.fillMaxWidth()) { DsSettingSwitch("Every night", true, {}); DsSettingRow("Keep", value = "14 backups", onClick = {}) } }
            }
        }
    }

    @Test @Config(qualifiers = "+w1280dp-h800dp-land") fun twoPane() = page("ds-page-two-pane") { Pages("backup") }

    @Test fun twoPaneListOnThePhone() = page("ds-page-two-pane-list") { Column { DsPageBar("Settings", search = DsSearch("s", open = true), searchHint = "Search settings"); Pages(null) } }

    @Test fun settingRows() = parts("ds-page-setting-rows") {
        DsListCard(null, Modifier.fillMaxWidth()) {
            DsSettingSwitch("On", true, {})
            DsSettingSwitch("Off, with a line under it", false, {}, desc = "Only when the label does not say enough, and it wraps on a phone")
            DsSettingRow("Opens a page", value = "Not set", onClick = {})
            DsSettingRow("A long value is cut before its label is", value = "/home/crundi/projects/crundi/data/backups", onClick = {})
            DsSettingRow("A select", control = { DsSelectField("After 5 minutes", {}, Modifier.fillMaxWidth()) })
            DsSettingRow("A date", controlW = dsWhenWidth(DsWhenKind.Date), control = { DsWhenField("2026-12-24", {}, DsWhenKind.Date, "A date", Modifier.fillMaxWidth()) })
            DsSettingRow("A time", controlW = dsWhenWidth(DsWhenKind.Time), control = { DsWhenField("03:00", {}, DsWhenKind.Time, "A time", Modifier.fillMaxWidth()) })
            DsSettingRow("A button", control = { DsButton("Check", {}, small = true) })
            DsSettingRow("Not now", desc = "Kid mode is running", enabled = false, control = { DsButton("Change", {}, small = true) })
            DsSettingSwitch("A switch that cannot be used", true, {}, enabled = false)
            DsSettingRow("Under the words", stack = true, error = "This folder does not exist", control = { DsSmallField("/srv/nowhere", {}, Modifier.fillMaxWidth(), mono = true, error = "This folder does not exist", height = 40.dp) })
        }
    }

    @Test fun search() = parts("ds-page-search") {
        Said("Empty, 28"); DsSearchField("", {}, Modifier.fillMaxWidth(), placeholder = "Search pages")
        Said("With a way to clear it"); DsSearchField("release", {}, Modifier.fillMaxWidth())
        Said("The row under the bar, open: 48 with a field of 32")
        DsPageBar("Notes", search = DsSearch("release", open = true)) { DsIconButton("plus", "New page", {}, phone = true) }
        Said("The phone's bar, closed")
        DsPageBar("Notes", search = DsSearch()) { DsIconButton("plus", "New page", {}, phone = true) }
        Box(Modifier.height(140.dp)) { DsNoMatch("release") }
    }

    @Test fun output() = parts("ds-page-output") {
        Said("Follows its end; stderr in --bad; at most 320 high")
        DsOutputBox((1..40).map { DsOutLine(if (it == 38) "Error: listen EADDRINUSE: address already in use 127.0.0.1:4700" else "10:22:${"%02d".format(it)} GET /api/services 200 in ${it * 3} ms", bad = it == 38) })
        Said("Short"); DsOutputBox("added 214 packages in 9s\n")
        Said("Nothing yet"); DsOutputBox("", empty = "No output yet")
    }

    @Test fun keyValues() = parts("ds-page-key-value") {
        DsListCard(null, Modifier.fillMaxWidth()) {
            DsKeyValue("Status", "Running", mono = false)
            DsKeyValue("Address", "https://dev.faruhaan.com", copy = true)
            DsKeyValue("Data folder", "/home/crundi/.local/share/crundi/projects/dev-faruhaan-com", copy = true)
            DsKeyValue("Up since", "12 Dec, 22:35")
        }
        DsListCard("This server", Modifier.fillMaxWidth()) { DsKeyValue("Host", "dev"); DsKeyValue("System", "Ubuntu 24.04") }
    }

    @Test fun hiddenField() = parts("ds-page-hidden-field") {
        Said("A PIN"); DsSecretField("123456", {}, Modifier.fillMaxWidth(), eye = true)
        Said("Empty"); DsSecretField("", {}, Modifier.fillMaxWidth(), eye = true, passphrase = true, placeholder = "Passphrase")
        Said("Several lines, hidden"); DsSecretField("-----BEGIN KEY-----\nMC4CAQAwBQYDK2VwBCIEIA\n-----END KEY-----", {}, Modifier.fillMaxWidth(), eye = true, lines = true, passphrase = true)
        Said("Wrong, and with no eye"); DsSecretField("1234", {}, Modifier.fillMaxWidth(), error = "Wrong PIN")
    }

    @Test fun states() = parts("ds-page-states") {
        Said("Nothing here")
        DsEmpty("No services yet", icon = "server", body = "A dev server or a worker that should keep running", action = "Add", onAction = {}, fill = false)
        Said("Loading (after 200 ms)"); DsLoading(fill = false)
        Said("Failed"); DsFailed("The server did not answer", {})
        Said("An older server"); DsEmpty("This server does not support storage reports", icon = "hard-drive", fill = false)
    }

    @Test fun alerts() = parts("ds-page-alerts") {
        DsAlertLine(DsAlertTone.Bad, "The backup did not finish: the storage is full", actionLabel = "Retry", onAction = {})
        DsAlertLine(DsAlertTone.Warn, "Port 4700 is taken by another program")
        DsAlertLine(DsAlertTone.Info, "1.22.1 is available", actionLabel = "Update", onAction = {})
        DsAlertLine(DsAlertTone.Done, "Backed up 14 projects, 2.1 GB")
    }
}

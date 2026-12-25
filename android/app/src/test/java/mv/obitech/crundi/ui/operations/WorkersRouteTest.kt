package mv.obitech.crundi.ui.operations

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellSource
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F75 (F25's route): on a wide screen the Workers route itself shows the first PC when none was chosen, and asks for
 * that PC's jobs, so its Jobs load at once instead of saying "Loading…" until the PC is tapped.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class WorkersRouteTest {
    @get:Rule val compose = createComposeRule()

    private fun server(): FakeTransport = FakeApi.transport().also { t ->
        t.on("GET /api/workers", """{"ok":true,"workers":[{"id":"pc-a","name":"Desk","online":true},{"id":"pc-b","name":"Laptop","online":true}],"codes":[]}""")
        t.on("POST /api/workers") { r ->
            val body = r.json?.jsonObject
            val action = (body?.get("action") as? JsonPrimitive)?.content
            val id = (body?.get("id") as? JsonPrimitive)?.content
            when (action) {
                "jobs" -> ApiResponse(200, """{"ok":true,"jobs":[{"job":"j-$id","command":"cargo build --release on $id","state":"done","durationMs":1000}]}""")
                else -> ApiResponse(200, """{"ok":true}""")
            }
        }
    }

    private fun open(t: FakeTransport) {
        val services = object : AppServices {
            override val shell: ShellSource = StaticShellSource(FakeServices.shellData.copy(capabilities = setOf("workers")))
            override val api: CrundiClient = CrundiClient(t)
        }
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides services) { WorkersRoute() } } }
    }

    private fun jobsAskedFor(t: FakeTransport): List<String> = t.requests.filter { it.method == "POST" && it.path == "/api/workers" }.mapNotNull { r ->
        val b = r.json?.jsonObject ?: return@mapNotNull null
        if ((b["action"] as? JsonPrimitive)?.content == "jobs") (b["id"] as? JsonPrimitive)?.content else null
    }

    private fun there(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Config(qualifiers = "w1280dp-h800dp")
    @Test fun wideTheFirstPcIsShownAndItsJobsLoadWithoutATap() {
        val t = server()
        open(t)
        compose.waitUntil(5000) { "pc-a" in jobsAskedFor(t) }
        compose.waitUntil(5000) { there("cargo build --release on pc-a") }
        assertTrue("the first PC's jobs were asked for", "pc-a" in jobsAskedFor(t))
        assertFalse("not the other PC's", "pc-b" in jobsAskedFor(t))
    }

    @Config(qualifiers = "w390dp-h844dp")
    @Test fun onThePhoneNoPcsJobsAreAskedForUntilOneIsOpened() {
        val t = server()
        open(t)
        compose.waitUntil(5000) { there("Desk") }
        compose.waitForIdle()
        assertTrue("no jobs asked for with no PC open", jobsAskedFor(t).isEmpty())
    }
}

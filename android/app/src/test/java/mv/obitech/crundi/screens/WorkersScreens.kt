package mv.obitech.crundi.screens

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.WorkerCode
import mv.obitech.crundi.api.model.WorkerJob
import mv.obitech.crundi.api.model.WorkerStorage
import mv.obitech.crundi.api.model.WorkersOverview
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.StorageAsk
import mv.obitech.crundi.ui.operations.StorageAskKind
import mv.obitech.crundi.ui.operations.WorkersEvents
import mv.obitech.crundi.ui.operations.WorkersScreen
import mv.obitech.crundi.ui.operations.WorkersUi
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Workers tab (spec 7c 3.9; docs/design-system.md, Patterns, Workers) on the example both clients read:
 * scripts/fixtures/workers-storage-ui.json. The phone one screen at a time, and from 900 the list beside the PC.
 */
class WorkersScreens : ScreenshotTest() {
    private val fx: JsonObject by lazy {
        CrundiJson.parseToJsonElement(javaClass.classLoader!!.getResource("workers-storage-ui.json")!!.readText().replace("\r\n", "\n")).jsonObject
    }
    private val now get() = fx["now"]!!.jsonPrimitive.long
    private val list get() = CrundiJson.decodeFromJsonElement(WorkersOverview.serializer(), fx["list"]!!)
    private val storage: Map<String, WorkerStorage>
        get() = fx["storage"]!!.jsonObject.mapValues { CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), it.value) }
    private fun state(name: String) = CrundiJson.decodeFromJsonElement(WorkerStorage.serializer(), fx["states"]!!.jsonObject[name]!!)
    private val caps = setOf("workers", "worker-storage")
    private val jobs = listOf(
        WorkerJob(job = "j2", project = "crundi", command = "cargo build --release", state = "running", running = true, phase = "running", branch = "dev", commit = "1a2b3c4d", createdAt = kotlinx.serialization.json.JsonPrimitive(1798026600000L)),
        WorkerJob(job = "j1", project = "crundi", command = "npm run build:win", state = "done", durationMs = 185_000, branch = "dev", commit = "9f8e7d6c", createdAt = kotlinx.serialization.json.JsonPrimitive(1798016400000L)),
    )
    private fun ui(store: Map<String, WorkerStorage> = storage) = WorkersUi(Load.Ready(list), caps = caps, now = now, clock = now, storage = store, server = "https://crundi.example.com", jobs = jobs)

    @Test fun list() = shoot("workers-list") { WorkersScreen(ui(), null) }

    @Test fun adding() = shoot("workers-add") {
        WorkersScreen(ui().copy(adding = WorkerCode("R4T8-WQ2Z", kotlinx.serialization.json.JsonPrimitive(now + 8 * 60_000))), null)
    }

    @Test @Config(qualifiers = "+w412dp-h3400dp") fun pcPage() = shoot("workers-pc") { WorkersScreen(ui(), "w-studio") }

    @Test @Config(qualifiers = "+w1280dp-h2600dp") fun wide() = shoot("workers-wide") { WorkersScreen(ui(), "w-studio") }

    @Test @Config(qualifiers = "+w412dp-h1600dp") fun offline() = shoot("workers-pc-offline") { WorkersScreen(ui(), "w-laptop") }

    @Test @Config(qualifiers = "+w412dp-h1400dp") fun needsUpdate() = shoot("workers-pc-needs-update") { WorkersScreen(ui(), "w-build") }

    @Test @Config(qualifiers = "+w412dp-h1400dp") fun revoked() = shoot("workers-pc-revoked") { WorkersScreen(ui(), "w-old") }

    @Test @Config(qualifiers = "+w412dp-h2000dp") fun cleaning() = shoot("workers-cleaning") {
        WorkersScreen(ui(storage + ("w-studio" to state("studio-cleaning"))), "w-studio")
    }

    @Test @Config(qualifiers = "+w412dp-h2000dp") fun cleaned() = shoot("workers-cleaned") {
        WorkersScreen(ui(storage + ("w-studio" to state("studio-cleaned"))), "w-studio")
    }

    @Test @Config(qualifiers = "+w412dp-h3400dp") fun chosen() = shoot("workers-chosen") {
        WorkersScreen(ui().copy(chosen = mapOf("w-studio" to setOf("chat:a1f3c2d4e5b6a7c8", "chat:a3c4d5e6f7a8b9c0"))), "w-studio")
    }

    @Test fun removeAsk() = shoot("workers-remove-ask") {
        DsTheme {
            val w = list.workers.first { it.id == "w-studio" }
            StorageAsk(w, storage.getValue("w-studio").report!!, StorageAskKind.Remove(listOf("chat:a1f3c2d4e5b6a7c8", "chat:a3c4d5e6f7a8b9c0", "chat:a4d5e6f7a8b9c0d1", "clone:crundi")), now, WorkersEvents()) {}
        }
    }

    /** One copy that holds work: its folder's name is typed to remove it (F42); the phone and the wide dialog. */
    @Test fun removeOneAsk() = shoot("workers-remove-one-ask") { RemoveOne() }
    @Test @Config(qualifiers = "+w1280dp-h800dp") fun removeOneAskWide() = shoot("workers-remove-one-ask-wide") { RemoveOne() }

    @androidx.compose.runtime.Composable
    private fun RemoveOne() = DsTheme {
        val w = list.workers.first { it.id == "w-studio" }
        StorageAsk(w, storage.getValue("w-studio").report!!, StorageAskKind.Remove(listOf("chat:a3c4d5e6f7a8b9c0")), now, WorkersEvents()) {}
    }

    @Test fun freeAsk() = shoot("workers-free-ask") {
        DsTheme {
            val w = list.workers.first { it.id == "w-studio" }
            StorageAsk(w, storage.getValue("w-studio").report!!, StorageAskKind.Free, now, WorkersEvents()) {}
        }
    }

    @Test fun failed() = shoot("workers-failed") { WorkersScreen(WorkersUi(Load.Failed("Could not reach the server."), now = now), null) }
}

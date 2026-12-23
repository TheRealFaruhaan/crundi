package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

/** Spec 7c, 3.4: Make global reads how many project files the widget still reads (POST /api/widgets/scope's inPlace). */
class WidgetScopeApiTest {
    @Test fun theInPlaceFilesAreCounted() = runBlocking {
        val t = FakeTransport().on(
            "POST /api/widgets/scope",
            """{"ok":true,"widget":{"id":"w1","project":"_global","title":"Orders"},"global":true,"left":"","inPlace":[{"source":"orders.csv","path":"data/orders.csv"},{"source":"x.json","path":"x.json"}]}""",
        )
        val r = CrundiClient(t).widgets.setGlobal("crundi", "w1", true)
        assertEquals("w1", r.widget.id)
        assertEquals(2, r.inPlace)
    }

    /** An older server sends no inPlace: none is said. */
    @Test fun anOlderServerSaysNone() = runBlocking {
        val t = FakeTransport().on("POST /api/widgets/scope", """{"ok":true,"widget":{"id":"w1","title":"Orders"}}""")
        assertEquals(0, CrundiClient(t).widgets.setGlobal("crundi", "w1", false).inPlace)
    }
}

package mv.obitech.crundi.ui.planning

import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunHistoryItem
import mv.obitech.crundi.screens.FakeApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The replay says of each department what the web says, at every step of runs driven at random through the real engine
 * (factory-replay.json, android/tools/replay-walks.mjs): departments in departments, a Finish that leads on and is
 * sent back, a Director without branches, steps, a question and a wait before the manager, escalations (UAT F266).
 */
class FactoryReplayTest {
    @Test fun everyDepartmentReadsAsOnTheWeb() {
        val wrong = LinkedHashMap<String, Int>()
        var all = 0
        for (c in FakeApi.json("factory-replay")["cases"]!!.jsonArray.map { it.jsonObject }) {
            val f = CrundiJson.decodeFromJsonElement<Factory>(c["factory"]!!)
            val deps = c["departments"]!!.jsonArray.map { it.jsonPrimitive.content }
            c["runs"]!!.jsonArray.forEachIndexed { k, run ->
                val history = CrundiJson.decodeFromJsonElement<List<RunHistoryItem>>(run.jsonObject["history"]!!)
                val r = FactoryRun("r", "p", f.id, f.name, status = "finished", history = history, snapshot = f)
                for (p in run.jsonObject["points"]!!.jsonArray.map { it.jsonArray }) {
                    val n = p[0].jsonPrimitive.int
                    val v = RunView(replayRun(r, n))
                    deps.forEachIndexed { i, id ->
                        all++
                        val web = p[i + 1].jsonPrimitive.content
                        val here = v.deptLine(id)?.text.orEmpty()
                        if (web != here) wrong.merge("${c["name"]!!.jsonPrimitive.content}, run $k, line $n, $id: the web says \"$web\", here \"$here\"", 1, Int::plus)
                    }
                }
            }
        }
        assertTrue("$all", all > 1000)
        assertEquals("${wrong.size} of $all differ:\n" + wrong.keys.take(40).joinToString("\n"), 0, wrong.size)
    }
}

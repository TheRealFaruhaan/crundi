package mv.obitech.crundi.ui.widgets.native

import java.io.File
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume
import org.junit.Test

/**
 * The renderer's words and sounds against the web's renderer (app/vendor/crundi-native-widgets.js), read from its
 * source: the SOUNDS table note for note, the CHECK table entry by entry, every other word in NativeWords as the
 * web writes it, and no word in the renderer's sources that is neither the web's nor an Android-only one. Outside
 * the repository the web file is not there and these skip, saying so.
 */
class NativeWordsTest {
    private val webFile = File("../../app/vendor/crundi-native-widgets.js")

    private fun web(): String {
        Assume.assumeTrue("SKIPPED: ${webFile.absolutePath} is not here (tests run outside the repository), so the web's words and sounds are not compared", webFile.exists())
        return webFile.readText().replace("\r\n", "\n")
    }

    /** The body of `const <name> = { … };` in the web file. */
    private fun block(src: String, name: String): String {
        val start = src.indexOf("const $name = {")
        assertTrue("the web file has no $name table", start >= 0)
        var depth = 0
        var i = src.indexOf('{', start)
        val from = i + 1
        while (i < src.length) {
            when (src[i]) { '{' -> depth++; '}' -> { depth--; if (depth == 0) return src.substring(from, i) } }
            i++
        }
        error("$name is not closed")
    }

    // ─── Sounds ───

    @Test fun theBuiltInSoundsAreTheWebsNoteForNote() {
        val body = block(web(), "SOUNDS")
        val sounds = Regex("""(\w+):\s*\[(.*?)\]\s*,?\s*\n""").findAll(body).associate { m ->
            m.groupValues[1] to Regex("""\[\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*'(\w+)'\s*]""").findAll(m.groupValues[2]).map { n ->
                NativeSound.Note(n.groupValues[1].toDouble(), n.groupValues[2].toDouble(), n.groupValues[3].toDouble(), n.groupValues[4])
            }.toList()
        }
        assertEquals(setOf("chime", "success", "warning", "error", "tick"), sounds.keys)
        assertEquals(sounds, NativeSound.SOUNDS)
    }

    @Test fun theEnvelopeIsTheWebsGainRamps() {
        val src = web()
        // The player's ramps, as written there: 0.0001 at the start, 0.25 10 ms later, 0.0001 at the note's end, stopped 20 ms after.
        assertTrue(src.contains("g.gain.setValueAtTime(0.0001, t0 + at)"))
        assertTrue(src.contains("g.gain.exponentialRampToValueAtTime(0.25, t0 + at + 0.01)"))
        assertTrue(src.contains("g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)"))
        assertTrue(src.contains("osc.stop(t0 + at + len + 0.02)"))
        assertEquals(0.0001, NativeSound.FLOOR, 0.0); assertEquals(0.25, NativeSound.PEAK, 0.0)
        assertEquals(0.01, NativeSound.ATTACK, 0.0); assertEquals(0.02, NativeSound.TAIL, 0.0)
        assertEquals(0.0001, NativeSound.gain(0.0, 0.35), 1e-12)
        assertEquals(0.25, NativeSound.gain(0.01, 0.35), 1e-12)
        assertEquals(0.0001, NativeSound.gain(0.35, 0.35), 1e-12)
        assertEquals(0.0, NativeSound.gain(0.4, 0.35), 0.0)
        // Exponential: halfway through the fall the gain is the geometric mean of its ends.
        assertEquals(kotlin.math.sqrt(0.25 * 0.0001), NativeSound.gain(0.01 + 0.17, 0.35), 1e-9)
    }

    @Test fun theSoundsAreMadeFromTheTable() {
        val chime = NativeSound.pcm("chime")
        // The chime's last note starts at 0.12 and lasts 0.5, then 20 ms at the floor.
        assertEquals(((0.12 + 0.5 + 0.02) * NativeSound.RATE).toInt() + 1, chime.size)
        val peak = chime.maxOf { abs(it.toInt()) } / Short.MAX_VALUE.toDouble()
        assertTrue("two notes at 0.25 at most: $peak", peak in 0.2..0.5)
        // Waves at one: a square or triangle peaks where a sine would.
        for (w in listOf("sine", "triangle", "square")) {
            val tick = (0 until 2048).maxOf { abs(NativeSound.wave(w, it / 2048.0, 440.0)) }
            assertTrue("$w peaks at $tick", tick > 0.9)
        }
        assertEquals(0, NativeSound.pcm("nothing").size)
    }

    // ─── Words: the CHECK table ───

    /** An object body's entries, split on its commas outside quotes and brackets. */
    private fun topLevel(body: String): List<String> {
        val out = mutableListOf<String>()
        var depth = 0; var quote = false; val cur = StringBuilder()
        for (ch in body) {
            when {
                ch == '\'' -> quote = !quote
                !quote && (ch == '(' || ch == '[' || ch == '{') -> depth++
                !quote && (ch == ')' || ch == ']' || ch == '}') -> depth--
            }
            if (ch == ',' && !quote && depth == 0) { out += cur.toString(); cur.clear() } else cur.append(ch)
        }
        out += cur.toString()
        return out.map { it.trim() }.filter { it.isNotEmpty() }
    }

    /** A JS arrow body such as `'Enter a number from ' + a + ' to ' + b`, with its parameters set. */
    private fun evalJs(expr: String, args: Map<String, String>): String =
        expr.split(Regex("""\s\+\s""")).joinToString("") { part ->
            val p = part.trim()
            if (p.startsWith("'")) p.removeSurrounding("'") else args[p] ?: error("unknown name $p in $expr")
        }

    @Test fun everyCheckAndSaveWordIsTheWebsCheckTable() {
        // Its comment lines are notes, not entries.
        val body = block(web(), "CHECK").lines().filterNot { it.trim().startsWith("//") }.joinToString("\n")
        val entries = topLevel(body).associate { it.substringBefore(':').trim() to it.substringAfter(':').trim() }
        val mine: Map<String, (Map<String, String>) -> String> = mapOf(
            "fill" to { _ -> NativeWords.FILL }, "choose" to { _ -> NativeWords.CHOOSE }, "add" to { _ -> NativeWords.ADD },
            "number" to { _ -> NativeWords.NUMBER },
            "range" to { a -> NativeWords.range(a["a"]!!, a["b"]!!) }, "least" to { a -> NativeWords.least(a["a"]!!) }, "most" to { a -> NativeWords.most(a["b"]!!) },
            "min" to { a -> NativeWords.min(a["n"]!!.toInt()) }, "max" to { a -> NativeWords.max(a["n"]!!.toInt()) },
            "email" to { _ -> NativeWords.EMAIL }, "url" to { _ -> NativeWords.URL }, "pattern" to { _ -> NativeWords.PATTERN },
            "saving" to { _ -> NativeWords.SAVING }, "saved" to { _ -> NativeWords.SAVED },
            "notSaved" to { a -> NativeWords.notSaved(a["r"]!!) }, "upload" to { a -> NativeWords.upload(a["n"]!!, a["r"]!!) },
        )
        assertEquals("the web's CHECK keys", mine.keys, entries.keys)
        val args = mapOf("a" to "3", "b" to "9", "n" to "12", "r" to "the server cannot be reached")
        for ((k, js) in entries) {
            if (k == "upload") {
                // The shell's own upload line (CrundiDS.uploadError; Android: UploadWords, held to upload-error.json).
                assertTrue(js, js.contains("window.CrundiDS.uploadError(n, r)"))
                assertEquals("Could not upload notes.pdf: the server cannot be reached. Check the connection and try again", NativeWords.upload("notes.pdf", "the server cannot be reached"))
                assertEquals("Could not upload notes.pdf: it is larger than 20 MB", NativeWords.upload("notes.pdf", "it is larger than 20 MB"))
                assertEquals("Could not upload notes.pdf: the server cannot be reached. Check the connection and try again", NativeWords.upload("notes.pdf", "Failed to fetch"))
                assertEquals("Could not upload notes.pdf: the server cannot be reached. Check the connection and try again", NativeWords.upload("notes.pdf", ""))
                assertEquals("Could not upload notes.pdf: no room left", NativeWords.upload("notes.pdf", "Error: No room left. Free some space."))
                continue
            }
            val want = if (js.startsWith("'")) js.removeSurrounding("'") else evalJs(js.substringAfter("=>").trim(), args)
            assertEquals(k, want, mine.getValue(k)(args))
        }
        // And the store and the inputs use them.
        assertEquals(NativeWords.SAVING, saveWords(SaveStatus.Saving)); assertEquals(NativeWords.SAVED, saveWords(SaveStatus.Saved))
        assertEquals("Not saved: x", saveFailedWords("x"))
    }

    // ─── Words: the rest ───

    @Test fun everyOtherWordIsWrittenAsTheWebWritesIt() {
        val src = web()
        fun lit(s: String) = assertTrue("the web file has no '$s'", src.contains("'$s'"))
        for (w in listOf(
            NativeWords.NOTHING_TO_DRAW, NativeWords.DID_NOT_WORK, NativeWords.ONLY_WEB_LINKS, NativeWords.NOT_A_KEY, NativeWords.OPEN, NativeWords.COPIED, NativeWords.RETRY,
            NativeWords.SAVE, NativeWords.UNREACHABLE, NativeWords.NOTHING, NativeWords.COPY, NativeWords.ENDED, NativeWords.PREVIOUS_MONTH, NativeWords.NEXT_MONTH,
            NativeWords.LESS, NativeWords.MORE, NativeWords.PLAY, NativeWords.PAUSE, NativeWords.POSITION, NativeWords.OTHER, NativeWords.CHOOSE_MENU,
            NativeWords.NOT_SET, NativeWords.CHOOSE_A_DATE, NativeWords.CHOOSE_A_TIME, NativeWords.TIME, NativeWords.TIME_RANGE, NativeWords.HOURS, NativeWords.MINUTES, NativeWords.DONE,
            NativeWords.CLEAR, NativeWords.CANCEL, NativeWords.COLOUR_HEX, NativeWords.FILE, NativeWords.CHOOSE_A_FILE, NativeWords.DRAWING_PAD, NativeWords.PEN,
            NativeWords.THIN, NativeWords.THICK, NativeWords.COLOUR, NativeWords.UNDO, NativeWords.TAKE_A_PHOTO, NativeWords.RECORD_A_VIDEO,
            NativeWords.THE_PHOTO, NativeWords.TAKE_THE_PHOTO, NativeWords.RECORD, NativeWords.STOP, NativeWords.RETAKE, NativeWords.USE,
            NativeWords.NO_CAMERA, NativeWords.NO_MICROPHONE, NativeWords.PREPARING, NativeWords.TOO_LARGE_TO_MAKE, NativeWords.NOTHING_TO_DOWNLOAD,
            NativeWords.NOTHING_SAVED_YET, NativeWords.NO_PICTURE, NativeWords.GONE, NativeWords.NOT_FETCHED,
        )) lit(w)
        for (d in NativeWords.WEEKDAYS.filter { it.isNotEmpty() }) lit(d)
        // The words made from pieces: each piece as the web writes it, and the whole as the web would make it.
        lit("This widget could not be drawn: "); assertEquals("This widget could not be drawn: x", NativeWords.notDrawn("x"))
        lit("Could not do that: "); assertEquals("Could not do that: x", NativeWords.failed("x"))
        assertTrue(src.contains("'Could not ' + (t.textContent || 'send').toLowerCase() + ': ' + r.error"))
        assertEquals("Could not save: x", NativeWords.formFailed("Save", "x")); assertEquals("Could not send: x", NativeWords.formFailed("", "x"))
        lit("this action is not known here: "); assertEquals("this action is not known here: undefined", NativeWords.unknownAction(null))
        assertTrue(src.contains("'\" is not a native component'")); assertEquals("\"x\" is not a native component", NativeWords.notAComponent("x"))
        lit("Show all "); assertEquals("Show all 7", NativeWords.showAll(7))
        // F215: each step's words as the web's stepWords writes them, and the line as runActions joins it.
        for (k in listOf("save", "emit", "prompt", "download", "copy", "link", null)) NativeWords.stepWords(k, null).toList().filter { it.isNotEmpty() }.forEach(::lit)
        lit("ran "); lit("run "); lit("ran the action"); lit("run the action")
        assertTrue(src.contains("stepsDone(done) + ', but could not ' + stepWords(a)[1] + ': ' + error"))
        assertTrue(src.contains("' and ' + done[done.length - 1]"))
        assertEquals("Saved and ran a, but could not tell Claude: x", NativeWords.stepFailed(listOf("saved", "ran a"), "tell Claude", "x"))
        assertTrue(src.contains("'and ' + rest + ' more'")); assertEquals("and 4 more", NativeWords.andMore(4))
        assertTrue(src.contains("sel.length + ' chosen'")); assertEquals("3 chosen", NativeWords.chosen(3))
        lit("Remove "); assertEquals("Remove a.png", NativeWords.remove("a.png"))
        assertTrue(src.contains("'it is larger than ' + (most % MB ? sizeText(most) : most / MB + ' MB')")); assertEquals("it is larger than 20 MB", NativeWords.tooLarge(20))
        assertTrue(src.contains("W.cap + ' could not start: '")); lit("The camera"); lit("The microphone")
        assertEquals("The camera could not start: x", NativeWords.cannotStart(true, "x"))
        lit("Camera access"); lit("Microphone access")
        // Blocked access: the web's words name the browser's site settings, Android's the app's Settings (its action), the
        // one difference, held here and kept in ANDROID_ONLY.
        assertTrue(src.contains("W.acc + ' is blocked. Allow it in the browser\\'s site settings, then try again.'"))
        assertEquals("Camera access is blocked. Allow it in Settings.", NativeWords.blocked(camera = true))
        assertEquals("Microphone access is blocked. Allow it in Settings.", NativeWords.blocked(camera = false))
        assertTrue(NativeWords.ANDROID_ONLY.containsKey(" is blocked. Allow it in Settings."))
        assertEquals("No camera was found.", NativeWords.NO_CAMERA); assertEquals("No microphone was found.", NativeWords.NO_MICROPHONE)
        // The web offers its picker in a refusal only for a page with no secure connection (never the app), so no
        // refusal on Android has one.
        assertTrue(src.contains("if (err && err.name === 'secure') return alertLine('warn', t + ' Choose ' + pickWhat + ' instead.'"))
        lit("Could not download "); assertEquals("Could not download a.csv: x", NativeWords.downloadFailed("a.csv", "x"))
        // The audio player's failure line and the busy word with no label: the web says them now, as Android does.
        lit("Could not play "); lit("the sound"); assertEquals("Could not play the sound: x", NativeWords.couldNotPlay("", "x"))
        assertEquals("Could not play Chime: x", NativeWords.couldNotPlay("Chime", "x"))
        lit("Working…"); assertEquals("Working…", busyLabel("  "))
        assertTrue(src.contains("'no table \"' + from.table + '\"'")); assertEquals("no table \"t\"", NativeWords.noTable("t"))
        assertTrue(src.contains("'no chart \"' + from.chart + '\"'")); assertEquals("no chart \"c\"", NativeWords.noChart("c"))
    }

    /**
     * No visible word in the renderer is written anywhere but NativeWords, apart from the Android-only ones (each
     * with its reason in NativeWords.ANDROID_ONLY) and what a screen reader hears that the web says with ARIA.
     */
    @Test fun noWordTheWebSaysIsKeptAsAndroidOnly() {
        val src = web()
        val both = NativeWords.ANDROID_ONLY.keys.filter { src.contains("'$it") }
        assertTrue("these Android-only words are on the web too, so they are not Android-only: $both", both.isEmpty())
    }

    @Test fun noRendererWordIsOutsideTheWebsOrTheAndroidOnlyList() {
        val src = web()
        val dir = File("src/main/java/mv/obitech/crundi/ui/widgets/native")
        Assume.assumeTrue("SKIPPED: ${dir.absolutePath} is not here", dir.isDirectory)
        // Spoken only: the web says these with aria-sort, aria-expanded and the row's own text.
        val spoken = setOf("Sort by ", "Collapse", "Expand", "Download ", "Share ")
        val android = NativeWords.ANDROID_ONLY.keys
        val wrong = mutableListOf<String>()
        for (f in dir.listFiles().orEmpty().filter { it.name.endsWith(".kt") && it.name != "NativeWords.kt" }) {
            f.readLines().forEachIndexed { i, line ->
                val code = line.replace("\\\"", "").substringBefore("//").trim()
                if (code.startsWith("*") || code.startsWith("/*") || code.startsWith("import ") || code.startsWith("@")) return@forEachIndexed
                for (m in Regex("\"([A-Z][a-z][^\"]*)\"").findAll(code)) {
                    val word = m.groupValues[1].substringBefore("$")
                    if (word.isBlank() || word in spoken || android.any { word.startsWith(it) || it.startsWith(word) }) continue
                    if (!src.contains("'$word'") && !src.contains("'$word")) wrong += "${f.name}:${i + 1}: \"$word\""
                }
            }
        }
        assertTrue("words not written as the web writes them:\n" + wrong.joinToString("\n"), wrong.isEmpty())
    }
}

package mv.obitech.crundi.ui

import android.graphics.Typeface
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.createFontFamilyResolver
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.nio.ByteBuffer
import java.security.MessageDigest

/**
 * Geist and Geist Mono are bundled with the app and nothing fetches a font:
 * the five files are there, each is the face and weight its name says, the
 * licence travels with them, and no resource or build file names a font
 * provider. Tests run in android/app, so paths are from there.
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class DsFontsTest {
    private val res = File("src/main/res")
    private val fonts = File(res, "font")

    /** File, family, weight, and its size in the release (v1.10.0), so a swapped or re-saved file is noticed. */
    private val bundled = listOf(
        Font("geist_regular.ttf", "Geist", 400, 126_048),
        Font("geist_medium.ttf", "Geist", 500, 127_660),
        Font("geist_semibold.ttf", "Geist", 600, 127_872),
        Font("geist_mono_regular.ttf", "Geist Mono", 400, 148_516),
        Font("geist_mono_medium.ttf", "Geist Mono", 500, 149_328),
    )

    private class Font(val file: String, val family: String, val weight: Int, val bytes: Long)

    @Test
    fun theFiveFilesAreBundledAndAreWhatTheirNamesSay() {
        assertTrue("run from android/app", res.isDirectory)
        for (f in bundled) {
            val file = File(fonts, f.file)
            assertTrue("${f.file} is missing", file.isFile)
            assertEquals("${f.file} size", f.bytes, file.length())
            val ttf = Ttf(file.readBytes())
            assertEquals("${f.file} is a TrueType file", 0x00010000, ttf.version)
            assertEquals("${f.file} family", f.family, ttf.family())
            assertEquals("${f.file} weight", f.weight, ttf.weightClass())
        }
        // Nothing else rides along in res/font.
        assertEquals(bundled.map { it.file }.toSet(), fonts.list().orEmpty().toSet())
    }

    @Test
    fun theLicenceTravelsWithTheApp() {
        val licence = File("src/main/assets/licenses/Geist-OFL.txt")
        assertTrue("the licence is missing", licence.isFile)
        // Line endings may differ on a Windows checkout: compare words, not bytes.
        val text = licence.readText().replace("\r\n", "\n")
        assertTrue(text.contains("SIL OPEN FONT LICENSE"))
        assertTrue(text.contains("Version 1.1"))
        assertTrue(text.contains("Geist"))
    }

    /**
     * What is bundled is written down beside the licence: the release, the
     * zip's SHA-256, and each file's own, which must be the files' real ones.
     */
    @Test
    fun theReleaseNoteNamesWhatIsBundled() {
        val note = File("src/main/assets/licenses/Geist-README.txt")
        assertTrue("the note is missing", note.isFile)
        val text = note.readText().replace("\r\n", "\n")
        assertTrue(text.contains("v1.10.0"))
        assertTrue(text.contains("d1d0044f445342e257e83689207d38c0ebb027906b37f353d31ffb773af13232"))
        for (f in bundled) {
            val sum = MessageDigest.getInstance("SHA-256").digest(File(fonts, f.file).readBytes()).joinToString("") { "%02x".format(it) }
            assertTrue("${f.file}: the note does not list $sum", Regex("(?m)^" + sum + "\\s+" + Regex.escape(f.file) + "\\s").containsMatchIn(text))
        }
    }

    /** No downloadable fonts, no font provider, no CDN: nothing in the resources, the manifest, the build or the type code asks for a font from anywhere. */
    @Test
    fun nothingFetchesAFont() {
        // The exact names a font provider, a preloaded font or a font CDN would need. No ordinary word is in the list.
        val banned = listOf(
            "fontProviderAuthority", "fontProviderPackage", "fontProviderQuery", "fontProviderCerts", "font_certs", "preloaded_fonts",
            "com.google.android.gms.fonts", "fonts.googleapis.com", "fonts.gstatic.com", "ui-text-google-fonts",
        )
        val places = res.walkTopDown().filter { it.isFile && it.extension in setOf("xml", "json", "txt") }.toList() +
            listOf(File("src/main/AndroidManifest.xml"), File("build.gradle.kts")) +
            File("src/main/java/mv/obitech/crundi/ui/theme").listFiles().orEmpty().filter { it.name.startsWith("Ds") } +
            File("src/main/java/mv/obitech/crundi/ui/ds").listFiles().orEmpty()
        assertTrue("nothing was read", places.size > 10)
        for (f in places) {
            assertTrue("$f is missing", f.isFile)
            val text = f.readText()
            for (word in banned) assertTrue("$f names $word", !text.contains(word, ignoreCase = true))
        }
        // A font family described in XML could name a provider too: there is none, only the files.
        assertTrue(fonts.listFiles().orEmpty().all { it.extension == "ttf" })
    }

    /** The families resolve to the bundled faces, not to the phone's own sans or monospace. */
    @Test
    fun theFamiliesResolveToTheBundledFaces() {
        val resolver = createFontFamilyResolver(ApplicationProvider.getApplicationContext())
        val seen = HashSet<Typeface>()
        for ((family, weight) in listOf(
            DsType.Sans to FontWeight.Normal, DsType.Sans to FontWeight.Medium, DsType.Sans to FontWeight.SemiBold,
            DsType.Mono to FontWeight.Normal, DsType.Mono to FontWeight.Medium,
        )) {
            val face = resolver.resolve(family, weight).value as Typeface
            assertNotEquals("$weight fell back to the phone's sans", Typeface.DEFAULT, face)
            assertNotEquals("$weight fell back to the phone's monospace", Typeface.MONOSPACE, face)
            assertNotEquals(Typeface.SANS_SERIF, face)
            assertTrue("two weights share one face", seen.add(face))
        }
    }

    /** Just enough of a TrueType file: its version, its family name and its weight class. */
    private class Ttf(bytes: ByteArray) {
        private val b: ByteBuffer = ByteBuffer.wrap(bytes)
        val version: Int = b.getInt(0)
        private val tables: Map<String, Int> = (0 until (b.getShort(4).toInt() and 0xFFFF)).associate { i ->
            val at = 12 + i * 16
            String(bytes, at, 4, Charsets.US_ASCII) to b.getInt(at + 8)
        }

        /** OS/2 usWeightClass. */
        fun weightClass(): Int = b.getShort(tables.getValue("OS/2") + 4).toInt() and 0xFFFF

        /** The typographic family (name 16), or the family (name 1) when there is none; Windows, Unicode, English. */
        fun family(): String {
            val at = tables.getValue("name")
            val count = b.getShort(at + 2).toInt() and 0xFFFF
            val strings = at + (b.getShort(at + 4).toInt() and 0xFFFF)
            val names = HashMap<Int, String>()
            for (i in 0 until count) {
                val r = at + 6 + i * 12
                val platform = b.getShort(r).toInt() and 0xFFFF
                val language = b.getShort(r + 4).toInt() and 0xFFFF
                val id = b.getShort(r + 6).toInt() and 0xFFFF
                val length = b.getShort(r + 8).toInt() and 0xFFFF
                val offset = b.getShort(r + 10).toInt() and 0xFFFF
                if (platform == 3 && language == 0x409) names[id] = String(b.array(), strings + offset, length, Charsets.UTF_16BE)
            }
            return names[16] ?: names.getValue(1)
        }
    }
}

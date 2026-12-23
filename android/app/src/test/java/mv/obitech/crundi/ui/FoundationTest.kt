package mv.obitech.crundi.ui

import java.io.File
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.LiveStatus
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.ui.components.INLINE_CODE
import mv.obitech.crundi.ui.components.Markdown
import mv.obitech.crundi.api.liveErrorText
import mv.obitech.crundi.ui.icons.IconPaths
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.Routes
import mv.obitech.crundi.ui.shell.Area
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FoundationTest {
    /** The icons are the desktop's: every ICON_PATHS name is here, with the same shapes. Run tools/gen-icons.mjs if this fails. */
    @Test
    fun iconsMatchTheDesktop() {
        val html = File("../../src/webapp-html.js").takeIf { it.exists() } ?: return  // only inside the repository
        val text = html.readText()
        val start = text.indexOf("const ICON_PATHS = {")
        val body = text.substring(start, text.indexOf("\n    };", start))
        val desk = Regex("^\\s*'?([A-Za-z0-9_-]+)'?:\\s*'", RegexOption.MULTILINE).findAll(body).map { it.groupValues[1] }.toSet()
        assertTrue("ICON_PATHS not read", desk.size > 40)
        assertEquals("IconPaths.kt is out of date: run node android/tools/gen-icons.mjs", desk, IconPaths.desktop)
        for (n in desk) assertTrue("no shapes for $n", IconPaths.all[n].orEmpty().isNotEmpty())
        // icons-extra.json holds only what ICON_PATHS lacks: once the set has a name, it goes from the extras (F185).
        val extra = File("../tools/icons-extra.json")
        assertTrue("android/tools/icons-extra.json not found", extra.exists())
        val extras = Regex("^\\s*\"([A-Za-z0-9_-]+)\"\\s*:", RegexOption.MULTILINE).findAll(extra.readText()).map { it.groupValues[1] }.toSet() - "_note"
        assertTrue("icons-extra.json not read", extras.size > 5)
        assertEquals("in both ICON_PATHS and icons-extra.json: remove them from icons-extra.json", emptySet<String>(), extras intersect desk)
    }

    @Test
    fun everyAreaHasAnIcon() {
        for (a in Area.entries) assertTrue("${a.key} icon ${a.icon}", IconPaths.all.containsKey(a.icon))
        assertEquals(Area.entries.size, Area.entries.map { it.key }.toSet().size)
    }

    @Test
    fun deepLinks() {
        assertEquals(Routes.chat("abc_1-2"), DeepLinks.route("/chat/abc_1-2"))
        assertEquals("services", DeepLinks.route("/?tab=services"))
        assertNull(DeepLinks.route("/"))
        // A Settings tab page (the phone's Voice settings opens Cru's): known pages only.
        assertEquals("settings/voice", DeepLinks.route("/settings/voice"))
        assertNull(DeepLinks.route("/settings/nope"))
        assertNull(DeepLinks.route("//evil.example/chat/x"))
        assertNull(DeepLinks.route("https://evil.example/chat/x"))
        assertNull(DeepLinks.route("/chat/../x"))
        // "/?widget=<id>[&project=]": the Widgets tab at that widget (the compact page's openMain).
        assertEquals(Area.Panels.key, DeepLinks.route("/?widget=build-board&project=crundi"))
        assertEquals(mv.obitech.crundi.ui.panels.WidgetAsk("build-board", "crundi"), DeepLinks.widget("/?widget=build-board&project=crundi"))
        assertEquals(mv.obitech.crundi.ui.panels.WidgetAsk("build-board", "my proj"), DeepLinks.widget("/?project=my%20proj&widget=build-board"))
        assertEquals(mv.obitech.crundi.ui.panels.WidgetAsk("board"), DeepLinks.widget("/?widget=board"))
        assertNull(DeepLinks.widget("/?widget=../x"))
        // "/#git-open=…": the web's link to a file in the Git tab, each part encoded, its repository and file for the web alone.
        assertEquals(Triple("my proj", "C:\\a+b\\é&.js", "diff"), DeepLinks.gitAsk("/#git-open=my%20proj&C%3A%5Ca%2Bb%5C%C3%A9%26.js&diff&&"))
        assertEquals(Triple("p", "a+b.js", "history"), DeepLinks.gitAsk("/#git-open=p&a+b.js&&web&a%2Bb.js"))
        assertEquals(Area.Git.key, DeepLinks.route(DeepLinks.git("p", "/x/a b.js", "blame"))); assertEquals(Triple("p", "/x/a b.js", "blame"), DeepLinks.gitAsk(DeepLinks.git("p", "/x/a b.js", "blame")))
        for (bad in listOf("/#git-open=p&a.js", "/#git-open=&a&b&c&d", "/#git-open=p&%zz&&&", "/?git-open=p&a&b&c&d", null)) assertNull(DeepLinks.gitAsk(bad))
        assertNull(DeepLinks.widget("/?tab=services"))
        assertNull(DeepLinks.widget("//evil.example/?widget=x"))
        assertNull(Routes.areaOf(Routes.chat("x")))  // one chat full screen: not a tab, no chrome
        assertTrue(Routes.isAreaRoot("files")); assertTrue(Routes.isAreaRoot("workbench")); assertTrue(!Routes.isAreaRoot("usage"))
        assertTrue(!Routes.isAreaRoot("files/view"))
        // The Inbox's list stands in the shell, as a tab does; a conversation on the phone is over it.
        assertTrue(Routes.isAreaRoot(Routes.INBOX))
    }

    @Test
    fun markdown() {
        val b = Markdown.parse("# Title\n\nSome **bold** text\n\n- a\n- b\n\n```js\nlet x = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |")
        assertEquals(Markdown.Heading(1, "Title"), b[0])
        assertEquals(Markdown.Paragraph("Some **bold** text"), b[1])
        assertEquals(Markdown.ListBlock(listOf(Markdown.Item(0, "a"), Markdown.Item(0, "b"))), b[2])
        assertEquals(Markdown.Fence("js", "let x = 1"), b[3])
        assertEquals(Markdown.Table(listOf(listOf("a", "b"), listOf("1", "2"))), b[4])
        assertEquals("Some bold text", Markdown.inline("Some **bold** text").text)
        // Code in a line keeps its own words, with nothing put round them; the fill is drawn over what is marked.
        val code = Markdown.inline("Run `npm test`, then **`git push`**.")
        assertEquals("Run npm test, then git push.", code.text)
        assertEquals(listOf("npm test", "git push"), code.getStringAnnotations(INLINE_CODE, 0, code.length).map { code.text.substring(it.start, it.end) })
    }

    /** F13: a server answering with an error is not "cannot be reached"; only a real network failure is. */
    @Test
    fun liveErrorWording() {
        val st = LiveStatus.Reconnecting
        assertEquals(ErrorWords.OFFLINE, liveErrorText(st))
        assertEquals(ErrorWords.OFFLINE, liveErrorText(st, ApiException(0, "Could not reach x")))
        assertEquals(
            "The server ran into a problem (Internal server error). Try again in a moment.",
            liveErrorText(LiveStatus.Offline, ApiException(500, "Internal server error")),
        )
        assertNull(liveErrorText(LiveStatus.Connected, ApiException(500, "x")))
    }
}

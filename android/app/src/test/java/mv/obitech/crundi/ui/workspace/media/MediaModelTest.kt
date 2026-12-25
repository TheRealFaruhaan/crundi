package mv.obitech.crundi.ui.workspace.media

import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MediaLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Media tab's words and filters (spec 7c, 3.3), as the web's crundi-media.js. */
class MediaModelTest {
    private fun item(link: MediaLink? = null, status: String = "alive", label: String? = "Login flow", kind: String = "image") =
        MediaItem("x", "login-sketch.png", "image/png", ".png", 1000, kind, "crundi", "Crundi", link, status, label)

    @Test fun whereItIsLinked() {
        assertEquals("Idea: Login flow", mediaWhere(item(MediaLink("node", nodeId = "n1")))!!.text)
        assertEquals("Go to the idea", mediaWhere(item(MediaLink("node", nodeId = "n1")))!!.go)
        assertEquals("Card: Login flow", mediaWhere(item(MediaLink("task", taskId = "t1")))!!.text)
        assertEquals("Go to the card", mediaWhere(item(MediaLink("todo", taskId = "t1", todoId = "d1")))!!.go)
        assertEquals("Its card was deleted", mediaWhere(item(MediaLink("task", taskId = "t1"), status = "deleted"))!!.text)
        assertNull(mediaWhere(item()))
    }

    @Test fun oneCardsOrIdeasOrTheMapsOwn() {
        val onIdea = item(MediaLink("node", nodeId = "n1"))
        assertTrue(mediaMatchesLink(onIdea, mapOf("type" to "node", "nodeId" to "n1")))
        assertFalse(mediaMatchesLink(onIdea, mapOf("type" to "node", "nodeId" to "n2")))
        // No id: every item on the map.
        assertTrue(mediaMatchesLink(onIdea, mapOf("type" to "node")))
        assertFalse(mediaMatchesLink(item(), mapOf("type" to "node")))
        assertTrue(mediaMatchesLink(item(MediaLink("todo", taskId = "t1", todoId = "d1")), mapOf("type" to "task")))
        assertTrue(mediaLinkIsOne(mapOf("type" to "node", "nodeId" to "n1")))
        assertFalse(mediaLinkIsOne(mapOf("type" to "node")))
        assertEquals("mindmap", mediaLinkKind(mapOf("type" to "node")))
        assertEquals("kanban", mediaLinkKind(mapOf("type" to "todo")))
    }

    @Test fun theSearchReadsNamesLinksProjectsAndTypes() {
        assertTrue(mediaMatches(item(), "sketch"))
        assertTrue(mediaMatches(item(), "login FLOW"))
        assertTrue(mediaMatches(item(), "crundi"))
        assertTrue(mediaMatches(item(), "png"))
        assertFalse(mediaMatches(item(), "invoice"))
        assertTrue(mediaMatches(item(), "  "))
    }

    @Test fun uploadWords() {
        val name = { _: String -> "Harbour" }
        assertEquals("Uploading 2 of 5 to Harbour, the open project", mediaUploadWords(2, 5, mediaUploadWhere("harbour", "harbour", true, name)))
        assertEquals("Uploading 1 of 1", mediaUploadWords(1, 1, mediaUploadWhere("harbour", "harbour", false, name)))
        // Another project was opened since they were picked: where they go is said, whichever is shown.
        assertEquals("Uploading 1 of 2 to Harbour", mediaUploadWords(1, 2, mediaUploadWhere("harbour", "atlas", false, name)))
        assertEquals("Uploading 1 of 2 to Harbour", mediaUploadWords(1, 2, mediaUploadWhere("harbour", null, true, name)))
        assertEquals("Uploading 1 of 2, in no project", mediaUploadWords(1, 2, mediaUploadWhere(null, "atlas", false, name)))
        assertEquals("", mediaUploadWhere(null, null, false, name))
        assertEquals(" to Harbour, the open project", mediaDestWords(true, "Harbour")); assertEquals("", mediaDestWords(false, "Harbour"))
        assertEquals(", in no project", mediaDestWords(true, null))
        assertEquals("Could not upload x.png: too big", mediaFailWords(listOf("x.png" to "too big")))
        assertEquals("Could not upload 3 files: x.png, too big", mediaFailWords(listOf("x.png" to "too big", "y" to "a", "z" to "b")))
        assertEquals("1 file", mediaPlural(1, "file"))
        assertEquals("3 files", mediaPlural(3, "file"))
    }

    @Test fun emptyWords() {
        assertEquals("Nothing matches “invoice”", mediaEmptyTitle(" invoice ", MediaType.All, MediaShow.Everything, false, true, false))
        assertEquals("Nothing attached here yet", mediaEmptyTitle("", MediaType.All, MediaShow.Everything, false, false, true))
        assertEquals("No media in this project yet", mediaEmptyTitle("", MediaType.All, MediaShow.Everything, false, false, false))
        assertEquals("No media yet", mediaEmptyTitle("", MediaType.All, MediaShow.Everything, true, false, false))
        assertEquals("No pictures on ideas", mediaEmptyTitle("", MediaType.Pictures, MediaShow.OnIdeas, false, true, false))
    }

    @Test fun kinds() {
        assertEquals(MediaType.Pictures, mediaTypeOf(item()))
        assertEquals(MediaType.Files, mediaTypeOf(item(kind = "pdf")))
        assertTrue(MediaType.All.has(item(kind = "audio")))
        assertFalse(MediaType.Videos.has(item(kind = "audio")))
    }
}

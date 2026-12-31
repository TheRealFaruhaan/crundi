package mv.obitech.crundi.ui.workspace.git

import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F97 on Android: after the switch away from a worktree (gone or not), nothing of its Git tab asks the server again.
 * The tab's store is kept per folder; another folder makes a new one and cancels the old one's work (its scope), and
 * its 8 s question runs only inside the tab's own effect (watch), which leaves with it. The Files tab has no timer.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class GitStoreKeepTest {
    @Test fun anotherFolderCancelsTheOldOnesWork() {
        val git = CrundiClient(FakeTransport()).git
        var gone: CoroutineScope? = null
        val a = GitStoreKeep.get(listOf("f97", "crundi@gone")) { s -> gone = s; GitTabStore(git, "crundi@gone", s, emptySet(), MemoryGitPrefs()) }
        assertSame("the same folder keeps its store", a, GitStoreKeep.get(listOf("f97", "crundi@gone")) { error("made again") })
        assertTrue(gone!!.coroutineContext[Job]!!.isActive)
        val b = GitStoreKeep.get(listOf("f97", "crundi")) { s -> GitTabStore(git, "crundi", s, emptySet(), MemoryGitPrefs()) }
        assertNotSame(a, b)
        assertFalse("the gone folder's work is cancelled", gone!!.coroutineContext[Job]!!.isActive)
    }
}

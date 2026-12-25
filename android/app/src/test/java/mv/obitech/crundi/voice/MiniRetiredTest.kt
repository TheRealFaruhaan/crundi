package mv.obitech.crundi.voice

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.MiniRetired
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.io.File

/** Mini is retired (phase 5, 3.12, D7, D8): no ui/mini, nothing hooked to it, and its prefs deleted once. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class MiniRetiredTest {
    private val root = listOf("src/main/java/mv/obitech/crundi", "app/src/main/java/mv/obitech/crundi").map(::File).first { it.isDirectory }

    @Test
    fun noMiniInTheSource() {
        assertFalse("ui/mini is deleted", File(root, "ui/mini").exists())
        val hooks = listOf("miniTarget", "miniActivity", "miniLogo", "MiniStage", "MiniTop", "MiniChat", "MiniParked", "ui.mini", "pk-veil", "pk-resume", "hook = {")
        root.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { f ->
            val text = f.readText()
            for (h in hooks) assertFalse("${f.relativeTo(root)} still has $h", text.contains(h))
        }
    }

    @Test
    fun itsPrefsAreDeletedOnce() {
        val ctx: Context = ApplicationProvider.getApplicationContext()
        ctx.getSharedPreferences(MiniRetired.FILE, Context.MODE_PRIVATE).edit().putString("seen", "x").commit()
        MiniRetired.clearOnce(ctx)
        assertTrue(ctx.getSharedPreferences(MiniRetired.FILE, Context.MODE_PRIVATE).all.isEmpty())
        assertTrue(ctx.getSharedPreferences("crundi", Context.MODE_PRIVATE).getBoolean(MiniRetired.DONE, false))
        // Once: a file written again later (it never is) is left alone.
        ctx.getSharedPreferences(MiniRetired.FILE, Context.MODE_PRIVATE).edit().putString("seen", "y").commit()
        MiniRetired.clearOnce(ctx)
        assertFalse(ctx.getSharedPreferences(MiniRetired.FILE, Context.MODE_PRIVATE).all.isEmpty())
    }
}

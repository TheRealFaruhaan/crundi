package mv.obitech.crundi.ui.workspace.git

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.GitApi
import mv.obitech.crundi.api.model.GitRepo
import mv.obitech.crundi.api.model.gitLabelled
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

/** Card cfe17c00: the repository button tells two of one name apart, and a worktree whose repository is gone says so. */
@OptIn(ExperimentalCoroutinesApi::class)
class GitRepoLabelTest {
    private val scopes = mutableListOf<CoroutineScope>()
    @After fun stop() = scopes.forEach { it.cancel() }

    private fun r(repo: String, name: String, dir: String = "", label: String? = null) = GitRepo(repo = repo, name = name, dir = dir, label = label)
    private fun buttons(l: List<GitRepo>) = gitLabelled(l).map { it.button }

    @Test fun twoOfOneNameGetTheEndOfTheirPaths() {
        assertEquals(listOf("crundi", "work/api", "old/api"), buttons(listOf(r("", "crundi", "/p/crundi"), r("work/api", "api", "/p/crundi/work/api"), r("old/api", "api", "/p/crundi/old/api"))))
        assertEquals("each as short as it can be", listOf("a/x/api", "b/x/api", "c/api"), buttons(listOf(r("a/x/api", "api", "/p/a/x/api"), r("b/x/api", "api", "/p/b/x/api"), r("c/api", "api", "/p/c/api"))))
        assertEquals("Windows paths", listOf("w/api", "v/api"), buttons(listOf(r("w\\api", "api", "C:\\w\\api"), r("v\\api", "api", "C:\\v\\api"))))
        assertEquals("the server's label wins; without dir, the repo's path", listOf("mine", "v/api"), buttons(listOf(r("w/api", "api", label = "mine"), r("v/api", "api"))))
        assertEquals("an empty name is still Root", listOf("Root"), buttons(listOf(r("", ""))))
    }

    @Test fun theStoreLabelsTheListAndSaysWhenTheRepositoryIsGone() = runTest {
        var answer = ApiResponse(200, """{"ok":true,"rev":"r","repos":[{"repo":"a/api","name":"api","dir":"/x/a/api","rev":"1"},{"repo":"b/api","name":"api","dir":"/x/b/api","rev":"1"}]}""")
        val t = FakeTransport().on("GET /api/git/repos") { answer }.on("GET /api/git/info", GitFx.git("info-mixed"))
        val w = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)).also { scopes += it }
        val s = GitTabStore(CrundiClient(t).git, "crundi", w, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH))
        s.refresh(); advanceUntilIdle()
        assertEquals(listOf("a/api", "b/api"), s.state.value.repos.map { it.button })

        answer = ApiResponse(409, """{"ok":false,"code":"main-gone","error":"The repository this worktree belongs to is gone","path":"/home/o/old/crundi"}""")
        val fresh = GitTabStore(CrundiClient(t).git, "crundi", w, setOf(GitApi.Caps.REPOS, GitApi.Caps.GRAPH))
        fresh.refresh(); advanceUntilIdle()
        assertEquals("The repository this worktree belongs to is gone: /home/o/old/crundi", fresh.state.value.error)
    }
}

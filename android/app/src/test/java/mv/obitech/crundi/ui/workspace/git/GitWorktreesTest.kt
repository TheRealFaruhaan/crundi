package mv.obitech.crundi.ui.workspace.git

import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitRepos
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Card 479bbbd8bfca876e (next-2.md J): a project that is a plain folder of linked worktrees whose main repositories
 * are outside it. The fixture is a real `/api/git/repos` answer of this tree's server (29 Dec, the Reviewer): the
 * project `/tmp/r9/worktrees/feature-name` with worktrees `microservice1`, `microservice2` and `second/microservice1`
 * of the repositories in `/tmp/r9/projects`, each with one change.
 */
class GitWorktreesTest {
    private val repos: GitRepos = CrundiJson.decodeFromString(javaClass.classLoader!!.getResource("git/repos-worktrees.json")!!.readText())

    @Test fun theThreeAreListedWithTheirBranchesAndChanges() {
        assertEquals(listOf("microservice1", "microservice2", "second/microservice1"), repos.repos.map { it.repo })
        assertEquals(listOf("feature/ms1", "feature/ms2", "feature/ms1-second"), repos.repos.map { it.head?.branch })
        assertEquals(listOf(1, 1, 1), repos.repos.map { it.counts.files })
        assertEquals(listOf("nested", "nested", "nested"), repos.repos.map { it.kind })
    }

    /** GitBands' note: "This is a worktree of <place>" for each, its main working copy outside the project. */
    @Test fun eachSaysWhoseWorktreeItIs() {
        assertEquals(
            listOf("/tmp/r9/projects/microservice1", "/tmp/r9/projects/microservice2", "/tmp/r9/projects/microservice1"),
            repos.repos.map { it.linkedTo?.place },
        )
    }

    /** The picker (GitRepoPicker): the two named microservice1 told apart by the path on their second line. */
    @Test fun thePickerTellsTheTwoOfTheSameNameApart() {
        assertEquals(listOf("microservice1", "microservice2", "microservice1"), repos.repos.map { it.name.ifEmpty { "Root" } })
        assertEquals(listOf("feature/ms1", "feature/ms2", "second/microservice1, feature/ms1-second"), repos.repos.map { repoLine(it) })
    }
}

# Worktrees under each project

Each project in the rail can be expanded to show its git worktrees. A worktree opens just like a project folder: chats, terminals, Files, Git and services all work in it.

**When:** after the redesign ships, alongside Code mode and Cru on the PC, not a redesign phase (owner, 20 Dec). It does not depend on either of them, so it can come first.

## Detect, and manage: both (decided 20 Dec)

Git is the only record. Crundi keeps no list of worktrees of its own. It reads `git worktree list --porcelain` for each project, and every create or remove, from the UI or from MCP, is a plain `git worktree` command. Nothing has to be kept in sync, and a worktree made by hand in a terminal shows up like any other.

- **Detecting only** would miss nothing that exists, but Claude could not make a worktree for parallel work without shelling out, and nobody would know which one is safe to remove.
- **MCP only** would hide every worktree made outside Crundi. Today that includes the factory's, the collaborators' and the worker PCs' worktrees (this repository has three from worker PCs right now).
- **Both:** detecting gives the full picture, and the tools and buttons are a safe way to change it.

## In the rail

- A project with more than one worktree gets an expand arrow. Its rows are the linked worktrees, each with its branch, a changes count and whether it is ahead of or behind its upstream. The main working copy stays the project row itself.
- **Who made it**, worked out from where it lives, never stored:
  - a factory run (`~/crundi-factory-worktrees`): named after the run, with a link to it;
  - a collaborator (`~/crundi-worktrees`): their name;
  - a worker PC chat (`<data>/workers/worktrees`): the PC's name and the chat;
  - Crundi, from the menu or MCP (`~/crundi-project-worktrees`);
  - by hand: anywhere else.
- Factory, collaborator and worker worktrees are folded into one group per kind, so a busy factory does not bury the rest.
- A worktree whose folder is gone (`prunable`) is shown dimmed, with **Clean up**, which runs `git worktree prune`.
- Opening one works like a project: it gets its own tabs and chats, and the top bar shows the project with the branch beside it. Chats started there run with the worktree as their folder.

## Managing

From the project's right-click menu and from the worktree row:

- **New worktree:** a branch name, which is new or an existing branch, and the commit or branch to cut it from (HEAD by default). It is made in `~/crundi-project-worktrees/<project>/<name>`. That is outside `PROJECTS_DIR`, so it is never found as a project of its own, the same reason the factory's worktrees live outside it.
- **Open in a new chat**, **Open terminal**, **Reveal in Files**.
- **Merge back:** shows the diff against the project's branch, then merges it the way the Git tab does.
- **Remove:** runs `git worktree remove`. It is refused, with the reason given, when the worktree:
  - has uncommitted changes (unless forced, with the changes listed first);
  - belongs to a running factory run, a collaborator's open session or a worker chat (those are removed by their own cleanup);
  - has a chat, terminal or service running in it.
  It also offers to delete the branch if the branch is merged, and warns if it is not.

## MCP tools

- `worktree_list` (project): every worktree, with its branch, state and who made it.
- `worktree_create` (project, branch, from?): makes one as above and returns its path.
- `worktree_remove` (path, delete_branch?): with the same refusals as the button.

Claude makes a worktree only when the person asks for parallel work in one, never on its own for a task. This is the branch rule: no per-task branches unasked. Collaborators do not get these tools. The new root is added to what their sandbox hides (`collab-sandbox.js`, `access-policy.js`), as the other worktree roots are.

## Clients

The web page, the compact chat page, Android and the PC client all get the rail rows and the menu, as with every feature. A client that is newer than the server and finds no worktree endpoint shows nothing extra, and never an error.

## Open questions

- Should a worktree's chats also be listed under the project in the Sessions view, or only under the worktree?
- Should worker PC worktrees show at all, or only on that PC's page?

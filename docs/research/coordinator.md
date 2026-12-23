# Project Coordinator: research

Research for the backlog card "Project Coordinator: a Cru-like lead chat per project" (`4e7d1546397ef4f9`). Written 24 Dec 2026. Research only, no code changed, and nothing below was prototyped.

**How sure is each part?** Claims about Claude Code come from Anthropic's own docs, read on 24 Dec 2026, unless marked *unofficial*. Claims about Crundi come from reading the code on `dev` at `b6f124c2`. Section 5 is the suggested design; the owner's decisions are in section 6.

## 1. The short answer

The cloud coordinator is a feature called **Projects** (public beta, launched 17 Sep 2026). A project is one long conversation in which Claude acts as the "Project coordinator". It starts **threads**. Each thread is a full, separate Claude Code session with its own context, branch and pull request, and it reports back when it finishes [1][2].

- It is very close to the card: one lead conversation, free-form workers, its own memory, and a side pane listing the workers.
- It is a cloud product. It is not in the terminal CLI, and the docs describe no way to host the coordinator yourself [1]. Crundi has to build its own.
- Crundi already has most of the parts. A coordinator is roughly the factory's chat-starting layer without the drawn flow, plus Cru's habit of following chats.
- The new work is a small coordinator store, about seven tools, the heads UI on every client, and the memory folder.
- "No limit" needs care. This server has 11 GB of memory, and running out has already taken Crundi down once.

## 2. How Claude Code does it

### 2.1 Four features that sound alike

| Feature | Who leads | What the workers are | Where | Status |
|---|---|---|---|---|
| **Projects** [1] | The coordinator conversation | Full sessions ("threads") | Cloud, or your computer through Remote Control | Public beta |
| **Agent teams** [3] | One lead session | Full Claude instances that can message each other and share a task list | Your machine | Experimental, off by default |
| **Subagents** [4] | The current session | Helpers with their own context, which return a summary | Inside any session | Standard |
| **Agent view** (`claude agents`) [5] | You | Background sessions that report only to you | Your machine | Research preview |

Dynamic workflows are a fifth way: a script, not Claude, holds the plan [6]. That is the closest to a Crundi factory. **Projects is the one the card describes.**

*Unofficial:* articles about source code that leaked in March 2026 also describe a hidden `COORDINATOR_MODE` in the CLI, with a lead that can only start, message and stop workers [12]. Anthropic does not document it, so Crundi should not depend on it.

### 2.2 The coordinator (Projects)

- **Routing.** It answers quick questions itself. New work goes to a new thread, or to the thread already working in that area. Unrelated tasks in one message become separate threads. It can also propose threads and wait for a click [1].
- **What it sees.** Only what threads report back, not each step they take [1].
- **Tuning in plain words.** "Run at most two at a time", "propose first", "shorter updates". It saves these to memory. They are preferences, not enforced caps [1].
- **Models.** The coordinator's model is set separately from the threads' model and effort [1].
- **Overlapping work.** Two threads that touch the same code meet as an ordinary merge conflict [2].
- **Nesting.** A thread can use its own subagents, loops and workflows [2].

### 2.3 Cloud sessions underneath

- Each runs in its own VM (about 4 vCPU, 16 GB memory, 30 GB disk) and keeps going after the laptop closes [7][8].
- The VM pauses when inactive and can be reclaimed. The conversation survives, but unpushed work and running background tasks can be lost [7].
- A thread can run on your own computer instead. It then gets the project's instructions, but its memory files are not loaded [1].

### 2.4 Background tasks

- Subagents run in the background by default. In the CLI, their permission prompts appear in the main session, naming the subagent that asks [4].
- Agent view sessions are kept alive by a separate supervisor process, so closing the terminal does not stop them [5].
- In a project, idle threads cost nothing until something wakes them, such as a schedule, a watched pull request or a usage-limit reset [1].

### 2.5 How sub-sessions are shown

| Where | What you see |
|---|---|
| Project conversation | Each new thread appears in the conversation; click it to open it |
| **Overview pane**, beside the conversation | Threads grouped as Ready for review, Waiting on you, Working, Landing, Idle and Resolved. It can be closed; its button then shows a dot when a thread needs you |
| An open thread | Opens inside that same pane, with its own message box, Stop, and permission prompts |
| Agent teams (terminal) | A list under the prompt box, or one tmux/iTerm2 pane each |
| Agent view (terminal) | One row per session: a state icon and a one-line summary written by a Haiku-class model |

Two details worth copying [1]:

- A permission prompt is answered **inside the thread**. Telling the coordinator "go ahead" does not release it.
- Threads resolve themselves after a week without activity, so the list stays short.

### 2.6 Memory, CLAUDE.md and compaction

| Layer | How it works in Projects |
|---|---|
| Project memory | Files with a `MEMORY.md` index. Every cloud thread reads the index at the start and opens the rest when needed. Any cloud thread can write to it |
| Project instructions | Up to 16,000 characters, given to the coordinator and every new thread. Changes reach new threads only |
| `CLAUDE.md` | Read from each project repository when a cloud thread starts. Your personal `~/.claude/CLAUDE.md` is not carried over |
| Repository hooks, permission rules, `.mcp.json` | Not used by cloud threads |

- **Threads** compact automatically [1].
- **The coordinator** "works from recent messages, recent threads, and project memory rather than its full history" [1]. Anything that must last has to be in memory. This is the most useful design lesson here.
- **In any Claude Code session**, compaction keeps the system prompt, and reloads the root `CLAUDE.md` and auto memory from disk. Things said only in conversation can be lost [9][10].
- Auto memory loads the first 200 lines or 25 KB of `MEMORY.md`. Its folder can be changed with `autoMemoryDirectory`, including through `--settings` [10].
- The compaction point can be set for one launch with `--autocompact`, from 100,000 tokens up [11].

### 2.7 Limits

- **Usage:** every thread is a full session on the same plan limits, and the coordinator uses tokens too. At a limit, threads wait and by default continue after the reset [1].
- **Threads at once:** the page gives no fixed number.
- **Threads per day:** unclear. A September article says 200; two later ones say 500 and credit Anthropic's docs [13]. Today's official page gives no daily number, so the current cap is unconfirmed.
- **Sharing:** a project belongs to one user, and a thread cannot move between projects [1].
- **Code hosting:** github.com only for projects that work on code [1].
- **Subagents:** 64 at once per session (32 on machines with 4 GB or less), and three layers deep by default [4].
- **Agent teams:** one team per session, no nested teams, and in-process teammates stop when the lead exits. Anthropic suggests starting with 3 to 5 [3].

## 3. The card compared

| The card asks for | Claude Code Projects | Crundi today | Gap |
|---|---|---|---|
| One coordinator per project | Yes, the conversation is the project | One factory run per project; Cru is one for everything | Small: one record per project |
| Starts chats, no fixed structure | Yes | Factories need a drawn flow. Cru's `start_chat` is free-form | Small: new tools over existing code |
| No limit | No stated number at once; plan limits apply | Factory `maxParallel` (0 = none, else up to 20). Cru's jobs: 3 | Decided: a queue, 4 running by default (section 6) |
| Compacts itself | Yes | Every chat can. A per-launch size is applied to factory chats only | Small |
| Chats shown as heads, not in the workbench | A list in a side pane | Factory employees are already kept out of the workbench | **The largest part: new UI on every client** |
| Its own memory | Yes, shared with threads | Cru's notebook; Claude Code's auto memory | Small |
| Minimise and reopen | The Overview pane closes, with a dot | Cru floats and docks; the phone has chat bubbles | Medium, UI |
| PC and Android, all users | Web, desktop, mobile | All clients share the server's API | UI per client |

**Where Crundi can do better than the cloud version:**

- Chats run on the real machine, with the project's own hooks, MCP servers, services, browser and secrets.
- Any git host works, or none.
- A coordinator can hand large work to a factory, and place chats on worker PCs.

**Where the cloud version is ahead:** each thread has its own VM, so ten threads cannot starve each other. Crundi's chats share one server.

## 4. How factories start chats today

1. The runner's `ensureSession()` (`src/factory-runner.js`) works out the model, permissions, folder and prompt for one person.
2. `claudeUiAgents().spawn()` writes an MCP config file for that chat, carrying its id, a token and the run id. It then calls `claudeUi.create()`.
3. `claudeUi.create()` (`src/claude-ui.js`) starts the owner's own `claude` over stream-json. This fits the no-Agent-SDK rule.
4. `watch()` listens for the end of a turn. Idle must hold for 20 seconds, because Claude passes through idle between turns.
5. `webapp.js` leaves employees out of the state sent to the workbench. Only the Director shows as a pane.
6. Every change is written to a journal before it takes effect. After a crash, chats resume from their saved session ids.

### What can be reused

| Piece | Where | Use |
|---|---|---|
| Start, send, interrupt, end, usage, activity line | `claudeUiAgents()` in `factory-runner.js` | Almost as is. The activity line ("Editing x.js") suits a head's tooltip |
| Hiding chats from the workbench | the `uiSessions` filter in `webapp.js` | Same idea, for a new `coordinator` field |
| Turn-end detection | `watch()`; also `scheduled-chat.js` | Extract into one shared helper |
| Last answer of a turn | `lastTurnOutput()` in `claude-ui.js` | The report sent to the coordinator |
| Relayed messages | `sendMessage(…, { synthetic: true })` | So Claude does not take a report for the owner's own words |
| "Waiting for you" words | `chat-waiting.js` | The warning state on a head |
| Worktrees | `factory-git.js`; `docs/worktrees.md` plan | Separate folders for chats that edit |
| Tools offered by role | `listedTools()` in `mcp-tools.js` | Add a coordinator role |
| Slowing down near the usage limit | `seatLimit()` in `factory-runner.js` | The queue |
| Following chats across restarts | `voice/watches.js` | Model for the coordinator's records |
| Notebook rules (no secrets, size caps) | `voice/notebook.js`, `voice/reflect.js` | Memory page and checks |

### What should not be reused

- **The factory engine**: tokens, handoffs, joins, loops and personas. The card asks for no fixed structure.
- **The `factory` field on a chat.** It drives the run guards, permission routing and close rules. A coordinator chat should have its own field.
- **Cru's process.** It has no built-in tools and none of the project's settings, by design. A coordinator needs to read the project.

### Things in the code that would trip this up

- `background: true` alone does **not** hide a chat from the workbench. Scheduled chats use it and stay visible. It also switches off notifications and phone cards.
- `launchAutocompact` is ignored unless `factory` is set.
- Turn-end callbacks skip `factory` and `background` chats, so the coordinator needs its own watcher.
- `panes.js` does not restore `background` or `factory` chats after a restart. The coordinator must bring back its own.
- Each chat gets one `--settings` value, already used for commit attribution. A memory folder has to be merged into it.

## 5. Suggested design

### 5.1 Shape

- **Coordinator:** an ordinary Crundi chat with a `coordinator: { role: 'lead' }` field, at most one per project, always resuming the same conversation.
- **Its chats:** ordinary chats with `coordinator: { role: 'chat', leadId }`. Everything a chat can do works in them.
- **Record:** `<data>/coordinators/<project>/state.json` holds the lead's session id and, for each chat, its id, session id, title, task, folder, state and last report. It is written before each action, but it does not need the factory's full journal.
- **Code:** a new `src/coordinator.js`, plus a shared module for the start-and-watch code now inside `factory-runner.js`.

### 5.2 Tools for the coordinator

| Tool | Does |
|---|---|
| `chat_start` | Title, task, optional model, effort, worktree or PC. Returns at once |
| `chat_send` | A follow-up; can stop the current turn first |
| `chat_list` | Every chat: state, activity, last report, what it waits on |
| `chat_read` | The last messages of one chat, capped in size |
| `chat_stop` | Ends the process and keeps the conversation |
| `chat_resolve` | Marks it done; its head goes |
| `factory_start` | Exists already, for large structured work |

- **Reports are automatic.** When a chat finishes, fails or needs the person, the coordinator gets a short message. Several within a few seconds arrive as one.
- Reports are capped at roughly 1,500 characters, with `chat_read` for more. This keeps the coordinator's context small.
- Its chats do not get these tools, so there is no nesting. They can still use subagents.
- Claude Code can also message between sessions by itself [14]. I would still use Crundi's own path: it can be recorded, shown and capped, and it works the same for chats on a PC.

### 5.3 Compaction and memory

- **Compaction:** Claude Code's own, set lower for the coordinator with `--autocompact` (suggested 200,000 tokens). No summariser of our own.
- **State outside the conversation:** after a compaction or restart, Crundi sends the current chat list from the record. The coordinator never has to remember who is working on what.
- **Memory:** Claude Code's auto memory, pointed at `<data>/coordinators/<project>/memory` with `autoMemoryDirectory`. It is separate from the project's normal memory and is reloaded after each compaction.
- **For its chats:** they keep the project's `CLAUDE.md` and normal memory. The coordinator writes what matters into each task. Sharing its memory index with every chat, as the cloud does, can come later.
- **Trade-off:** auto memory does not go through `notebook.js`, so its check for keys and passwords would not apply. A memory page where the owner can read and edit the files should come in the first version.

### 5.4 Heads

- Small round heads beside the coordinator chat, each with the chat's existing icon or initials.
- **States:** working (a moving ring), needs you (warning dot), finished and unread (plain dot), failed, idle (dimmed).
- **Order:** needs you first, then working, then the rest. Past about six, a "+N" opens the full list.
- **Tap:** opens that chat in place of the coordinator, with a way back. On a wide screen it can open beside it.
- **Prompts** are answered in that chat. The coordinator may say one is waiting, but must not approve it.
- **Move to workbench** turns a head into a normal pane.
- **Minimised:** the coordinator becomes one head with a badge for how many chats need you. Work continues.
- **Phone:** heads in a row above the message box, since there is no room beside it.
- Rings animate only while something is working, to keep to the no-idle-frames rule.

### 5.5 Working in the same files

- A read-only chat (research, review, questions) runs in the project folder.
- When two or more chats will edit, each should get a worktree. The coordinator makes these by itself, for its own chats only (decided, section 6).

### 5.6 Permissions and users

- The coordinator's chats use the project's default permission mode. Bypass is used only if the owner sets it for that coordinator.
- "For all users" is read here as every Crundi owner. Outside collaborators run in a sandbox with a token limit, so a coordinator for them should be a later, separate step.

### 5.7 Order of work

1. **Server:** shared start-and-watch module, coordinator record, tools, reports, queue, restart.
2. **Web and compact chat page:** heads, minimise, memory page.
3. **Android and PC client**, in the same release, under the parity rule.
4. **Later:** shared memory for chats, schedules that wake the coordinator, collaborators.

**Test first, before any UI:**

- `autoMemoryDirectory` passed through `--settings` in a stream-json chat.
- `--autocompact` on a non-factory chat, and what the coordinator still knows after compacting.
- Whether a coordinator delegates well, or does the work itself.

## 6. Decisions (owner, 24 Dec 2026)

The owner accepted all five suggestions.

1. **How many run at once:** no limit on how many chats exist. A queue limits how many **run**: 4 by default, adjustable, and fewer when usage or memory is tight. (Nine `claude` processes on this server averaged about 190 MB each, before any builds or tests they run.)
2. **Worktrees:** the coordinator may make them by itself, for its own chats only, removed once merged. This is an exception to the rule in `docs/worktrees.md`.
3. **Starting chats:** it starts them freely. The owner can tell it to propose first.
4. **Cru:** stays above all projects and can pass work to a project's coordinator.
5. **Models:** Opus for the coordinator, the project's default for its chats.

## Sources

Anthropic, read 24 Dec 2026:

1. [Let Claude coordinate ongoing work with Projects](https://code.claude.com/docs/en/claude-projects)
2. [Projects redesigned: from folder to conversation](https://claude.com/blog/projects-redesigned), 17 Sep 2026
3. [Orchestrate teams of Claude Code sessions](https://code.claude.com/docs/en/agent-teams)
4. [Create custom subagents](https://code.claude.com/docs/en/sub-agents)
5. [Manage multiple agents with agent view](https://code.claude.com/docs/en/agent-view)
6. [Run agents in parallel](https://code.claude.com/docs/en/agents)
7. [Use Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
8. [Configure cloud environments](https://code.claude.com/docs/en/cloud-environments)
9. [Explore the context window](https://code.claude.com/docs/en/context-window)
10. [How Claude remembers your project](https://code.claude.com/docs/en/memory)
11. [Model configuration](https://code.claude.com/docs/en/model-config)
14. [Message your other Claude Code sessions](https://code.claude.com/docs/en/cross-session-messaging)

Unofficial (12 was seen only as a search result):

12. [Coordinator Mode, analysis of the March 2026 leak](https://claude-code-internals.pages.dev/advanced/coordinator-mode)
13. Daily thread cap: [200, codingwithvibe.com](https://codingwithvibe.com/claude-code-projects-parallel-usage/); 500, [explainx.ai](https://explainx.ai/blog/claude-code-projects-proactive-coordinator-november-2026) and [llmmatchmaker.com](https://llmmatchmaker.com/blog/claude-code-projects-coordinator)

Crundi code read: `src/factory-runner.js`, `factory-git.js`, `claude-ui.js`, `webapp.js`, `panes.js`, `scheduled-chat.js`, `chat-waiting.js`, `chat-token.js`, `mcp-tools.js`, `voice/agent-cli.js`, `voice/notebook.js`, `voice/watches.js`, `voice/jobs.js`; `docs/worktrees.md`.

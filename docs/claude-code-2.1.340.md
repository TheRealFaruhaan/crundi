# Claude Code 2.1.340 (the pin moved from 2.1.321)

`claudeTestedVersion` in package.json is 2.1.340. What changed between the two
for Crundi, what Crundi does about it, and how each was checked. Everything
below still works on 2.1.321: the server keeps running on whatever Claude Code
is installed until the owner moves it.

| Claude Code | What changed | What Crundi does | Checked by |
| --- | --- | --- | --- |
| 2.1.340 | Accept-edits mode asks before every `mv`. | `Bash(mv *)` is allowed up front for factory chats (`ALLOW_RULES`, src/factory-permissions.js) and for collaborators (`collaboratorSettings`, src/access-policy.js). A rename is an edit; the factory's deny list and write guard, and the collaborator's sandbox, still hold. | scripts/test-claude-340.mjs; live: a factory employee and a collaborator each renamed a file with `mv`, no request reached anyone. |
| 2.1.337 | A run can end with `is_error: true` under subtype `success` (auto mode could not check an action). | The turn's result goes out as an error with the reason ("This turn failed: ..."), the shape every client already draws as a failed turn. A bare error subtype is said in words. A scheduled chat reports "failed" with the reason and its chat is closed all the same, so a schedule that fails every time piles up no open chats; a stop by the account's usage limit is not a failure of that kind and goes the way it always did (reported with what the turn said, closed). A factory step tells the employee why, puts a line in the run's history that both timelines show, shows it on the run until that person hands off, and escalates with the reason if it fails again. | scripts/test-claude-340.mjs with recorded results; seen live once (a chat that was not signed in). |
| 2.1.340 | Auto mode refuses MCP browser and simulator actions its safety check flags, even when a rule allows them. | Nothing to change: a refused call comes back as a tool result marked as an error with the reason, which the web, the compact chat page and the app show on the tool, and the turn goes on. | Recorded case in the test; live: an auto-mode chat opened a page, clicked "Sign in" and closed the browser with the crundi browser tools and nothing was refused, so no real refusal was seen. |
| 2.1.339 | Auto mode's built-in safety check and hooks that edit tool input behave differently. | Nothing to change: Crundi's only PreToolUse hook (src/claude-hook.js) reports the agent's state and prints nothing, so it never edits a tool's input; chats answer permission prompts over `--permission-prompt-tool stdio` as before. | The test runs the hook and reads its output; an auto-mode chat ran live. |
| 2.1.332 | A message that arrives mid-turn counts as the person's unless marked `isSynthetic: true`. | Relayed text is marked: the Director's and managers' `factory_message`, a factory trigger firing mid-run, Cru, a schedule webhook's text, and an answer Crundi posts into a collaborator's chat (`sendMessage(..., { synthetic: true })`, src/claude-ui.js). What the person types is never marked. | The test reads what goes over the wire; live: 2.1.321 and 2.1.340 each took a message carrying the field. |
| 2.1.333 | SDK sessions end background commands, monitors and wakeups once the host is gone. | Nothing to change: Crundi keeps a chat's stdin open for as long as the chat lives (it is ended only when the chat is closed), a scheduled chat is not closed while it waits on background work, and a factory does not retire a chat that is not idle. `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` is not needed. | Live: a chat started `sleep 25; echo` in the background, ended its turn (the chat read "waiting"), and was woken by the completion and answered. Stdin kept open; the ceiling variable not set. |
| 2.1.323 | Project `.mcp.json` approvals match the server's exact name. | Nothing to change: the server is written under the exact name `crundi`, and every rule that names its tools uses `mcp__crundi__`. Chats do not depend on the approval at all: they are started with `--mcp-config`. | The test writes a `.mcp.json` and reads the name. |
| | stream-json `keep_alive` lines and hook heartbeat lines | Ignored, as before (kinds Crundi has no use for add nothing to a chat). | The test plays them. |
| | The 64 KB skill frontmatter limit | No shipped skill is near it. | `wc -c skills/*/SKILL.md`: the largest is far below. |

## Tested on a dev Crundi with 2.1.340 (12 Dec)

A private install (not the machine's own), `--dev` on 127.0.0.1, its own data
folder, one tiny turn each on the cheapest model: a chat; a resume (it
remembered); a fork (a new conversation id while the first stayed open); a
scheduled chat fired once (ran, reported, closed itself); a small factory with
one branch whose employee renamed a file with `mv` (three handoffs, no
permission request, the branch's work merged back); a collaborator's chat
renaming a file with `mv` (no prompt to the owner); an auto-mode chat calling a
browser tool.

## For the owner

Installing 2.1.340 on this machine and restarting the server are yours.

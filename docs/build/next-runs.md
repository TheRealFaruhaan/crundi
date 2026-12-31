# After the redesign: factory runs and team rules

One run per phase of the plan at the top of `docs/redesign-plan.md`, phases 2 to 9, on the **Crundi next (PC team)** factory: a Director on the server and three workers on the owner's PC (owner, 29 Dec). Phase 1 is the 1.21.12 release and is done outside the factory. Only one run per project goes at a time, so the phases follow each other. The owner starts each.

## The team

| Who | Where | Main work |
| --- | --- | --- |
| Director | Server | Splits the phase, sends the work, merges, the final full check, the owner's try, the cards |
| Web and server builder | PC | `src/`, `app/vendor/`, the web page, the compact chat page |
| Apps builder | PC | `android/` and `native-v2/` |
| Reviewer and tester | PC | Reviews and tests what the other two built, on every client. Builds its own part when there is nothing to review; the Director or another worker then reviews that |

Nobody's work reaches the owner on its author's word alone.

## The runs

| Phase | Web and server builder | Apps builder | Reviewer and tester | Done when, beyond the cards' own lists |
| --- | --- | --- | --- | --- |
| 2. What people see | Collapse long messages on the web and the compact page | Phone: Inbox, bubble menu. PC client: overlapping text, kid screen, Cru's input, held Ctrl or Shift. Collapse on Android and the PC client | First the What's new tour at desktop and phone size; then the review, the PC client's full suites and the comparison with the web | Each bug is shown fixed on the client it was reported on, with a test that failed before |
| 3. Safe to build on | Dev homepool ports, dev .env and child processes, sign-in behind a private forward, Chrome stopped while starting | First the worker and `native-v2` built with the new Rust (1.101, updated 30 Dec), then headless Chrome on Windows and the Windows leftovers (the VM) | The tests that fail by chance; then the review | `npm run check` passes three times in a row with a heavy job beside it, on the PC |
| 4. Worktrees | Server, MCP tools, collaborator sandbox, web, compact page | Android and the PC client | Review, with real worktrees of every kind | The two open questions in `docs/worktrees.md` are answered by the owner before the rail is built |
| 5. Coordinator and reactions | The three tests in `docs/research/coordinator.md` 5.7 first, then server and web | Android and the PC client: heads, minimise, memory page, reactions | Review: restarts, compaction, many chats at once | The three tests are reported to the owner before any screen is built |
| 6. Cru prototype | Event tap, sources, lookout, helper, cost ledger | The page where the owner marks decisions, on the web | Review; the figures after shadow mode | Shadow mode runs on the live server only after a release the owner agrees to. The run ends when the prototype is ready to ship, not after the days of shadow mode |
| 7. PC client groundwork | Whatever the server side needs, else a second pair of eyes on patches | Sizes into the theme; then the gpui-fast test build on a branch of its own | Pictures before and after; measurements on the PC | Ends with a written recommendation, gpui-fast or upstream GPUI, and the owner's decision |
| 8. Code mode | Server side: files, search, git, the extension host next to the files | The editor in the PC client | Review | Split into several runs when phase 7 is decided. This PC and a Crundi server first, WSL and SSH later |
| 9. Cru on the PC | Brain, gate and tiers | The bridge, seeing and acting, Windows first | Review: approvals and safety above all | Split into several runs when the prototype is measured |

The Android tablet card (`6d2c3794308da35e`) goes to the Apps builder in the first run from phase 3 on that leaves it room.

## Rules for everyone in a run

They bind the Director and the workers. Everyone runs without permission prompts, so these are the only guard.

**Never**
- Push, tag, release or make a GitHub release. The owner merges and ships.
- Bind 443, 80, 8888, 22, 53 or 7480-7599. Check that a port is free, and bind 127.0.0.1.
- Restart the live Crundi or touch `~/.local/share/crundi` on the server. A dev Crundi runs with `--dev`, `CRUNDI_DEV=1`, its own `DATA_DIR`, `PROJECTS_DIR` and port, and a `DOTENV_PATH` that names a file that exists.
- `pkill` or `killall` by name: stop by PID. No sudo. Touch nothing on the PC outside the run's folders and the caches named below.
- Use the owner's real Claude login, keys or secrets in a test, or make a paid request.

**The PC** (farhan-RP-15: 16 threads, 14 GB, shared with the owner's own work)
- One heavy build at a time across all three workers, Rust or Gradle: `flock /tmp/crundi-build.lock`.
- Rust: always through `native-v2/tools/build.sh`, inside that lock, with `CRUNDI_BUILD_JOBS=4`, in a scope with a memory cap (`systemd-run --user --scope -p MemoryMax=10G -p MemorySwapMax=0`). Under 8 GB available (`free -g`), wait. Drop to 2 jobs after an out-of-memory kill, and say so.
- Never build, test or run `native-v2` on the server.
- **Windows checks run in the Windows VM on the PC (owner, 29 Dec).** Bring it up at a free moment: no build or heavy test running, nobody waiting for the build lock, and at least 8 GB available, since it takes about half the PC's memory. Hold `/tmp/crundi-build.lock` while it is up, so no build starts beside it. `docker start win11`, run every Windows check that is waiting in one go, then `docker stop win11` straight after, also when a check failed or the step ends early. It is a limited machine: use it to see that things start, work and pass their tests, never to measure or judge speed, and do not report slowness there as a finding. Give timeouts room. Whoever used it says in the handoff that it is down again, and the Director checks that at the end of the run.
- Android: `JAVA_HOME=$HOME/android-toolchain/jdk`, `ANDROID_HOME=$HOME/android-toolchain/sdk`, `./gradlew --no-daemon` with a timeout.
- **One shared Rust build folder, always (owner, 29 Dec).** Every Rust build, check and test by anyone in the run, in any phase, uses `CARGO_TARGET_DIR=$HOME/.cache/crundi-native-target` on the PC (`native-v2/tools/build.sh` sets it; the worker's own crate uses `worker/` inside it). Never a `target/` in the run's folder, one per worker, per branch or per phase, nor a second cache. A plain `cargo` command without that variable is a mistake: stop it and delete the folder it made.
- That folder stays under 120 GB. Before the first build of a step, look at `du -sh` and `df -h ~`: over 120 GB, or with under 60 GB free on the disk, delete `debug/incremental` in it, and if that is not enough `debug/build` and `debug/deps`, only while holding the build lock. It was 200 GB on 29 Dec, so the first builder trims it. Say in the handoff what it is at.
- While someone builds, the others do work that needs no build. Do not sit waiting for the lock.

**Folders.** A step on the PC must start at the run's head. First thing in every step: `git log -1` and compare it with the commit the Director named. If it differs, say so at once and stop. The Director resets that folder before each new step for as long as card `fc4ca03df5a1d6ac` is not live on the server: `worker_run` with `source: "git"` and the run's branch, then, with `source: "none"`, `git reset --hard <head>` and `git clean -fd` in that worker's folder. Only when that worker has no step out and its last work is merged.

**Testing**
- Never run again what someone in the run already ran on the same code. Name the test, the commit and whose result it was.
- Run the tests for what changed. The full `npm run check`, Android suite and `native-v2` suites run once, on the final tree.
- A bug fix comes with a test that failed before it.
- Tests pass on Windows too: no exact `\n` comparisons on files git checked out, `USERPROFILE` beside `HOME`.

**Findings** go back all at once, the small ones too. Nothing is parked as a follow-up that can be fixed in the run. A small fix or check goes straight to one worker, or the Director does it, with no full review round.

**The product**
- Every client in the same run: the web page, the compact chat page (`/chat/<id>`), Android and the PC client show a feature the same way. Nothing that exists today is dropped.
- Nothing is drawn while idle, on any client. A timer or animation redrawing a still screen blocks.
- `docs/design-system.md` and its tokens, the shared components, flat icons and never emoji as icons (reactions in phase 5 are content, not icons). No label that only repeats what the screen shows.
- `src/webapp-html.js` is one template literal: no bare newlines in browser JS there, even in comments.
- Compatible both ways: a new endpoint or field is named in `CAPABILITIES`; a client that misses it says the server does not support it. Never raise `MIN_SERVER` or `MIN_CLIENT`.
- A new feature gets its What's new step in `app/vendor/whatsnew/next/`. Bug fixes do not.
- New kanban cards go in Backlog, never To do.

**The owner's try** (owner, 31 Dec): everything is done when it reaches him. A problem he finds, and the same fault on the other clients, goes to a worker at once, while he is still testing; it is never held back for one build or left for after he says good. Before asking whether it is good, name what is still open. Before his try, the new screens are looked at with very long names at 360 to 390 wide and in a low window, and a menu whose rows change keeps its place.

**Storage on the server** is short. One build folder per run (`<run folder>/build/`), scratch deleted, and under 10 GB free the Director stops heavy work and tells the owner.

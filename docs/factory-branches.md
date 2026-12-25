# Factory branches: a Director, managers and departments

Status: design agreed with the owner on 6 Dec 2026; built in Stage A; Finish onward in phase 7a (`docs/build/redesign-7a.md`, 2.1). Kanban card: "Factory: branches (departments) in the default factory". Roadmap: Stage A, item A8 in `docs/redesign-plan.md`.

![The example factory with its departments: the Director's department is the whole factory; inside it, the Mobile department (created when the Mobile lead was made a manager) holds the Backend and UI branches, whose returns stay inside its frame; the Web branch belongs to the Director directly](assets/factory-branches.png)

## In one paragraph

A factory works like a company. At the top is the **Director**: today's Manager, renamed, whose chat sits in the workbench. The Director can send work down several **branches** at once. A branch is a department: a flow of steps exactly like a factory's flow today, ending back at whoever sent the work. When designing the factory, any employee can be made a **manager**; only then can it have branches of its own. A manager runs that sub-factory and has its own Finish, which reports to its parent. Ordinary employees never have branches. Each branch is its own loop: when one comes back, its manager can send it straight out again while the others are still working. A manager reports up only when it is done and none of its branches is still out. The Director's Finish ends the run.

## Words

| Word | Meaning |
| --- | --- |
| **Director** | The top of the factory (called "Manager" today). One per factory. Its chat is the run's chat in the workbench; the person watches and talks to it. Its Finish ends the run. |
| **Manager** | An employee the designer has made a manager, in the factory's design (a role on the person, chosen in the editor or the factory definition). Only managers, and the Director, can have branches. A manager is drawn and behaves like the Director node, at its own level: it sends work down its branches, gets their results back, and has its own Finish, which reports to its parent. |
| **Parent** | The Director or manager a manager reports to. |
| **Branch** | A named flow that starts at a manager (or the Director) and ends back at it. Steps, decisions, joins, waits, asks and loops inside it work as they do today. "Mobile branch", "Backend branch". |
| **Department** | A manager's own part of the factory, created the moment the designer makes someone a manager: a framed area holding that manager's branches and the people in them. An employee belongs to one department only. The Director's department is the whole factory. |
| **Round** | One trip down a branch and back. A branch can do any number of rounds. |
| **Out / back** | A branch is *out* while it has work; it is *back* when its flow has returned to its manager. |

## The example in the picture

- **Director** has two branches.
  - **Mobile branch** → **Mobile lead**. The Mobile lead has two branches of its own, so it is a **manager**:
    - **Backend branch** → "Which parts?" → API, Data and Sync in parallel → Join → back to the Mobile lead.
    - **UI branch** → UI agent → UI reviewer → back to the Mobile lead.
    - When the Mobile lead is done and both are back, its **Finish** reports to the Director.
  - **Web branch** → Web agent → Web reviewer → "Approved?" → *no*: back to the Web agent (round limit), *yes*: back to the Director.
- When the Director is done and nothing is out, its **Finish** goes to the Result.

## How a run goes (the example, step by step)

1. The change request reaches the **Director**. It reads it and sends work down the Mobile branch and the Web branch at the same time.
2. The **Mobile lead** gets the mobile work. It sends the backend part down the Backend branch and the screens down the UI branch, both at once. It then waits; it is not working while its branches are out.
3. **Backend** finishes first (API, Data and Sync, then the Join) and comes back. The Mobile lead **wakes at once** with Backend's result, while UI keeps working.
4. The Mobile lead sees a gap and sends **Backend a second round** straight away. It does not wait for UI. UI is not interrupted.
5. **UI** comes back. The Mobile lead reads it; Backend is still on its second round, so it waits.
6. Backend's second round comes back. Nothing is out. The Mobile lead **Finishes**: its report goes to the Director.
7. Meanwhile the **Web branch** went round once with "no" (back to the Web agent with what to fix), then "yes", back to the Director. The Director had already read it and waited for Mobile.
8. Mobile's report arrives. The Director could send any branch out again; it is satisfied, nothing is out, so it **Finishes**. The run ends with the result for the person.

## The rules

1. **Making someone a manager creates its department.** The moment the designer switches a person to manager, an empty department appears around it, named after it (the name can be changed). Its branches and their people are built inside it. Switching the role off removes the department, and is refused while the department still holds branches or people.
2. **Only the Director and managers can have branches.** An employee becomes a manager only when the designer makes it one in the factory's design; it is never promoted automatically. An ordinary employee has its single output as today and cannot open branches.
3. **A branch always ends back at the manager that sent the work.** Every loop closes.
4. **Branches run at the same time.** A manager starts only the branches the work needs; it never has to run them all.
5. **Each branch is its own loop, never one fork waiting on a join.** When any one branch comes back, its manager wakes at once with that result, while its other branches keep working. It can then send that branch out again, start another, steer one that is running (a message mid-step, as the Manager can today), or wait.
6. **Any number of rounds.** A branch can be sent out again as often as the work needs. Loops *inside* a branch still need round limits, as today, and the run's caps (handoffs, minutes, usage pauses) cover everything.
7. **A manager can Finish only when none of its branches is out.** Its Finish wakes its parent with its report. Only the Director's Finish ends the run.
8. **Departments.** An employee belongs to one branch only. It can appear in several steps of that branch, keeping one memory and its context, but never in two branches.
9. **Each branch keeps its own place**: its own step and its own round. Backend can be on round 2 while UI is on its reviewer.
10. **Managers nest to any depth.** A person inside the Backend branch can be made a manager too; its department then sits inside the Mobile department, under the Mobile lead.
11. **Who can message whom.** The Director can message anyone in the factory, at any depth, mid-step. A manager can message only its own department: the people in its own branches, including the departments nested inside them. It cannot message a sibling department, its parent or the Director; it reaches up only by escalating or by its Finish.

## Further details (confirmed by the owner, 6 Dec)

- **Escalations go to the nearest manager.** An employee that is stuck escalates to the manager of its branch; that manager can deal with it or escalate to its own parent. Today everything escalates to the Manager.
- **Permission requests** (when the team runs with prompts) go to the nearest manager first, then up, ending at the Director and the person, as today.
- **Notes.** The note edges that exist today ("What to look at closely") work from any manager to the people in its own department, and from the Director to anyone.
- **Questions to the person** ("Ask me" nodes) can sit in any branch. They wait for the person as today, and only that branch waits.

## Recovery: restarts, crashes, pauses and resumes

Branches multiply the moving parts, so recovery has to be exact, not best effort. A run must come back from any interruption in the same state it was in, with nothing lost, nothing done twice and nobody left waiting forever. This builds on what the engine already does (`src/factory-journal.js`, `src/factory-runner.js`, `specs/factory.md` §4.7): every change is an event appended to the run's journal and flushed to disk **before** it takes effect, the run is the fold of its events, `run.json` is only a cache, and effects are recorded as pending until an `effect-done` event says they happened.

**Everything branches add lives in the journal.** Which branches are out and which are back, each branch's current step and round, which manager is waiting on which branches, results that came back while their manager was busy and have not been read yet, messages sent down the tree, escalations and permission requests going up, and each manager's Finish: every one of these is an event, folded by `reduce()`. Nothing about branches lives only in memory. A new journal version is needed; runs written by the old version still replay.

**A server restart or crash, at any moment:**
- Every run is rebuilt by replaying its journal. Each branch resumes at its own step and round; each manager knows exactly which of its branches are out.
- People who were mid-turn are resumed in their own sessions (the conversation ids are journaled), with a recovery note saying what happened, as today.
- A branch that came back while its manager was mid-turn, or during the restart, is delivered to that manager once after recovery: never lost, never delivered twice.
- Effects (a worktree, a merge, a message) that were pending are finished exactly once; each is safe to repeat.
- A manager whose Finish was written but whose parent had not yet been woken wakes the parent once after recovery. A Finish that was not yet written did not happen.
- Waits, "Ask me" questions and escalations that were open stay open, with their timers taken from the events' own times, not from the clock.
- Caps and round counts carry over: a restart never resets them.
- With "Recover by itself after a crash" on, all of this happens without the person. Off, the run waits to be recovered by hand, as today, and nothing moves meanwhile.

**Two things at once:** two branches coming back at the same moment, or a return arriving while the manager is mid-turn, are queued and delivered in the order they were journaled. A manager's Finish is checked against the journal, so it is refused if a branch is still out, even if a return is in flight.

**Pauses and resumes** (by the person, by the Director, or by the usage limit):
- A pause holds the whole run: every branch, every department, every depth. "After the turns in progress" lets current turns end; "now" stops them, and they are resumed in their sessions later.
- Anything that comes back while paused (a branch return, a Finish, a PC step finishing) is journaled and delivered in order after the resume. Nothing starts while paused.
- Resume carries every branch on from its own place. A usage pause that resumes by itself when the usage window resets does the same.
- A pause or resume survives a restart: a run paused before a restart is still paused after it, and a resume written before a crash is honoured after it.

**Worker PCs:** a step running on a PC that drops or restarts is held and carried on (or restarted with a recovery prompt) when the PC is back, as today, and only its own branch waits; the other branches keep going.

**Tests that prove it:**
- A fault-injection test that kills the server at every kind of point in the example run (a branch going out, a return in flight, a manager mid-turn, Backend's second round starting, the Mobile lead's Finish, the Director's Finish, during a pause, during a resume) and checks that after recovery the run ends exactly as an uninterrupted run would, with no lost or doubled returns, messages, Finishes or effects.
- A replay test: rebuilding a branched run from its journal gives the same state as the live run, at every event.
- Pause and resume in each of those situations, including across a restart.
- An old-version journal (a run from before branches) replays and finishes unchanged.

## What changes where

| Place | Change |
| --- | --- |
| Words | "Manager" becomes **Director** everywhere a person reads it: editor, run view, roster, the workbench chat, notifications, the `factory_*` tool text, `factory_guide`, the crundi-factories skill. The stored roster id `manager` stays, so saved factories, running runs and older clients keep working. |
| Editor | A person in the roster, or a step on the canvas, can be switched to **Manager** (a role choice, off by default). Turning it on changes the node to a manager node (crown, its own Finish output, wired to its parent or on along its parent's branch) and **creates its department at once**: an empty frame around it, named after it, into which its branches and their people are drawn. Turning it off removes the department and is refused while the department still holds branches or people. Branches can be drawn only from the Director and managers: name it, and it ends back there. **Each manager-led department is drawn as its own contained flowchart:** a framed box around the manager and all of its branches, titled with the department's name and its manager, and its branches' returns are routed inside that frame back to the manager, never round the whole canvas. Only the manager's Finish leaves the frame: to its parent, or on to a step of its parent's branch (phase 7a, "A department's Finish can lead on"). Frames nest when managers nest. Today's palette and nodes stay. |
| Run view | The same frames as the editor. Each branch shows whether it is out or back, its round and its current step. A manager shows which of its branches are out. |
| Engine | Per-branch tokens: a manager can have several branches out at once, wakes on each return, and can dispatch again. Finish of a manager hands its report to its parent, or on to the next step of its parent's branch (phase 7a), instead of ending the run. |
| Validator | Branches start only at the Director or a person marked as manager, and every branch closes back to it; every manager's Finish goes to its parent or on to a step of its parent's same branch (phase 7a), and only the Director's to the Result; a manager with no branches is a warning; a manager set to forget (Memory "fresh") is a warning, since managers are recommended to remember; no employee in two branches; round limits on loops inside branches. |
| Tools | `factory_message` from the Director reaches anyone in the tree; from a manager it reaches only its own department (its branches and what is nested in them) and is refused, with the reason, for anyone else. The Director's tools work as the Manager's do today. |
| Docs and prompts | factory_guide, the factory_* tool descriptions, the crundi-factories skill, specs/factory.md and src/factory-prompts.js explain the Director, managers, departments and branches, and what they make possible: handing whole areas down to managers (see "What managers are for"); it is described, not recommended. |
| Clients | Web, PC client and Android show branched factories and runs. Older clients still run them and show the steps, without the branch grouping. |

## What managers are for

Managers are there to make one thing possible: handing a whole area of the work down to someone who runs it as its own sub-factory. The Director, or any manager, can give an area (mobile, web, backend, docs...) to a manager with its own department and let that manager plan it, split it across its branches, send branches out again as results come back, and report up once, with its Finish, when the area is done. The Director can then work from the managers' reports instead of following every person.

**Managers are recommended to remember.** A manager is best set up as someone who keeps their memory (the person's Memory setting on "keep", not "fresh"), so it holds the context of its area across rounds and across the reports coming back from its branches. This is a recommendation, and the setting stays the designer's choice:
- Making someone a manager sets their Memory to "keep" if it was not already; the designer can change it back.
- The editor says why next to the setting on a manager ("Recommended for managers: keeps the context of the department").
- The validator gives a warning, never an error, for a manager set to "fresh".
- factory_guide and the crundi-factories skill state the same recommendation.

Apart from this, the way managers are used is a capability, not advice. Nothing in the docs or prompts recommends using it or not; how a factory is laid out, and how much each Director or manager hands down, is up to whoever designs or runs it. A factory with no managers works exactly as factories do today.

The factory guide, the MCP tool descriptions, the crundi-factories skill, `specs/factory.md` and the Director's and managers' own prompts say plainly what managers and departments are, what they make possible (the paragraph above), and how they behave, with the example in this document. The Director's and managers' prompts also tell them what they can do with their branches and departments, so they know the option is there when they run.

## A department's Finish can lead on

Phase 7a. A manager's Finish may go back to its parent, as above, or **on to the next step of its parent's branch**. The department has finished its round; its report goes on to that step, and the branch carries on from there and comes back to the parent as any branch does. Something after the department can send it back for **another round of its department**.

The example (the card's, `scripts/fixtures/factory-finish-onward.json`): the Director sends **Web** to **Web lead**, a manager with the branches Shell and Panels. When both are back, Web lead's **Finish** goes on to **Web tester**, then **Approved?** (yes/no, answered by the tester):

- **yes**: back to the Director, as Web's return.
- **no** (round limit 2, with a note "What to fix"): back to **Web lead**, round 2 of its department.

How it behaves:

- Web lead's Finish is checked as before: refused while a branch is out or a return is unread. The Director is not woken by it; it keeps waiting for Web.
- In round 2 the department's own loops start afresh (the loop counts of the nodes inside it, their limits used and the no-progress check), and Web lead is told it is round 2 with the tester's note. The route back keeps its own count, so a third "no" is past the limit of 2 and goes to the Director as an escalation.
- Escalations and permission requests from Web tester go to the Director, as from any step of the Director's branch.
- The validator allows the Finish to go to the parent or on to a step of the parent's branch, never to End or Start and never out of that branch: "The Finish of "Web lead" must stay in "Director"'s branch "Web": go back to "Director", or on to a step of that branch."
- In the run view the department shows as finished with an "After Finish: Web tester" row inside its frame, live while the tester works, with the route back's rounds ("max 2", then "1 of 2").

**The journal.** Nothing new is written for it: the Finish is the manager's `handoff`. The folded run gains `deptDone` and `deptRounds`, and the history `dept-finish` and `dept-round` lines. The journal version stays 2.

**A downgrade.** A run of this shape started on this server and later replayed by an older server folds without `deptDone` and `deptRounds`; the onward Finish still walks on (the older engine already allows a Finish edge to any node), but the reset of the department's loops on a new round is missing there, so a round 2 counts its loops on from round 1. That case is not supported further: finish such a run on the server that started it. The one runner event of phase 7a, `autocompact-off` (a Claude Code without `--autocompact` started someone without it), is skipped by an older server's journal fold (its unknown-event case), so the run replays the same there except for that one line of its history.

## Today's factories

A factory saved before this change is a Director with a single branch: the decision, steps and join it has today, ending back at the Director. It loads, validates and runs exactly as before. Nothing needs migrating.

## Done when

- The example above can be drawn in the editor and runs end to end.
- In that run, Backend comes back while UI is still working, and the Mobile lead sends Backend a second round at once without waiting for UI.
- The Mobile lead's Finish reaches the Director only after both of its branches are back; the Director's Finish ends the run.
- An employee placed in two branches is refused by the validator, with the reason.
- An existing factory runs unchanged; an older client opens a branched run without breaking.
- "Director" is shown everywhere a person reads it; the guide and skill explain branches with this example.
- The recovery tests above pass: restarts, crashes, pauses and resumes at every point leave the run exactly as an uninterrupted run would.
- Phase 7a: the Finish onward example validates and runs end to end; a "no" sends Web lead's department its round 2 with its loops afresh; the recovery tests hold at each new point (K1 to K7 in `scripts/test-factory-branches-run.mjs`).

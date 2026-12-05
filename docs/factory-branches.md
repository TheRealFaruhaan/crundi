# Factory branches: a Director, managers and departments

Status: design agreed with the owner on 6 Dec 2026, not built yet. Kanban card: "Factory: branches (departments) in the default factory". Roadmap: Stage A, item A8 in `docs/redesign-plan.md`.

![The example factory: a Director with a Mobile and a Web branch; the Mobile lead is a manager, and its department (Backend and UI branches) is drawn as one framed flowchart whose returns stay inside the frame](assets/factory-branches.png)

## In one paragraph

A factory works like a company. At the top is the **Director**: today's Manager, renamed, whose chat sits in the workbench. The Director can send work down several **branches** at once. A branch is a department: a flow of steps exactly like a factory's flow today, ending back at whoever sent the work. Any employee inside a branch can have branches of its own; the moment it does, it becomes a **manager** of that sub-factory, with its own Finish that reports to its parent. Each branch is its own loop: when one comes back, its manager can send it straight out again while the others are still working. A manager reports up only when it is done and none of its branches is still out. The Director's Finish ends the run.

## Words

| Word | Meaning |
| --- | --- |
| **Director** | The top of the factory (called "Manager" today). One per factory. Its chat is the run's chat in the workbench; the person watches and talks to it. Its Finish ends the run. |
| **Manager** | Any employee that has branches. It is drawn and behaves like the Director node, at its own level: it sends work down its branches, gets their results back, and has its own Finish, which reports to its parent. |
| **Parent** | The Director or manager a manager reports to. |
| **Branch** | A named flow that starts at a manager (or the Director) and ends back at it. Steps, decisions, joins, waits, asks and loops inside it work as they do today. "Mobile branch", "Backend branch". |
| **Department** | The people in one branch. An employee belongs to one branch only. |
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

1. **Any agent can have branches**, the Director included. An employee with branches is a manager.
2. **A branch always ends back at the manager that sent the work.** Every loop closes.
3. **Branches run at the same time.** A manager starts only the branches the work needs; it never has to run them all.
4. **Each branch is its own loop, never one fork waiting on a join.** When any one branch comes back, its manager wakes at once with that result, while its other branches keep working. It can then send that branch out again, start another, steer one that is running (a message mid-step, as the Manager can today), or wait.
5. **Any number of rounds.** A branch can be sent out again as often as the work needs. Loops *inside* a branch still need round limits, as today, and the run's caps (handoffs, minutes, usage pauses) cover everything.
6. **A manager can Finish only when none of its branches is out.** Its Finish wakes its parent with its report. Only the Director's Finish ends the run.
7. **Departments.** An employee belongs to one branch only. It can appear in several steps of that branch, keeping one memory and its context, but never in two branches.
8. **Each branch keeps its own place**: its own step and its own round. Backend can be on round 2 while UI is on its reviewer.
9. **Managers nest to any depth.** A step inside the Backend branch could have branches of its own and become a manager under the Mobile lead.
10. **Who can message whom.** The Director can message anyone in the factory, at any depth, mid-step. A manager can message only its own department: the people in its own branches, including the departments nested inside them. It cannot message a sibling department, its parent or the Director; it reaches up only by escalating or by its Finish.

## Further details (confirmed by the owner, 6 Dec)

- **Escalations go to the nearest manager.** An employee that is stuck escalates to the manager of its branch; that manager can deal with it or escalate to its own parent. Today everything escalates to the Manager.
- **Permission requests** (when the team runs with prompts) go to the nearest manager first, then up, ending at the Director and the person, as today.
- **Notes.** The note edges that exist today ("What to look at closely") work from any manager to the people in its own department, and from the Director to anyone.
- **Questions to the person** ("Ask me" nodes) can sit in any branch. They wait for the person as today, and only that branch waits.

## What changes where

| Place | Change |
| --- | --- |
| Words | "Manager" becomes **Director** everywhere a person reads it: editor, run view, roster, the workbench chat, notifications, the `factory_*` tool text, `factory_guide`, the crundi-factories skill. The stored roster id `manager` stays, so saved factories, running runs and older clients keep working. |
| Editor | Draw a branch from any agent: name it, and it ends back at that agent. An employee with branches turns into a manager node (crown, its own Finish output) that is wired to its parent. **Each manager-led department is drawn as its own contained flowchart:** a framed box around the manager and all of its branches, titled with the department's name and its manager, and its branches' returns are routed inside that frame back to the manager, never round the whole canvas. Only the manager's Finish leaves the frame, to its parent. Frames nest when managers nest. Today's palette and nodes stay. |
| Run view | The same frames as the editor. Each branch shows whether it is out or back, its round and its current step. A manager shows which of its branches are out. |
| Engine | Per-branch tokens: a manager can have several branches out at once, wakes on each return, and can dispatch again. Finish of a manager hands its report to its parent instead of ending the run. |
| Validator | Every branch closes back to its manager; every manager's Finish goes to its parent and only the Director's to the Result; no employee in two branches; round limits on loops inside branches. |
| Tools | `factory_message` from the Director reaches anyone in the tree; from a manager it reaches only its own department (its branches and what is nested in them) and is refused, with the reason, for anyone else. The Director's tools work as the Manager's do today. |
| Clients | Web, PC client and Android show branched factories and runs. Older clients still run them and show the steps, without the branch grouping. |

## Today's factories

A factory saved before this change is a Director with a single branch: the decision, steps and join it has today, ending back at the Director. It loads, validates and runs exactly as before. Nothing needs migrating.

## Done when

- The example above can be drawn in the editor and runs end to end.
- In that run, Backend comes back while UI is still working, and the Mobile lead sends Backend a second round at once without waiting for UI.
- The Mobile lead's Finish reaches the Director only after both of its branches are back; the Director's Finish ends the run.
- An employee placed in two branches is refused by the validator, with the reason.
- An existing factory runs unchanged; an older client opens a branched run without breaking.
- "Director" is shown everywhere a person reads it; the guide and skill explain branches with this example.

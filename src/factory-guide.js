/**
 * factory-guide.js — how to write a factory as JSON, for a Claude chat or
 * terminal asked to build one. Returned by the factory_guide MCP tool and
 * shipped as the factory-builder skill.
 *
 * Kept in step with src/factory-model.js (normalizeFactory, validateFactory).
 */

export const FACTORY_GUIDE = `# Building a Crundi factory

A factory is a reusable team for large pieces of work: a Director (a chat the
person watches) and employees with personas, wired as a flow of steps and
decisions. Runs start from a change request (CR), work in their own git
worktree, and end with the Director presenting the result for the person to
merge. Factories are global; any project can run one.

The Director is the top of the factory (stored id "manager", kept for older
factories and clients; it used to be called the Manager). The word "manager"
now means something else: an employee who has been given a department and
branches of their own (see Managers, departments and branches).

Workflow:
1. Ask the person what kind of work it is for and how their team works, if
   they have not said. Keep it simple: 3 to 6 people is plenty.
2. Write the definition (below), call factory_validate, fix every error, and
   consider the warnings.
3. Save it with factory_save. Positions are laid out for you when you leave
   them out. Tell the person they can open it in the Factories tab to adjust.
4. Only start it (factory_start) or add triggers (factory_triggers) if they
   ask.

## The definition

{
  "name": "Feature team",
  "description": "What it is for. /skill-name mentions work here.",
  "settings": { ... },          // all optional, see Settings
  "roster": [ ... ],            // the people; must include id "manager" (the Director)
  "nodes": [ ... ],             // the flow
  "edges": [ ... ]              // connections
}

Ids: letters, digits, _ and -, unique. The Director's roster id is always
"manager", and its node has type "manager": write
{ "id": "manager", "name": "Director", ... } in the roster.

### Roster
{ "id": "dev", "name": "Developer", "persona": "…how they work, what they care about…",
  "model": "" | "sonnet" | "opus" | "haiku", "effort": "" | "low" | "medium" | "high",
  "memory": "keep" | "fresh",   // fresh: a new session every visit (good for reviewers)
  "skills": ["frontend-design"],// skills they should use (names, without /)
  "presets": ["packages"],      // extra permissions for this person (see Settings)
  "tools": { "allow": ["Bash(docker compose up:*)"], "deny": ["Edit", "Write"] } }
Reviewers and researchers usually get "deny": ["Edit","Write","MultiEdit","NotebookEdit"].
Only for a manager (see Managers, departments and branches), two more
optional fields: "role": "manager" and "department": "Mobile" (the
department's name; defaults to the person's name).

### Nodes
Every node: { "id", "type", "label" }. Types:
- start: exactly one. The CR enters here. Connect it to the Director.
- manager, without "employeeId": the Director's node, exactly one. Outputs
  "out" (optional: to the first step) and "finish" (required: to End). It
  decides when the work is done. With "branches" its outputs are the branch
  ids instead of "out" (see Managers, departments and branches).
- manager, with { "employeeId": "mobile" }: a manager's node (a roster entry
  with "role": "manager"). Optional; same section.
- employee: { "employeeId": "dev" }. One output "out". The same person may
  appear in several nodes (same memory).
- decision: { "decision": { "kind": "yesno" | "one" | "many", "question": "…",
  "options": [{ "id": "ui", "label": "UI" }], "answeredBy": null | "manager" | rosterId,
  "review": false } }.
  Outputs: yesno -> "yes", "no"; one -> each option id; many -> each option
  id plus "none". "many" fans out in parallel and needs a matching Join.
  Decisions are answered by whoever arrives (an employee or the Director
  answers in the same handoff). After a Join, a Wait or Start, set answeredBy.
  "review": true on a yes/no makes it a review gate: "no" needs an open
  blocking finding, "yes" needs none left open.
- join: { "join": { "forkId": "<the many-decision id>" } }. Output "out".
  Waits for the branches that actually started.
- ask: { "ask": { "prompt": "Ship it?", "replies": [{ "id": "go", "label": "Go" }] } }.
  Asks the person (notification) and waits. Each reply is an output.
- wait: { "wait": { "kind": "time" | "until" | "command" | "signal",
  "minutes": 10, "at": "07:30", "command": "gh run watch --exit-status",
  "every": 60, "timeout": 60, "what": "the deploy" } }.
  time and until have one output "out"; command and signal have "done" and
  "timeout". A command wait runs in the worktree until it exits 0.
- end: exactly one. Only the Director's "finish" reaches it.

### Edges
{ "id": "e1", "source": "a", "sourceHandle": "yes", "target": "b",
  "maxRounds": 3, "requireNote": true, "noteLabel": "What to change" }
- sourceHandle is the output name ("out" when the node has one output).
- Every output must be connected (the Director's "out" is optional).
- Every loop needs a round limit: put "maxRounds" on the edge that goes back.
  When it runs out the Director is told why and decides.
- requireNote: whoever takes this route must write the note (e.g. review
  feedback going back to the developers).
- Note edges carry instructions without moving the work:
  { "id": "n1", "kind": "note", "source": "manager", "target": "reviewNode",
    "noteLabel": "What to check" } (from an agent node to an agent node).

### Settings (all optional)
{ "managerMode": "normal" | "bypass",     // the Director's mode; bypass: the Director runs unchecked
  "teamMode": "ask" | "bypass",           // bypass: employees too (recommend it when the Director is bypassed)
  "presets": ["git-read","tests"],        // everyone may: git-read, tests, packages, web
  "rules": ["Bash(make e2e:*)"],          // more allow rules for everyone
  "managerRules": true,                   // the Director may grant standing rules
  "gatekeeper": { "enabled": false, "model": "haiku" },
  "mergeMode": "ask" | "auto",
  "autoRecover": false,
  "setupCommand": "npm ci",
  "caps": { "maxHandoffs": 200, "maxMinutes": 480 },
  "crTemplate": [ { "id": "goal", "label": "Goal", "hint": "…", "required": true, "list": false } ] }
Leave crTemplate out for the default (Goal, Current situation, Expected
result, Done when, Out of scope, Constraints and references).

## Rules the validator enforces
- One Start, one Director, one End; Start -> Director; the Director's
  finish -> End.
- Every node reachable from Start, and every node can get back to the
  Director (so the run can always finish).
- Every output wired; every loop has a round limit somewhere on it.
- A many-decision has exactly one Join, and its branches meet only there.
- Decisions after a Join, Wait or Start name who answers.
- With managers: a branch starts only at the Director's or a manager's node
  and closes back at the same node; an employee belongs to one branch only
  (refused, with the reason); a manager's finish goes to its parent's node
  and only the Director's reaches End; loops inside a branch still need a
  round limit; the manager role cannot be removed while its node has
  branches. Warnings, not errors: a manager with no branches, and a manager
  with "memory": "fresh".

## Managers, departments and branches
Described so you know it exists and can build it when asked; it is not a
recommendation either way. A factory without managers or branches works
exactly as before (it is a Director with one branch) and nothing is
migrated.

Any employee can be made a manager in the design. A manager has a department
(its own part of the factory) and branches: named flows that start at its
node and end back at it. Only the Director and managers can have branches.
This makes it possible to hand a whole area (mobile, web, docs) to someone
who runs it as its own sub-factory and reports up once, when it is done.

The shapes:
- Roster: { "id": "mobile", "name": "Mobile lead", "role": "manager",
  "department": "Mobile", "memory": "keep" }. "department" defaults to the
  person's name. The Director is the entry with id "manager" and needs no
  role.
- Node: { "id": "lead", "type": "manager", "employeeId": "mobile",
  "label": "Mobile lead", "branches": [ { "id": "backend", "name": "Backend" },
  { "id": "ui", "name": "UI" } ] }. The Director's node (type "manager", no
  employeeId) may have "branches" too. Without "branches" a node has the
  single "out" output as before.
- Each branch is an output of that node, named by the branch id:
  { "source": "lead", "sourceHandle": "backend", "target": "parts" } starts
  the Backend branch, and the branch's last step has an edge back to "lead".
- "finish": the Director's goes to End. A manager's goes to its parent's
  node (the manager node whose branch it sits in):
  { "source": "lead", "sourceHandle": "finish", "target": "manager" }.

Example:
- Director, branches Mobile and Web.
  - Mobile branch -> Mobile lead (a manager), branches Backend and UI:
    - Backend branch -> "Which parts?" (many: api, data, sync) -> API /
      Data / Sync -> Join -> back to the Mobile lead.
    - UI branch -> UI agent -> UI reviewer -> back to the Mobile lead.
    - Mobile lead finish -> Director.
  - Web branch -> Web agent -> Web reviewer -> "Approved?" (yes/no); no ->
    Web agent (maxRounds 3, requireNote); yes -> back to the Director.
- Director finish -> End.

In a run:
- Someone at a manager node with branches sends work in factory_handoff:
  "send": [ { "branch": "<id or name>", "message": "<what this round is for>" } ].
  Several branches may go in one call; they run at the same time, each its
  own loop.
- The manager is woken on each return, one at a time, in the order they came
  back. It may send that branch out again (a new round), send another, or
  hand off with only a summary to keep waiting.
- "finish": true is refused while one of its branches is out or a return is
  unread. A manager's Finish wakes its own manager; only the Director's
  Finish ends the run.
- factory_message: the Director may message anyone; a manager only the
  people in its own department, nested departments included (anyone else is
  refused, with the reason). Escalations and permission requests go to the
  nearest manager, then up.
- An Ask me holds only its branch; a pause holds the whole run.
- Each round of a branch works in its own folder (a workspace cut from its
  manager's) and is merged back when it returns; a merge conflict is told to
  the manager with that return and stops nothing.
- A manager that is waiting may still send another branch out. A new round
  starts the branch's own loops afresh.

The one recommendation: give a manager "memory": "keep", so it holds the
context of its department across rounds.

## Shapes that work
In these, Director is the node of type "manager".
- Solo: Start -> Director -> dev -> Director (maxRounds 5), Director finish -> End.
- Build and review: Director -> dev -> reviewer -> "Approved?" (yes/no,
  review: true, answered by the reviewer); no -> dev (maxRounds 3,
  requireNote); yes -> Director.
- Parallel: Director -> "Which parts?" (many: ui, api) -> fe / be -> Join ->
  Director (maxRounds 5).
- Plan first: Director -> "Needs a plan?" (yes -> planner -> Director, maxRounds 2).
- Ship gate: ... -> "Ship it?" (ask) -> go: Director; hold: Director.
- CI gate: dev -> wait (command: "gh run watch --exit-status", timeout 30)
  -> done: reviewer; timeout: dev (maxRounds 2).

## Triggers (factory_triggers, only when asked)
schedule (at, days), kanban (a card enters a column) or webhook (a public URL,
e.g. Grafana alerts or CI). For webhooks: webhook.auth "key" (the URL key) or
"signature" (HMAC-SHA256 of the body with the trigger's secret; Grafana:
signatureHeader "X-Grafana-Alerting-Signature", timestampHeader
"X-Grafana-Alerting-Signature-Timestamp"); webhook.idempotency names what
makes a repeat ("{{payload.groupKey}}"); the CR reads the call with
{{payload.some.path}} (arrays by index). ifBusy "manager" passes calls that
arrive during a run of the same factory to its Director, marked mid-run.
needsCards "todo" only starts a run when To do holds a card (an empty
column skips it, queued firings too): set it on a "next card" chain (a
kanban trigger on Done that works the top of To do) so it stops when the
board runs out instead of waking a Director with nothing to do.

Factories suit large features and new projects carried from start to
finish; everyday changes are better done in a normal chat.
`;

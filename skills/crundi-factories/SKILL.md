---
name: crundi-factories
description: Build a Crundi factory — a reusable AI team (a Director plus employees with personas, wired as a flow of steps, decisions, parallel branches, review loops, waits; employees can be made managers with departments and branches of their own) that takes a large feature or a new project from a change request to a merged result in its own git worktree. Use when the crundi MCP server is connected and the person asks to create, design, change or start a factory, a team, a pipeline of agents or a "workflow of Claudes", or to add a trigger that starts one (a schedule, a kanban column, a webhook).
---

# Crundi factories

The tools are `mcp__crundi__factory_*`. **Call `factory_guide` first**: it is the full reference (the JSON format, node and edge types, settings, managers and branches, what the validator enforces, shapes that work). This file is the judgement around it.

The top of a factory is the **Director** (stored id `manager`, kept for older factories and clients): the chat the person watches and talks to, and the one whose Finish ends the run. It used to be called the Manager. The word "manager" now means something else: an employee who has been given a department (see "Managers, departments and branches").

## Is a factory the right thing?

A factory pays off for large, multi-part work carried from start to finish: a new feature across UI and server, a new project, a migration with review. Each run costs several chats and many turns. For a bug fix, a small feature or a question, say so and suggest doing it in a normal chat instead.

## Building one

1. Find out how the person's team works, if they have not said: who plans, who builds, who reviews, what must be checked before it ships. Mirror that; do not invent extra roles. Three to six people is plenty.
2. Write personas the way you would brief a colleague: what they own, how they work, what they never do. Give each person the skills that fit their job (`skill_list` shows what this machine has) and narrow permissions: reviewers and researchers read only. Each person may also have `"autocompact"`: a whole number of tokens from 100000 to 1000000 at which their chat compacts (Claude Code's `--autocompact`, on every start, resume and recovery of their chat); leave it out for Auto, Claude Code's own. It suits a manager or a long-lived reviewer on a large window. A size past the model's window is a warning; a Claude Code without the flag starts the person without it, and the run's history says so.
3. Every loop needs a round limit. Review loops go back with a required note ("What to change") and a yes/no decision marked as a review gate.
4. `factory_validate` until there are no errors; read the warnings. Then `factory_save`. Positions are laid out for you.
5. Tell the person it is saved and that they can open it in the Factories tab to adjust it. Copying a provided template and changing it is often quicker than starting from nothing (`factory_list`).

## Managers, departments and branches

This is described here so you know it exists and can build it when asked. It is not a recommendation either way: how a factory is laid out, and how much the Director hands down, is up to the person. A factory without managers or branches works exactly as before (it is a Director with one branch), and nothing is migrated.

- Any employee can be made a **manager** in the design: `role: "manager"` on their roster entry, and optionally `department: "<name>"` (defaults to their name). A manager sits on a node of type `manager` with their `employeeId`; the Director's node is the one of type `manager` with no `employeeId`.
- A manager has a **department** and **branches**. A branch is a named flow that starts at the manager's node and ends back at it: the node lists `branches: [{ "id", "name" }]`, each branch id is an output of that node, and the branch's last step has an edge back to the same node. Only the Director and managers can have branches.
- Branches run at the same time, each its own loop. The manager sends them with `factory_handoff` (`send: [{ "branch", "message" }]`), is woken on each return, one at a time, and may send a branch out again for another round. It can finish only when none of its branches is out and every return has been read. A manager's Finish reports to its own manager (its parent), or hands on to the next step of its parent's branch (a tester, a decision) when it is wired so; only the Director's Finish ends the run. Sent back to the manager after that (a "no" with a round limit), the department starts its next round, its loops afresh.
- What it makes possible: handing a whole area (mobile, web, docs) to someone who runs it as its own sub-factory and reports up once.
- Each round of a branch works in its own folder (a workspace cut from its manager's), merged back when it returns; a merge conflict is told to the manager with that return and stops nothing.
- The Director may message anyone (`factory_message`); a manager only the people in its own department, nested departments included. Escalations and permission requests go to the nearest manager, then up.
- The validator refuses an employee placed in two branches, a branch that does not close back at the node it started from, and a manager's Finish that leaves its parent's branch (it goes back to the parent or on to a step of that branch, never to End). Loops inside a branch still need a round limit. A manager with no branches is a warning.
- **The one recommendation: let a manager keep its memory** (`"memory": "keep"`), so it holds the context of its department across rounds. A manager set to `"fresh"` gets a validator warning.

The example in `factory_guide`: the Director has a Mobile branch, run by the Mobile lead (a manager) with a Backend branch ("Which parts?" fanning out to API, Data and Sync, a Join, back to the Mobile lead) and a UI branch (UI agent, UI reviewer, back to the Mobile lead), and a Web branch (Web agent, Web reviewer, "Approved?" looping back with a round limit, then back to the Director). A second example there has a department's Finish leading on: Web lead (Shell and Panels) finishes on to Web tester and "Approved?"; no sends Web lead's department round 2 (round limit 2, with a note), yes goes back to the Director.

## Starting and triggers

Start a run (`factory_start`) or add a trigger (`factory_triggers`) only when asked. A run starts from a change request: a title plus the factory's CR sections (by default goal, current situation, expected result, done when, out of scope, constraints). Ask for what is missing rather than guessing: "done when" is what the reviewers and the Director hold the work to.

For a webhook trigger (alerts such as Grafana, CI): prefer `webhook.auth: "signature"` when the sender can sign (Grafana's contact point has HMAC Signature: set signatureHeader `X-Grafana-Alerting-Signature` and timestampHeader `X-Grafana-Alerting-Signature-Timestamp`), set `webhook.idempotency` to the field that identifies a repeat (`{{payload.groupKey}}` for Grafana), and write the CR with `{{payload.…}}` placeholders. Missing fields come out empty, never an error, and the Director always gets the full request. Leave `ifBusy` as `"manager"` (the Director's stored id) so calls that arrive mid-run reach the running Director. Saving returns the URL and secret: give them to the person.

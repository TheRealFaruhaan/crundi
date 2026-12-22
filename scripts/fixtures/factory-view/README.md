# Factory view fixtures (phase 7a)

The shapes of `docs/build/redesign-7a.md` 1.5, as the clients receive them. Web (WS, PB1) and
Android (A1, A2) draw from these and test against them; `scripts/test-factory-view.mjs` will hold
`src/factory-view.js`'s output equal to them. Round 0: written by hand from the spec; round 2: produced by `src/factory-view.js` (`node scripts/test-factory-view.mjs --write`), except the r7 files, the approved mockup's run, which stay hand-written and are held to the same shapes. Words carry no clock times (the server's time zone is not the person's): times are in `at`, `finishedAt` and `since`.

Every file is `{ about, now, ... }`. `now` is the server clock the file was taken at (ms), so a
client's test formats live timers the same way every time: a timer reads `now - since`.

| File | What it holds |
| --- | --- |
| `r7-running.json` | `{ status, view }`: the approved mockup's run r7, running (the tree of `#bench` and the phone `#run`) |
| `r7-paused.json` | the same run paused: no `since` anywhere, live dots as `parked`; nothing ticks |
| `finish-onward-after.json` | the Finish onward example (`../factory-finish-onward.json`): Web shell finished, Web tester at work |
| `finish-onward-round2.json` | the same after Approved? said no: Web shell's round 2, Shell out as round 2 |
| `branched-finished.json` | the Mobile/Web example (`factory-fixtures.mjs` `branched()`) finished, the decision waiting |
| `waiting-kinds.json` | one of each `view.waiting` kind, in the server's order (a permission in a folder, the Director's own request) |
| `department-escalated.json` | Web lead escalated instead of finishing: the department `escalated`, round 1 |
| `list-rows.json` | `GET /api/factory-runs` rows: `view` with only `short`, `line`, `lineTone`, `working`, `figures` |
| `definition-tree.json` | `GET /api/factories/get`'s `tree` (no `state`), `autocompactSizes`, `modelWindows` |
| `kanban-tasks.json` | `GET /api/kanban` tasks with `run` (capability `kanban-card-run`) |
| `waiting-on.json` | the Director chat's `waitingOn` of kind `factory` |

Details the spec leaves open, fixed here (round 0):
- `figures.since` is present only while the run's clock runs. It is the moment the clock would read
  zero (`now - elapsedMs`, paused time left out), so a client shows `Date.now() - since` while it
  runs, and `elapsedMs` still when `since` is absent. A row's `state.since` and an `out[].since` are
  read the same way: a mono timer `Date.now() - since`, still (no timer) when absent.
- `returns[].what` is `"Finish"` (a department's Finish), `"Return"` (a branch back) or
  `"Escalation"`.
- `out[].of` is the most rounds a department's branch may take (its first, plus the round limit of the route back into it), `0` for none ("round 2" vs "round 2 of 3"). For a branch into a department, `round` is the department's round. `dept` is absent for the Director's own branches.
- A branch of the Director (or of a manager) that leads to a department is drawn as the department's
  row itself (`kind: "department"`), with no branch row above it, as the mockup draws Web shell.
- Tree rows inside a department (its manager, its branches and its `after` row) have the
  department's row as `parent`; that is the department frame. A row's `level` is its indent.
- The `after` row ("After Finish: Web tester") stays inside its department's frame in every state:
  `idle` with a `tag` ("max 2") before the Finish, `live` while the step after it works, and
  `tag` "1 of 2" once a no has used a round.
- `kanban-tasks.json` `run.tone` is `""` running, `"warn"` waiting on you, `"bad"` failed, `"over"`
  finished or stopped (O3's dot colours); `run.short` is the run's short name (`r7`).

Round 3 (UAT round 1):
- `short` ("r7") is the server's: the run's place among its factory's runs, oldest first, on the summary, its `view`, each list row, a card's `run` and the Director chat's `factory` info. Clients show it as it comes and never derive one.
- Tree state dots follow the spec's rule: `live` working, `warn` waiting on the person, `idle` (`--t3`) done, with the tick, `parked` (hollow) not started and still (a Wait step, a paused run). Nothing done is green.
- Tree order (D-a, 1.5.3): the Director, then its branches in its fork's order, each department in its branch's place with its manager, its own branches and its After Finish row under it.
- `departments[].state` may be `escalated` (its manager escalated instead of finishing; `round` at least 1).
- A stopped, failed or crashed run has `out: []`.
- Waiting permissions carry `cwd` when the command says where it runs (`cd apps/web && …`; `mono` is then the command without the cd, and `why` starts "In apps/web."). The Director's own request in its chat is a permission item with `id: "own:<requestId>"`, `own: true`, `canRule: false`: the same `permission` action answers it, once.
- Ask items carry `head`, `why` and `branch: { home, id, name }`; no `other` or `skip` (today's Ask me takes one of its replies and an optional note).
- `figures.since` is worked out from the clock alone (its start minus the time before), so it is the same value on every answer while the clock runs.
- A `waitingOn` of kind `factory` has `target: { runId, id }`, `id` being the permission's `id` or the
  ask's `tokenId`.

Round 4 (UAT round 2):
- `working` (on the view and on each list row's `view`): true only while somebody is at work on a step of
  the run, that is while some step's dot is `live`. False when only a Wait, an Ask me, a permission or a
  join is out, while the run is paused, finishing or over. A client's pulse on a run follows it and
  nothing else. Optional: absent from an older server.
- A department's row (and its `after` row) is `live` only while somebody inside it is at work, and
  `parked` while its branches only wait. A step whose person is not in a turn (waiting for a seat or a
  PC, or the Director resting) is `parked`.
- `waiting` is `[]` on a run that is over, and holds only the `crash` item on a crashed run.

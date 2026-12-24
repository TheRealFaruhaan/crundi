# Build spec: Redesign phase 8, delivery 4a (the PC client's Kanban, Factory, Git and Files)

Base `498a0657` (the run's branch). Part A and delivery 1 are in `redesign-8.md`, delivery 2 in `redesign-8-2.md`; their rules hold here and are not repeated. **W** is `src/webapp-html.js`, **V** `app/vendor/`, **DSJ** `V/crundi-ds.js`, **CSS** `src/design-system/`, **DS** `docs/design-system.md`, **FF** `tools/factory-flow/src/`, **R7a** and **R7b** `docs/build/redesign-7a.md` and `-7b.md`, **A** `android/app/src/main/java/mv/obitech/crundi/ui/`. Sizes, colours and words are in DS, R7a and R7b and never repeated: "R7a 3.3.3" is where they are.

Written from the code on the base, before deliveries 1 to 3 have joined. Native places are named **by file and function**. If a name here is gone, `git log -S<name>` finds where it went.

**Android has already done this once.** `A/planning/` and `A/workspace/{git,files}/` are the same screens drawn by a native toolkit from the same rules. Where the web leans on the DOM (React Flow, CodeMirror, ResizeObserver), read the Kotlin first; for look, words and order the web wins.

## 0. Questions

### 0.1 For the owner

None. What he sees was decided in phase 7 (R7a 0.1, R7b 0.1 and 0.3) and in the two approved mockups.

### 0.2 For the Director

Numbered K, so they do not meet the numbers of deliveries 3 and 4b, written at the same time.

**Director, 23 Dec.** K1, K2, K4, K5, K6 as recommended. **K3** yes, with one condition: the client today shows a question as it stood at a past moment, so that is not lost. The PC client reads the run's journal from the server (`from`): derive the open questions and permissions at that moment from its events, beside the history lines; only if the events truly cannot say it does it go to the owner. **K7**: three columns as on the web; the web is out of scope and the two stay alike.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **K1** | Who does what? By size in Kotlin the four are about Kanban 1,300 lines, Factory 11,900, Git 6,000, Files 4,300. Part A gives N the whole Factory: half of the delivery | **N**: the flow model, the canvas, the editor, Dry run, the run screen and its detail. **P1**: Kanban, the Factories list with start, triggers and cleanup, then Files. **P2**: Git, then the Factory panel and the factory's cards. About 8,000 lines each (section 2) |
| **K2** | The editor's local validator (`valid.rs`, 1,185 lines) is from before branches: it calls a factory with departments wrong | Delete it. The server checks every save and sends the problems back, as Android does. The list is then at most the autosave (1.2 s) and one request behind; "Start a factory" waits for the save. The other way is a port of `validateFactory` with branches, held by `validate-golden.json`: exact, and a second copy to keep up for ever |
| **K3** | Dry run and replay use a port of the engine from before branches (`engine.rs` 1,070, `journal.rs` 192) | Delete both. Dry run goes through `POST /api/factories/dry-run`, as on Android. Replay is worked out from the run's history lines, as Android's `replayRun` and `ReplaySeats` do, held by `factory-replay.json`, which drives the real engine at random. (See the Director's condition above.) At a past moment Android's canvas shows who was at work and which branches were out, but not a question as it stood then. Android passed UAT with this |
| **K4** | Part A lists "tags" for Kanban | There are none: not in `src/kanban-store.js`, on the web, on Android or in DS. Struck from the delivery. If the owner wants them it is a new feature for every client |
| **K5** | A transcript's own header (`factories/cp_head.rs`, 541 lines) copies the old chat page | Delete it once delivery 2's chat header stands. A transcript is `ChatPane` with that header and a way back in front ("‹ Canvas", "‹ Tree"). Rename, Stop Claude and Secrets are in its "…"; a waiting secret is a row of `view.waiting` and in "Things waiting on you" |
| **K6** | gpui-component 0.10 has a diff view of its own (`gpui_component::diff`) | Not used. It reads a patch as text; ours draws the server's parts (`parts=1`), with lines to choose, Stage on each change, and R7b's look. Delivery 2's `diff_view` stays for a chat's short diffs |
| **K7** | The editor's columns are 208, canvas, 380. At the client's smallest window (800) the canvas keeps about 150, on the web too, which folds only on a phone | Under 900 of the tab's width the side panel lies over the canvas and closes with Esc. Small, and right for the web as well: if you agree, give the web the same rule, so the two stay alike. If not, the PC keeps three columns as the web does |

**Ported on 24 Dec (e987cbfb):** `core/src/flow/{tree,model,route,words,tidy,live,replay}.rs`, `git_lanes.rs`, `git_graph.rs`. A moment's open questions and permissions come from `flow::replay::open_at` (K3). What the journal cannot say, and the replay therefore leaves out: the Director's own requests; whether a permission waited on the person or on a manager; a question asked before the first line the server sends. N5 builds on `flow/tree.rs`, N6 on the rest; neither is written again.

**A panel is given its project** (24 Dec, `redesign-8-windows.md` section 6): a store is found by project, a view is given its project, nothing under a panel calls `shell::project(cx)`. A panel may stand in a window of its own while another project is open in the main one. "Is it seen" asks whether its window is **visible**, not whether it is active.

**The web's repairs of 24 Dec that the PC client follows here:** a merge commit against its second parent lists that side's files (`against` on `/api/git/show`, capability `git-asked-on`; `compare` on an older server); cherry-pick and revert send `on`, a `stale` answer is asked again; the diff's view tools fold into "…" before Discard and Stage shrink; a tiled file window keeps Fill and Close (240 at least); a run on a narrow card keeps its number and "…", its words go to the tooltip; "Use main" without 's.

**For the joining of the canvas and the editor** (24 Dec, the Tech lead's reading of cloud jobs G and J; the repairs themselves are cloud job L): `EditStore` stays the one owner of a factory, with version, save and conflict; the canvas's `Source` is given it and hands edits back, and a save's answer never goes through `set_factory`, which empties the undo (G15). A Reload lets go of what the canvas holds; nothing is edited in a Dry run (G16). "Step" on the ground opens the Team pane, as today (G20). C/demo.rs goes when the screens show the canvas (G19). `Front` is kept by window, and a run's minutes tick while a window that shows it is **visible**; only the 60 s read wants an active one (J6, J7; `redesign-8-windows.md`). Git: `lib.rs` hands `git` and `git-op` events to `git::store::event`, the store is reset at sign-out, the tab draws `branches::layer` (job H).

## 1. What is in it

| Item | Where |
| --- | --- |
| Kanban as rebuilt in 7a: board, **List**, media, **a run on a card**, Move to, one Edit | 6 |
| Card 1d6f7686, todo 64851947: Factory branches | 7 to 9 |
| Todo fe2e4a70: Fable in both model lists and kept through an edit; "Director"; `factory-branches` | 8.5, 8.7 |
| Todo b8399a18, second half: failed turns with their reason in a run's timeline | 9.4 |
| A department's Finish onward; auto-compact per employee; a person's permission; Dry run; run view | 8, 9, 10 |
| 7b: Git with several repositories, graph, branches, stashes, tags, conflicts, compare, history, blame | 11 |
| 7b: Files' tree, tabs, windows, search, viewer, editor | 12 |
| Card 9a8c100b (factory panel stale after a switch) | done in delivery 2; its look here, 10 |

Not here: Notes, Mind map, Schedule and the Media **tab** (4b). Kanban's and the CR form's media dialog keeps its behaviour and takes the shared dialog.

## 2. Parts, files and owners

A file has one owner in the delivery. What you need in another's file, ask its owner in the handoff.

**24 Dec: these parts are cloud jobs** (`redesign-8-cloud.md`, "The third batch"), so that they do not wait for the owner's PC. That file gives each job its files; where it differs from this table, it is right.

| Part | Owner | Files | Waits for |
| --- | --- | --- | --- |
| **N5** Split and seams | N; what is left: **cloud job R**, `open_view` in T | `crates/planning/src/lib.rs`; `planning/src/factories/mod.rs`; new `factories/{store,words}.rs`; the empty files of 3.5; new pure files `core/src/flow/{mod,tree,edit}.rs`; `crates/widgets/**` for 4 | delivery 3 joined |
| **P1e** Kanban | **cloud job S** | `planning/src/kanban/**` (new `bar.rs`, `list.rs`, `pages.rs`, `menus.rs`, `dlg.rs`; `ask.rs` goes), `planning/src/media.rs`, `test/planning/{kanban,kanban-look,drops}.mjs` | N5 |
| **P2f** Git | **cloud job U** (its parts were H and M) | `crates/workspace/src/lib.rs` (hooks); `workspace/src/git.rs` → `git/**`; `diff.rs` → `git/diff/legacy.rs`; `diffview.rs` (deleted at the end); `core/src/git*.rs` once ported; `test/workspace/git.mjs` (new) | delivery 3 joined |
| **N6** Canvas | done by job G but for showing it: cloud job AB, later | new `core/src/flow/{model,route,words,tidy,live,replay}.rs`; new `factories/canvas/**` | N5 |
| **N7** Editor | cloud job AB, later | new `factories/editor/**`; `factories/{edit,parts,model,valid,engine,data}.rs` (deleted); `test/planning/factory-editor.mjs` (new) | N6 |
| **P1f** Factories list | cloud job AA, later | new `factories/{list,start,triggers,cleanup,secrets}.rs`; `factories/dlg.rs` (deleted); `test/planning/factories.mjs` | N5, P1e |
| **N8** Run | cloud job AD, later | new `factories/{run,detail,follow,transcript}.rs`; `factories/{view,journal,cp_head}.rs` (deleted); `test/planning/factory-run.mjs` (new) | N7, P2g's cards |
| **P2g** Panel and cards | cloud job AC, later | new `factories/{panel,cards,run_tree}.rs`; `test/planning/factory-panel.mjs` (new) | P2f, N6 |
| **P1g** Files | **cloud job T** | `workspace/src/files.rs` → `files/**`; `workspace/src/wins.rs`, `frames.rs`; `core/src/files.rs` (new, pure); `test/workspace/files.mjs` (new) | P1f; P2f round 0 |

Not touched: `workspace/src/{terms,vt,term_head,media}.rs`, `planning/src/{mindmap,notes,schedule}/**`, `chat`, `workbench`, `shell`, `operations`, `desktop`. `test/workspace.mjs` keeps its terminal and Media parts; its Git part moves to P2's file and its Files part to P1's, in P2f round 0.

**Android developer 2 is porting now, as new files in `crates/core`**: the git lanes and graph (with `scripts/fixtures/git-lanes`, `git-graph`, `git/geometry.json`) and the factory view (`scripts/fixtures/factory-view`). They are not specified here. Read them first and build on them: P2 takes over the git ones once joined, N the factory one. If his factory view already holds `branch_tree`, `shown_name` or the tree's rows, N5 uses those and does not write them again.

### 2.1 Round 0: the shared files made safe

1. **N5, factories.** Today one entity (`Fx`) holds list, dialogs, editor, run, fields and canvases, and one `notify` redraws all of them (section 5). `mod.rs` keeps only the area's hooks. `store.rs` gets one entity per thing (3.2). The old files keep working on `Fx` until their screen is replaced; the tab shows whichever exists. Nothing changes on screen.
2. **P2f, workspace.** `git.rs` and `files.rs` become `git/mod.rs` and `files/mod.rs`; `lib.rs`'s driver actions move into them (`git::act`, `files::act`, `wins::act`), so P1 never edits `lib.rs`. Nothing changes on screen.

Both are small, join alone, and come first.

## 3. Shared shapes, defined first

### 3.1 What the server can do

By delivery 2's `caps::has(cx, name)`. A missing one: the action stays, greyed, "Not supported by this server"; nothing is asked that would answer 404.

| Capability | Without it |
| --- | --- |
| `kanban-card-run` | cards have no run line |
| `factory-branches` | Employee \| Manager and Branch are unavailable; a flat factory edits as today |
| `factory-finish-onward` | Finish goes only to the parent; the field is not shown |
| `factory-autocompact` | the row, unavailable |
| `factory-run-view` | canvas, figures and "at work" from the run itself; no Tree, no Out now, no lanes (R7a, Android's `RunView`) |
| `factory-person-permission` | a permission is answered in the Director's chat |
| `factory-dry-run` | Dry run unavailable |
| `factory-pause-options`, `-run-limits`, `-pace-limits`, `-secrets` | as today |
| `git-repos` | one repository, the root's; `repo` is never sent |
| `git-graph` | today's routes only: status, stage, commit, push, pull, one diff, the flat log. The rest greyed. `info` every 8 s compared as text |
| `git-commit-act` | commit by `POST /api/git/commit`, no Cancel |
| `files-rename` | no New folder, no Rename |
| `files-guard` | no `rev`: before a save the file is read again and compared; before an upload the folder is listed |

**Server changes: none.** `MIN_SERVER` and `MIN_CLIENT` do not move.

### 3.2 Entities (rule 1: state in the area that owns it, one per thing that changes alone)

| Entity | Holds | Notifies |
| --- | --- | --- |
| `kanban::KStore` (is there) | board, folds, layout, drafts | on a board that differs |
| `factories::Lists` | factories, runs (`view` of a row), triggers, templates, by project | each list compared before it is put in |
| `factories::RunStore`, one per run on show | summary, `view`, events, replay place | parts: `figures`, `tree`, `waiting`, `canvas`, `detail`; each compared, each its own small entity, so a token count never redraws the canvas |
| `factories::EditStore`, one per open factory | definition, version, validation, undo, save state, what is selected | `doc` and `sel` apart |
| `factories::Folds` | closed departments of a factory, a run's folded tree rows | the canvas and the tree |
| `git::GitStore`, one per project | repositories, `info` by repository, refs, graph pages, running operations, kept texts and choices | by repository and by kind (`changes`, `graph`, `refs`, `ops`) |
| `files::FilesStore`, one per project | folder, open folders, choice, clip, transfers | `folder`, `choice`, `transfers` |
| `files::Doc`, one per open file | text, revision, dirty, state; shown in a tab **or** a window | itself |

Each keeps its last answer by project with delivery 2's `Kept<T>` and shows it at once on return. A `Doc` that is not saved counts as `Busy::Working`, so its project is never let go. Every late answer is dropped by project and by a load number.

### 3.3 What is remembered on this PC

In the client's own store (`util::prefs` today), under the web's names, so the two are easy to compare: `crundi_kanban_layout`, `crundi_kanban_fold`, `crundi_kanban_add_status`; `crundi.factoryCr.<id>`, `crundi.facSort`, `crundi.facOpen`, `crundi.facBench.view`, `crundi.facBench.folds.<run>`, `crundi.facRun.{chatHidden,chatW,chatPin}`, `crundi.factoryFlow.{legend,closed:<id>}`; `crundi_git_msg:<project>:<repo>`, `crundi_git_folds:<project>`; the diff's Unified and Whole file; `crundi_files_view`; the texts of files not saved. Today's drafts and `kanban_add_status` are carried over.

### 3.4 Times

Live timers are `w::elapsed(since)` (delivery 2) and nothing else ticks. "3 h", "Yesterday", "3 days ago" are worked out when drawn (`ago` in `V/crundi-git.js`, `kanAgo` in W, `when` in `V/crundi-factories.js`), as pure functions in `core/src/time.rs` with the web's cases (N5 writes them all).

### 3.5 Files N5 makes empty, so nobody waits

| File | Entry | Filled by |
| --- | --- | --- |
| `factories/list.rs` | `ListView::new(cx)` | P1 |
| `factories/start.rs` | `form(project, factory, cx)`, `open(…)` | P1 |
| `factories/triggers.rs`, `cleanup.rs` | `open(…)`; `trigger_row(t)` | P1 |
| `factories/panel.rs` | `PanelLeaf::new(cx)` | P2 |
| `factories/cards.rs` | `Cards::new(run, cx)`: the factory's cards for a chat's band | P2 |
| `factories/run_tree.rs` | `RunTree::new(run, cx)`, `WaitingCard::new(run, cx)` | P2 |
| `factories/canvas/mod.rs` | `CanvasView::new(source, mode, cx)`; `mode`: `Edit`, `Run`, `Panel`, `Dry` | N |
| `factories/transcript.rs` | `open_over(host, chat, back_word)` | N |
| `factories/run.rs` | `open(run, at: Option<Card>)` | N |

## 4. Shared pieces to add (N, in `crates/widgets`, each in the gallery)

Everything else is there from deliveries 1 and 2: `sect`, `lrow`, `row2`, `card`, `segmented`, `tree`, `stat`, `meter`, `crumbs`, `kv`, `notice`, `alert_line`, `pop`, `menu`, `form`, `ask`, `split_button`, `empty`, `elapsed`, `panel_head`.

| Piece | For | Notes |
| --- | --- | --- |
| `drop_mark(rect)` | Kanban, the lists | the 2 px line and the edge, one drawing |
| `foot_band(...)` | Files' and Git's bands of 48 | icon, words, thin line with a figure, up to three buttons |
| `split_pane(left, right, w)` | Git 400 \| rest, Files 400 \| rest, the run's chat | a handle of 6, a double click resets; sized by the panel, never by the window |
| `code_view(state, …)` | a file, a conflict's Edit | `w::code_editor` with Geist Mono 12, rows of 20, DS's code colours, **a caret that does not blink**: the kit's `cursor_blink` policy, set once in `widgets::init` for every field |
| `CodeRow` | diff, blame, conflict | one painted element: numbers, sign, coloured and marked text, cached by width as `kanban/card_el.rs` does |
| `issues_pill` | editor | `ds-issues` |

`wins.rs` stays P1's, but Git needs it: `wins::open_view(project, title, icon, view)` puts any view in a floating window (P1 writes it at the start of P1e, so P2 has it).

## 5. Nothing drawn while idle

The rule is `ARCHITECTURE.md`'s. What breaks it today, and what replaces it. Each row is **blocking** in review.

| Today | Where | In 4a |
| --- | --- | --- |
| A run is fetched every 3 s while shown | `factories/view.rs` `sync_timer` | Gone. `factoryRun` events; one safety read every 60 s, only while shown **and** the run is live, and an equal answer notifies nobody (R7a D6) |
| A Wait's countdown and the run's clock, every second | `view.rs` `sync_wait_timer` | Gone: `w::elapsed` |
| One `bump` redraws list, editor, canvas and dialogs together | `factories/mod.rs` | 3.2 |
| The canvas is built again on every notify, pan and hover | `factories/parts.rs` `canvas_view` | 8.3 |
| Git asks every 8 s for ever, and only when the **tab** is on, so the panel is never refreshed | `git.rs`, the loop at its end | A timer armed only while the Git tab or a Git panel is on screen and the window is active; `repos?since=<rev>`; `same: true` notifies nobody. At once on showing, on `git` events, after an own write. One request at a time (R7b 5) |
| The pulse of a transcript's head | `factories/cp_head.rs` | Gone with it (K5) |
| Kanban's flash, edge scroll | `kanban/view.rs`, `mod.rs` | Kept: once, and only while dragging |
| The Tile, Grid, Cascade bar's timer | `wins.rs` `hide_arrange_soon` | Kept: once after a move, 3.5 s |

A spinner stands only while an operation runs and nothing says how far it is. The hot edge of a run, the job's dashed line and everything else on the canvas hold still; only the live dots of people at work move, each a tiny leaf of its own, and only while in view.

## 6. Kanban (P1e)

Web: W from "Kanban (phase 7a)" (`loadKanban`, `renderKanban*`, `kan*`), `CSS/kanban.css`, DS › Kanban, Factory; R7a 3.1. Android: `A/planning/Kanban.kt`. The base is good here: the store, one painted element per resting card, drafts, dragging and drops stay as they are.

| Piece | States | Today → 4a |
| --- | --- | --- |
| **Toolbar** (`bar.rs`) | view on; count on Trash; under 480 icons with counts, under 360 Board \| List as icons, under 300 the plus | Add task, Trash, History, Media stay; **Board \| List** new, never cut |
| **Board** (`board.rs`) | columns 272 to 360, scrolling sideways; under 700 stacked and folding, **folds kept**; "Other" in `warn`; the dashed Add task and the blank card | "To Do", "In Progress" → "To do", "In progress" |
| **Card** (`card_el.rs`) | compact; subtasks; done count and line, `ok` only when all done; attachments; linked ideas; **the run**: a still dot, "Factory r7", its line; a press opens the run; a collaborator's is plain | new: the run line, also in the painted twin. A done subtask is `t3`, not struck through |
| **List** (`list.rs`) | a folding section per column, "No cards"; a row: title, "Subtasks 2/5 · 1 attachment · Factory r7 running"; `warn` or `bad` when the run is | new. A click opens Edit, "…" the menu; rows drag within and between sections, and out onto a chat |
| **Card menu** (`menus.rs`) | Add subtask, Attach media, Brainstorm in the Mind map, Edit, **Move to** (submenu, current ticked), Delete | today's row of buttons in the card goes; also by right click and the menu key |
| **Subtask menu** | **Mark done / not done**, Attach media, Rename, Delete | |
| **Add task, Edit** (`dlg.rs`) | one `w::form`: Title, Column, Description; the last column remembered; an unknown status "Other (x)" | Edit is two questions today |
| **Attachments** | a `pop` of 56 squares, then "+" | restyled; pictures through the client's image cache |
| **Trash, History** (`pages.rs`) | two folding sections, each with its empty line; "Backlog · deleted 3 days ago", "in <task>" | |
| **States** | no project; "Loading the board" as text; "Could not load the board: …" with Retry when nothing is there, a toast when a board stays | |

- "Add subtask" from the List switches to the board for this visit and says so ("Showing the board to add a subtask").
- A menu or popover open on a card stays open over a live update and follows its card.
- The List is virtualised (`gpui::list`, spliced by row key), as the columns are.
- The live event reaches the tab and the panel alike, also after a switch (`Kept<T>`).

## 7. The flow: one model, pure (N5, N6; `core/src/flow/`)

No GPUI in it, so it is tested without a window. It is a port of files that exist twice already and are held to the same fixtures.

| File | Holds | From | Held by |
| --- | --- | --- | --- |
| `tree.rs` | `branch_tree` (with `loose`), `departments`, `home_of`, `roster_of_node`, `outputs_of`; **`shown_name`, `shown_label`, `shown_persona`, `shown_factory`** | `src/factory-model.js` | the cases of `scripts/test-factory-branches.mjs` |
| `edit.rs` | make and unmake a manager, add a branch, connect rules, `finish_targets`, `finish_words`, delete rules, `free_spot`, team groups, step names, `model_options`, `compact_sizes`, a new person from a template | `FF/convert.js`, `FF/Panel.jsx`; `A/planning/FactoryEdit.kt` | `FactoryEditTest.kt`'s cases, `test-factory-flow-convert.mjs` |
| `model.rs`, `route.rs` | every box, frame, line and its words, for a factory with these departments closed | `A/planning/FactoryGraphModel.kt` (`GraphModel`, `GraphSize`), `FF/convert.js` `toFlow`, `FF/route.js` | `android/app/src/test/resources/api/factory-canvas.json`: every box, corner and label place |
| `words.rs` | words on a line, their place (`placeSideWords`), hold words | the same | the same |
| `tidy.rs` | `layoutFactory` with departments | `src/factory-model.js`; `FactoryEdit.layout`, `TidyByDepartment` | `factory-layout.json` |
| `live.rs` | what a node, a frame and a line say while a run goes, with the server's view and without | `FF/live.js`; `A/planning/FactoryGraph.kt` `RunView`, `ServerView` | `factory-view/*.json`, `FactoryLiveTest.kt`'s cases |
| `replay.rs` | the run after its nth history line | `FactoryRun.kt` `replayRun`, `ReplaySeats` | `factory-replay.json` |

- **The rule for old names** ("Manager" → "Director"): `shown_*` everywhere something is drawn or named in a sentence; the stored definition is never rewritten by it. Only the Director's own entry with exactly the old default is changed, never a name somebody chose. Today's words "Manager" in `factories/*.rs` go.
- **Nothing the client does not know is lost.** The definition stays a `serde_json::Value` with typed readers over it; an edit changes one field in it. So a newer server's field, an unknown model or an unknown node kind survives a save.
- The Android fixtures are read from `android/app/src/test/resources/api/` through the CRLF helper. They are generated by `android/tools/gen-factory-data.mjs`; nobody edits them. One generator, three clients.

## 8. The canvas and the editor (N6, N7)

### 8.1 Screen

Web: `FF/Editor.jsx`; R7a 3.3; the mockup's `#editor`. The bar, then `208 | canvas | 380`. At every width three columns, as on the web (K7). The phone's read view (O1) does not exist here: the client has no phone shell, and the editor is only in the tab.

### 8.2 What a canvas is made of

```rust
/// Worked out when the factory, its folds, the run's view or the zoom step changed; never in render.
pub struct Scene {
    nodes: Vec<NodeBox>,        // rect, kind, words, state, laid text by zoom step
    frames: Vec<FrameBox>,      // deepest last
    lines: Vec<Line>,           // points, tone, dashed, words, bounds; path built on first sight, kept
    grid: Grid,                 // cells of 512: which of them cross it
    bounds: Rect,
}
```

- A change of the factory makes a new `Rc<Scene>` **once, off the UI thread when it has more than 60 steps**, and the old one stays on screen until it is in. Lines and texts whose key (their points; their words and width) did not change are taken over from the old scene, not built again.
- **Hit test** is a function of the scene: port, words, node, frame's toggle, line within 6, frame, nothing. No element per node, no handlers per node.

### 8.3 How it is drawn (the mind map's way, `planning/src/mindmap/draw.rs`)

1. **`CanvasView`**, the frame: pointer, keys, wheel; it places the content at the pan and clips it with `.wide_clip(margin)`.
2. **`CanvasContent`**, a cached view: the frames, lines, words and nodes that cross the view plus its margin, asked of `grid`, each kind in one painted element. A quarter of the view, at most 200, is the margin. A pan inside it replays the content moved: **no render**. Past it, one render. A fast pan (two within 20 ms) draws without the margin and settles once after 150 ms, as the mind map does.
3. **Zoom** renders: 15% to 200%, by the wheel with Ctrl and by pinch at the pointer, or the strip's buttons. Text is shaped per zoom step of 1/20 and scaled between them; words that would be under 4 px high are left out, since nobody can read them.
4. **Layers**, bottom up, each a `w::layer`: the Director's frame, department frames (fill, dashed edge, title), lines, words on lines (their own ground covers the line), nodes, ports, the selection's ring.
5. **Lines**: `PathBuilder::stroke(1.5)`, orthogonal with corners of 6, dashes by `dash_array`; arrow heads in the same path. Kept per line and zoom step.
6. **Dots** are a separate element, drawn at a fixed screen size.
7. **Over it, as ordinary cached leaves**: legend, zoom strip, minimap, issue cards, Out now, empty words. A pan never redraws them; the minimap's window is its own leaf over its still picture.
8. **What moves**: a live dot (its own leaf, capped fps, only for a person at work and only in view); `w::elapsed` beside it; Follow's glide of 450 ms, once per change of who is at work, with an end and none under reduced motion; the line being dragged. Nothing else, and **no edge ever flows**.
9. **Hover** changes one id. The content is told only when it changed, and only the hovered node or line is drawn over it again.

### 8.4 Working on it

| Act | How |
| --- | --- |
| Pan, select, move | drag on the ground; click; drag a node (snapped to 16); the dragged node and its lines are drawn over the still content, and the scene is made again once, on release |
| Connect | drag from a port, or its menu "Connect to…" for the keyboard. Allowed targets stand out, the others dim (`edit.rs` rules). A Finish may land on any step `finish_targets` names |
| Note | a dashed line from a person; "Note" in the palette starts it |
| Delete | Delete or Backspace, with the delete rules' sentence when refused; Finish and the fixed nodes cannot go |
| Departments | the frame's toggle, Open all, Close all; kept per factory |
| Tidy, Fit | Tidy is one undo step; the view then fits |
| Undo, Redo | 100 steps; typing within 1.5 s is one |
| Keys | Ctrl S, Z, Shift Z, Y; Delete; as React Flow gives them on the web, Tab walks the nodes, Enter or Space selects, arrows move the selected one by 16; Esc closes a side view, then deselects |
| Save | autosave after 1.2 s and at leaving; "Saved 21:14", "Saving…", "Unsaved", "Not saved" with Retry, "Changed elsewhere" with Reload, "· draft" |
| Loop without a limit | gets one, with the toast of today |

### 8.5 The side panel

One file per kind of panel, all from `form`'s fields: `side_person.rs`, `side_node.rs` (step, decision with review gate and answerer, wait of four kinds, join, ask), `side_edge.rs`, `side_factory.rs` (General, CR form, Permissions, Rules, Secrets, When done, Limits, Usage), `issues.rs`, `dry.rs`. R7a 3.3.4 to 3.3.9 name every field.

- **Person** (`FF/Panel.jsx` `PersonPanel`): Employee \| Manager with its hint or why it is refused; Department; Reports to; Persona with "/" and the skills' chips; **Model and effort**; Keep \| Fresh with its line; **Auto-compact** (Auto, then sizes up to the model's window, "Applies from this person's next start in a run"; the Director has it too); Tools; Branches with counts; **Finish goes to**; More (Runs on with its notes, pinned skills, "In 6 steps of the flow").
- **Models.** Both lists, a person's and the Gatekeeper's: Default (person only), **Fable**, Opus, Sonnet, Haiku, then the saved value when it is none of these. Today the lists hold three names and take a place in them (`d.model_i`, `gk_i`), so opening a person on Fable and touching anything writes "". The value is the text, never a place in a list.
- **The Director** reads "Director" in the canvas, tree, panel and every sentence, also in a factory stored before branches. `factory-branches` missing: the segmented is there, unavailable.
- Typing in a field changes the document after 300 ms or on leaving the field; the canvas is made again only when a word it shows changed.

### 8.6 Issues

From the last save. The pill in the bar; a card beside the node; the list with its fix; a press selects and centres. A row's error dot in the Team tree. While a save is under way the pill keeps its last count: no flicker.

### 8.7 The left column

Palette (press adds at the middle, drag drops it), then the Team tree by department with counts, then Add a person with the 14 templates and Blank (`GET /api/factory-templates` and today's list). Branch is "Manager only" until a manager is selected.

### 8.8 Dry run (`dry.rs`)

`POST /api/factories/dry-run {definition, state?, log?, action}`; the client sends back the state and log it was given. Web `FF/DryRun.jsx`, `FF/dryStep.js`; Android `FactoryDryRun.kt`; `factory-dryrun.json`. Start (off while there are problems), one block per person who holds something: answers, note, which branches a manager sends, Finish, "no change"; a wait's outcomes; the log; "Finished: the Director would now present the result"; End. The canvas is in mode `Dry`: who holds what, rounds used. One request at a time; a failed one leaves the step as it was. An edit ends it.

## 9. The run screen (N8)

Web: `FF/Viewer.jsx`, `FF/Detail.jsx`, `V/crundi-factory-bench.js` `mountRun`; R7a 3.4, 3.5; the mockup's `#run` and `#detail`. Android: `FactoryRun.kt`.

### 9.1 Data

`GET /api/factory-runs/get` and `/events?from=n` together at opening and on this run's `factoryRun` event; an event during a read asks once more after it (delivery 2's fix). Events are only appended; a shorter list starts over. 60 s safety read (section 5). A read that failed before anything was there: the reason, with Retry.

### 9.2 Bar and needs line

Crumbs, dot and word; **Live \| Detail**; Open all, Close all; Time, Handoffs, Cost; Pause with its three choices, or Resume; Stop, which asks; the rest in "…". State and word in this order: ended, `finishing` "Finished: your decision", crashed, failed, paused, waiting on you (anything in `view.waiting`), running, starting. The **needs line** has one action per state: Recover, Open the result, Let it carry on, Answer, Open its chat, Move to this server, Resume.

### 9.3 Live

- **Canvas** in mode `Run` (8.3): dots, sub lines, rounds on branches, returns with their unread dot, "no, 0 of 2", not started at 55%, used lines, the hot line. Words from `view`; without it from the run (3.1).
- **Out now** and **Returns to read**: a card over the canvas; a press selects the branch. Folded to its head under 900.
- **Replay**: the slider under the canvas once there is more than one line, "Back to live"; a press on a timeline row goes there. A past moment has no timers and no live dots.
- **The Director's chat** at the right (420; its handle and Close are kept; "…" brings it back): delivery 2's `ChatPane` whole, with P2's `cards` in its band. Another person's transcript lies over the canvas with "‹ Canvas". A node's step card: who, now, visits, branches, each round's summary, answers and skills.
- `run::open(id, Some(card))` opens the chat at that card: a kanban card's run line, a wait line in a chat, the jump list, a notification and `#factory-run=` all use it.

### 9.4 Detail

Three columns, two under 1280 of the tab's width.

| Block | States |
| --- | --- |
| **Handoffs** | All \| Sent \| Back \| Needs you; time, icon, who to whom, the kind in its tone, one line under it. Newest first. Every event kind of `describe` in `Viewer.jsx`. **A failed turn** (`step-failed`, b8399a18): "<Name>'s turn failed" in `warn`, the reason under it, whole on a press. A list, virtualised: a long run has thousands |
| **Department history** | the select; Out since, Branches out, To read, Cost; **the lanes** (rounds by `roundsOf` in `Detail.jsx`): one painted element, made when the data or its width changed, the "now" end at the time of that drawing and not moving; Rounds |
| **Run limits** | each loop, handoffs, time, usage; Change; the permission modes of Director and team |
| **Cost and usage** | total, by department, by model |
| **Merge result** | commits, tests, files; Open the diff; the decision: Merge, Request changes, Keep the branch, Discard with "Sure?", Undo |

The run's diff (`/api/factory-runs/diff`) opens in Git's `DiffView` (11.5), in the tab or a window. Findings, wait cards (End now, Treat as timed out, the signal's address and curl), usage limits and Recover with a note stay (R7a 4).

## 10. The list, the panel, the cards

### 10.1 The Factories tab (P1f)

Web: `V/crundi-factories.js` (`mountTab`, `startForm`, `openTrigger`, `openCleanup`, `newFactory`); R7a 3.2, 3.8; the mockup's `#list`. Android: `Factories.kt`, `FactorySecrets.kt`, `Webhooks.kt`.

| Piece | States |
| --- | --- |
| **Bar** | count; All runs, Cleanup, Import, New factory (Blank, From a template…, A copy of…) |
| **Layout** | three columns from 1280 of the tab's width: Start \| Saved \| Recent runs over Triggers; two under it; the sections fold and stay as left |
| **Start** | project (hidden with one), factory, the CR's own sections, attachments (Attach, drop, paste; 10 of 25 MB, each with its error), Start from, When the work is done, Recover by itself; the draft per factory; required and wrong fields; already running with Open it; changes not committed; PINs and passphrases, one at a time, Skip; missing skills with Start anyway; Clear form |
| **Saved factories** | filter by name, department or person; Last run \| Name; the chosen row opens: description, departments, Ready or "Draft · 2 to fix", Edit, Open run, Start, Duplicate, Export, Delete (asks); none; the foot's count; **Templates** |
| **Recent runs, All runs** | a row: still dot, name and id, line in its tone, when, time and cost; the filter by state; an old server's row by `runLine` |
| **Triggers** | row by kind with "Next 02:00", "Last 19:42", "Paused"; the dialog: Kanban, Time, Webhook; every field, Preview, New key and New secret (ask), What it did, Run now, Delete |
| **Cleanup** | days; rows with size, age and warning; Delete selected with what is lost |

The tab's badge and the rail's "needs you" stay. A dialog here is `w::form` or a `view_page` in the one layer; each keeps what was typed when it is refused.

### 10.2 The panel (P2g)

Web: `V/crundi-factory-bench.js` `mountPanel`, `treeBody`, `waitingCard`; R7a 3.6, 3.7; the mockup's `#bench`, `#bench,canvas`. Android: `FactoryPane.kt`.

- **Header**: `panel_head`; the run's name and id where the kind stands; dot; timer; Tree \| Canvas; Open in Factories; "…". Folds: 564, 504, 447, 370.
- **Tree**: Waiting for you; the tiles; "Departments and branches" with Open all and Close all; the rows of `view.tree` (44, a guide per level, folds kept per run), live dots and timers only on rows at work; "After Finish" rows inside their department. A press: a live person's transcript over the panel with "‹ Tree", otherwise the step card.
- **Canvas**: mode `Panel` (no minimap, no replay), Follow, the wait line on top.
- **Foot**: Pause or Resume, Recover, Stop, Move to this server, Run detail.
- **Nothing running**: two lines, Start a factory, Earlier runs (8), Triggers with Add.
- At a switch the kept store of the new project shows at once (delivery 2, 7.5). Its bugs stay fixed: no run of another project, no lost event.

### 10.3 The factory's cards (P2g, first)

`V/crundi-factory-cards.js`; Android `FactoryCards.kt`; `waiting-kinds.json`. **Permission**: who, in which department, wants what; the command; why it came to you; Allow once, Allow for this run (not for a secret), Deny. **Ask me**: delivery 2's question card. **One line with one action**: a secret's PIN, a limit hit, a crash, the finished run, a PC away. The pressed button echoes ("Allowing…"), the others are dead; a refusal puts the card back with the server's words; answered elsewhere it goes. A card keeps what was typed over an update.

## 11. Git (P2f)

Web: `V/crundi-git.js` (its `store`, `MENUS`, `mount`), `V/crundi-diff.js`, `CSS/git.css`; R7b 2 to 5, 7.1; DS › Git; the mockup's states (`git-redesign.html#states`). Android: `A/workspace/git/`, `GitTabStore.kt` above all. G numbers are R7b's.

### 11.1 Frame

`git/mod.rs` the view, `store.rs`, `acts.rs`, `menus.rs`. **Wide** from 900 of the tab's or panel's own width: list (400, 480 with several repositories) \| what is chosen. Under it one column, and a diff, commit, stash or conflict is a screen inside it with Back; Esc goes back one. The tab and each Git panel have their own screen and scroll place over the one store.

`acts.rs` is one table, `can(what)` and `why(what)` from `crundi-git.js`, so a button, a menu row and a key agree. `menus.rs` is `MENUS`: five lists (file, commit, branch, remote branch, tag) and "…", in the web's order with its reasons.

### 11.2 Screens

| | Screen | Files | States |
| --- | --- | --- | --- |
| **G1** | Repositories | `changes.rs` | one: not shown; several, wide: a block each, folds kept; else a picker; "Only the first 50 are shown"; one that cannot be read; the rows that may be old, with Retry over them |
| **G2** | Head | `head.rs` | branch, ↑↓, Fetch, Pull, Push and its menu, Changes \| Graph, Stashes; "This is a worktree of …", "Part of a larger repository"; no branch checked out; no remote; an older server |
| **G3** | Changes | `changes.rs` | Conflicts, Staged, Changes with their act for all; a row's letter, name, folder or old name, +/−, acts under the pointer; several chosen; none; over 5,000. Dragged onto a chat, terminal or note: its path. `uniform_list`, 28 |
| **G4** | Commit | `commit.rs` | grows; the text kept per repository; **Amend** fills in the last message; off with its reason; Ctrl Enter; running with Cancel (`git-commit-act`), a hook's output |
| **G5** | Diff | `diff/**` | 11.5 |
| **G6** | Graph | `graph.rs` | 11.3 |
| **G7** | Commit | `commit_view.rs` | message, author, hash with copy, parents, marks, "Against" for a merge, files, the file's diff; cut short |
| **G8** | Branches, remotes | `branches.rs` | a popover of 420: search; Local, then each remote; ticked, ↑↓, time, "Checked out in ~/wt/fix"; "Create feature/y"; the remotes' dialog |
| **G9** | Stashes | `stashes.rs` | list; with a message and new files; opens files and diffs; Apply, Pop, Branch from it, Drop |
| **G10**, **G15** | Under way, running | `bands.rs` | "Rebasing feature/x onto dev, 2 of 5", still to resolve, Continue, Skip, Abort; running with how far and Cancel; failed, with Details and the act that helps |
| **G11** | A conflict | `conflict.rs` | 11.4 |
| **G12** to **G14** | Compare, file history, blame | `tool.rs` | one bar with Back; two ends with Swap, Merge into the branch; commits each way with counts; "renamed from"; blame blocks with "You", "Before this", more on request |
| **G16** | Questions and forms | `asks.rs` | R7b 4.2: Merge (what comes in, conflicts foreseen, Into any branch, message, always a merge commit, squash), Reset with three choices, New branch, Tag, Rename, Upstream, Push to, Delete also on the remote; a stale answer changes the open question and says so; Cancel has the focus |
| **G17**, **G18** | Empty and failed; a collaborator | `mod.rs` | no project, not a repository with Open a terminal and Look again, no commits; a collaborator stages and commits in his own worktree and is asked nothing else |

**A worktree's branch is marked** wherever a branch is named (graph, branches, menus): the worktree icon, its folder in the tooltip; Check out, Rebase, Rename and Delete are off with "Checked out in ~/wt/fix".

**An operation** outlives its screen: `POST do` answers with `op`; after 2 s it is a band; `git-op` events carry it on; after a reconnect `/api/git/op` is asked. Preview first where work can be lost, and its token goes back with `do`; the client words no loss itself. Everything the server says is shown as sent (R7b 4).

### 11.3 The graph, in GPUI

The lanes come from the server; colours and places from the ported core module and `geometry.json`. Never worked out here again.

- **`uniform_list`**, one element per row: 28 wide, 44 under 900 (never 56: that is the phone). Only the rows in view and a few around them exist. Pages of the server's size are asked for 12 rows before the end; a page that comes in adds rows and moves nothing.
- **A row is one painted element.** At the row's origin: each line as a stroke of 1.5 from edge to edge (`Q` corners of 10 or 6), the knock-out in the row's ground, the dot (merge open, HEAD a ring with a dot, not committed dashed); then marks, subject, author, time, hash as laid text, cached by width. Because every line runs exactly from the row's top edge to its bottom edge at the same x, rows join without a seam: whole pixels at the row's edges, no overlap, no anti-aliased end.
- **Paths are shared.** Most rows hold the same few shapes. A `PathCache` keyed by (part, from, to, geometry) keeps each once, moved to its place when painted; the colour is given at painting. `--series-1` to `8` by `color % 8`; lanes past the most drawn share the last column at 40%.
- The lanes' column is as wide as the widest row read. It changes only when a page needs more, and then all visible rows at once.
- **A new `rev`**: the rows are read again quietly, as many as were there, and spliced by hash. The first visible commit keeps its place, the chosen one stays chosen. Equal rows are not touched.
- **Not committed**: the dashed row on top, its dotted line down to HEAD, by the ported function.
- Search after 250 ms, the count, Esc clears; the branch filter (All, Current, each) as a menu that stays open. Arrows, Page, Home, End, Enter, the menu key. Ctrl click chooses several for one cherry-pick; the line above says how many.
- Still while idle by construction: no element has a clock, "3 h" is worked out when a row is drawn.

### 11.4 Conflicts

`conflict.rs` draws the parts of `/api/git/conflict`: Choose \| Edit; each side under its label with its own colour; Use one, Both in either order, As it was before; what was chosen can be changed; previous and next; "1 of 2 conflicts left"; the whole file from one side; deleted, added on one side, binary, too large; Mark resolved, then the next file; Put the conflict back. What was chosen or typed is kept by the conflict's token, over a panel's resize and a restart of the view.

**Edit wraps at every width** (owner, 22 Dec; DS › Git). It is `code_view` with soft wrap on: the kit's editor gives a line's number at its first row and leaves the rest of a wrapped line without one, so number and text keep one height by themselves. The sides' tints are the editor's range decorations (`RangeDecoration`, `Fill`) over the lines between the markers, the marker lines in their own tone; made again only when a line changes, for the lines that changed. If a fill stops at the text's end instead of the row's, add a full-row fill beside it in `code_view`, one drawing, not a second text under the editor. Markers left when saving: the question of R7b.

### 11.5 The diff (`git/diff/{model,view,rows}.rs`)

Data: `diff` and `show` with `parts=1`. An older server answers in the old form: `diff.rs`'s line diff and patch code move to `git/diff/legacy.rs`, make the same rows from it (`fromTexts`, `parsePatch`) and the patch its Stage needs (`patchFor`), without Unstage or Discard of a change. Nothing else uses them.

- One list of rows for unified and side by side, `uniform_list` while no line wraps; `gpui::list` with measured heights where lines wrap (under 641 of its own width, and always in a panel; the owner, 22 Dec). Side by side scrolls as one list with two halves, so the two can never part.
- Colours of the code and the changed words are worked out per file **off the UI thread** with `core/src/syntax.rs`; until they are there the text stands plain.
- Sideways: the wide view scrolls its text under still numbers, both halves together. Narrow: none.
- **Choosing lines**: press or drag on the numbers, Shift for a range, Ctrl for one more; the bar "3 lines" with Stage, Unstage, Discard, Clear. Per change the same three. Sent as R7b 3.3 says (`lines`), never as a patch.
- Kept on this PC: Unified \| Side by side, Changed parts \| Whole file. Alt Down and Alt Up step through changes; Esc clears the chosen lines.
- States: binary, too large with "Show all of it", no differences, line endings only, no newline, submodule, renamed, "The file changed" with Reload when lines are chosen.
- "Open in a window" uses `wins::open_view`: several at once, as today.
- The same view shows a commit's, a stash's, a comparison's and a factory run's files.

## 12. Files (P1g)

Web: `V/crundi-files.js`, `CSS/files.css`; R7b 7.2; DS › Files. Android: `A/workspace/files/`. F numbers are R7b's.

| | Screen | Files | Today → 4a |
| --- | --- | --- | --- |
| **F1** | Folder | `tree.rs`, `list.rs`, `bar.rs` | a list → **a tree or a list** (switch, kept), 400 beside the open files from 900 of its own width; one column under it. Crumbs from the disk's root, narrow: those above the project behind "…"; Up, Refresh, New (file, **folder**), Upload, Paste. Coloured letters → the set's icons by type. A row flattens the open folders into one `uniform_list`; a folder is read when it is opened |
| **F2** | Search | `search.rs` | as today, plus "12 matches", "400+", the folder beside each name, every row act |
| **F3**, **F4** | Menus | `menus.rs` | today's rows plus **Rename…**, File history, Blame, Open in Git, Open in a window; **several chosen** (Ctrl, Shift, Space, Ctrl A): Cut, Copy, Download, Delete. Keys as `onKey` in `crundi-files.js`: arrows (left and right fold), Enter, Backspace, F2, Delete, Ctrl C, X, V, Esc, the menu key |
| **F5** | Move and copy | `transfers.rs` | as today; also onto a tree folder and a crumb; "renamed: that name was taken"; each failure by name |
| **F6** | Transfers | `transfers.rs` | a toast → **bands at the foot**: uploads one after the other with their share, Cancel, Retry, forget; downloads the same, to the place the system's save dialog names; a name that is there is asked about (`fresh`) |
| **F7**, **F8** | A file | `doc.rs`, `find.rs` | windows only → **tabs** beside the folder, and windows. Read first, then Edit; Save only when there is something to save, Ctrl S; "Saving…"; the dot in the tab; a line from a link; Copy the path, Download. Ctrl F: find, "3 of 18", replace, case, word, pattern (the kit's `SearchSession` under our strip); undo |
| | Not saved | `doc.rs` | Esc loses the text today → **Save and close, Discard, Cancel**, at closing a tab, a window, the app and at sign-out. The text is kept over a restart, and the project says "… is open again in Files, with what you had not saved" |
| | Changed on disk | `doc.rs` | not noticed today → taken in when nothing was typed; asked before a save writes over it (`base`, 409 `stale`, `gone`). Looked at when the file is shown again and before a save, never on a clock |
| **F9** | Windows | `wins.rs` | kept whole: drag, halves and quarters, Tile, Grid, Cascade, the same file to the front. New: **eight edges**, a double click on the head fills, Dock puts it back among the tabs, a tab goes out to a window |
| **F10** | Picture, PDF | `picture.rs`, `frames.rs` | fits → **zoom and pan** (wheel at the pointer, double click, 100%); an SVG with Edit the source; a PDF stays a page of the browser host; AVIF as today |
| **F11** | Cannot be shown | `doc.rs` | new: over 1 MB, not text, why, Download; a file that is not UTF-8 or read only says so and does not save |
| **F12** | Outside the project | `bar.rs` | the owner reads and downloads, "Outside the project" said once; a collaborator never leaves his folder |
| **F13** | Went away | | "That folder no longer exists. Showing *x* instead"; a file that went: Close, or Save to put it back |

- `core/src/files.rs`, pure: paths of both slashes, `rel`, crumbs, icons by type, sizes, `bad_name`, line ends kept as they were, `follow` (open files after a rename or move), windows' zones and arranging (from `wins.rs`).
- A `Doc` is shown by exactly one place. Its editor entity moves with it, so undo, scroll and caret come along.
- Files has no poll. It reads again after its own acts, when shown, and when a file of the folder was saved.
- `open_path` (a path in a chat, Cru, "Open the folder" after Bring changes back, a drop) keeps every form it takes today.
- The window layer is a cached view of its own; dragging one window moves it alone, the others and the workbench under it are replayed.

## 13. The gaps, one by one

Found by reading both sides. Each is closed in the section named; UAT ticks the list.

| # | Today on the PC client | Section |
| --- | --- | --- |
| 1 | Kanban: no List, no run line, no Move to, no Mark done, no folded toolbar; Edit in two steps; the board's error without Retry | 6 |
| 2 | Factory: departments drawn as a flat flow; frames, Open/Close, returns, Finish onward missing | 7, 8 |
| 3 | Factory: a Director stored as "Manager" is called "Manager" | 7 |
| 4 | Factory: Fable missing from both model lists, and **a person on Fable is set back to Default by an edit** | 8.5 |
| 5 | Factory: valid factories with branches called wrong; Dry run and replay without branches | K2, K3 |
| 6 | Factory: no auto-compact, no Reports to, no Finish goes to, no Team tree by department, no issue beside its node, no legend | 8 |
| 7 | Runs: no Live \| Detail, Out now, Returns, tiles, docked Director's chat, lanes, cost by department, permission modes, Move to this server | 9, 10 |
| 8 | Runs: a permission of the team can be answered only in the Director's chat | 10.3 |
| 9 | Runs: a failed turn has no line of its own | 9.4 |
| 10 | List: no templates' folding, filter, sort, expanded row, All runs filter, trigger rows in the tab | 10.1 |
| 11 | Git: one repository; no graph, commit view, branches, stashes, tags, merge, rebase, cherry-pick, revert, reset, conflicts, compare, history, blame, amend, fetch | 11 |
| 12 | Git: the panel is not refreshed; the commit text is lost at a switch | 5, 11.2 |
| 13 | Git: the diff only in a window, side by side only, whole file only, by changes only | 11.5 |
| 14 | Files: no tree, tabs, rename, folder, several chosen, progress, find; **unsaved text lost on Esc; a file changed on disk written over** | 12 |
| 15 | Files: a file too large or not text shows an empty editor or an error toast | 12 |
| 16 | "Uppercase" heads, old colours, buttons of their own in all four | DS |

**From the web's last fault round (24 Dec), the PC client does the same.** Opening a run from anywhere over an editor with unsaved changes asks the leave question first; Stay keeps the editor. Export, Duplicate and Start save first; when the save is refused they say "Not exported", "Not copied" or "Not started" and the reason. A trigger whose factory is gone says "No longer there" and Save asks for another. A call that never reached the server says "The server cannot be reached. Check the connection and try again.", never the raw error (once, in core's `api`). For delivery 3's widgets: a tab, a fold or a calendar day kept in the store that was not saved says "Not saved: <reason>" with Retry; a field left with nothing typed sends nothing and shows what the store holds (job O's I17, I27).

## 14. What the PC client has and keeps

- **Everywhere**: a card, subtask, changed file or folder row dragged onto a chat, a terminal or a note; the pane's own drop marks; every driver action and `rendered()` counter (renamed ones keep their old name until the suites are moved).
- **Kanban**: the painted card and its live twin; the blank card's draft; edge scroll; Cru's and the jump list's flash; Media dialogs for the board, a card, a subtask.
- **Factory**: minimap, Follow, Fit; undo and redo; "/" for skills; persona templates; the draft of a change request with its files; paste a picture into it; PINs and the passphrase upgrade; missing skills with Start anyway; import and export by the system's dialogs; transcripts as live chats that can be written in; replay; the badge and notifications.
- **Git**: Discard asks; a CRLF file is not one large change; several diffs open at once.
- **Files**: files dropped from the desktop; the system's picker and save dialog; Open externally and Reveal when the server is this PC; PDF, video and audio as a page of the browser host; the floating windows; `open_path`.

Removed on purpose, each with its new home: the card's row of buttons (its menu), the three tabs Library, Runs, Cleanup (one screen), the run's Details drawer (Detail and the step card), the transcript's own header (K5), the local validator and engine (K2, K3), the coloured letters of file types (icons).

## 15. Checks

Rules as in `redesign-8.md` 11: on the PC only, through `tools/pc-build.sh` and the one lock; a passed test is not run again on the same code; the handoff names the commit.

### 15.1 Tests

| Part | Unit, headless | End to end |
| --- | --- | --- |
| N5, N6 | `core/src/flow`: the fixtures of section 7, **every case of `factory-canvas.json`**; `shown_*`; an unknown model, field and node kind survive an edit and a save; the ago words. `CanvasContent` with `TestAppContext`: a pan inside the margin renders nothing, past it once; a changed name keeps the other lines' paths; a hidden live dot stops | |
| N7 | connect and delete rules, `finish_targets`, `model_options`; undo joins typing; a save during an edit; a conflict | `factory-editor.mjs`: a branched factory opens, a person becomes a manager, a branch, a Finish onward, Fable kept, auto-compact, Tidy, undo, Dry run by the route, an older server's unavailable rows |
| N8 | `replay` by `factory-replay.json`; live words by `factory-view/*`; lanes from events; a failed turn's row; every event kind | `factory-run.mjs` (stub server): Live, Detail, pause, replay and back, the docked chat; **a run that waits draws nothing in 3 s**, one with somebody at work moves only its dots and clocks |
| P1e | columns, orphans, list lines, folds; labels from `planning-components.json`; `kanban-tasks.json` | `kanban.mjs`, `kanban-look.mjs`, `drops.mjs`: today's checks, List, Move to by keyboard, a run line opens its run |
| P1f | run and trigger words, old rows without `view`, drafts, attachments' limits | `factories.mjs`: start with an error, a warning and a missing skill; a trigger of each kind; cleanup; export |
| P2f | Android developer 2's git tests; `can`/`why` for each state; menus by the web's table; `words.json`, `do-*`, `op-*`, `conflict-*`, `diff-*`; line choice; a late answer for another project; the timer exists only while shown | `git.mjs` on `scripts/seed-git-try.mjs`'s repositories: stage a line, commit, amend, graph search, branch, merge with a conflict solved by Choose and by Edit, abort, stash, cherry-pick two, a worktree's branch; an unchanged repository draws nothing over two polls |
| P2g | `waiting-kinds.json`, `r7-running.json`, `r7-paused.json`, `finish-onward-*`; folds by width | `factory-panel.mjs`: tree, canvas, a permission answered, refused and answered elsewhere, no run, a switch |
| P1g | `core/src/files.rs`; line ends; `follow`; zones; a refused save keeps the text | `files.mjs`: tree, rename, several, upload with a failure and a taken name, find, unsaved at close, changed on disk, too large, a picture, windows |

"Draws nothing" is a check that no `rendered()` counter moves; it measures nothing. Windows: the fixtures through the CRLF helper; paths with backslashes and a drive letter are cases in `core/src/files.rs`; no test needs git of a certain version.

### 15.2 Pictures beside the web, same size

**The web's halves are taken** (23 Dec, 121 states and 11 at 1024): `notes/web-4a/<state>-web.png` in the run's data folder, by `native-v2/test/tools/shots-states-4a.mjs` and `shots-seed-4a.mjs`; a state has the same name in both. "Kanban, no project" has none: the web goes to Info. **Faults of the web seen in them are not copied** (card f5b0fe2a072d5a8f): at 1024 the run's and editor's title row keeps the names (cut with "…", never under "Running"), the diff's tools and a file window's close button stay reachable, a card's "…" stays inside it, a merge compared with its second parent lists that side's files. Where the picture and this list differ, this list is right. The PDF's frame is the browser's own: not compared.

1440 × 900, those marked * at 1024 × 700 too, in `native-v2/screens/redesign-8/4a/<name>-{native,web}.png`; the web half by the pair tool now being built. Same server, same seed (`seed-factory-try.mjs`, `seed-git-try.mjs`). The old pictures in `screens/planning` and `screens/workspace` of these screens are replaced.

**Kanban** 1 board* · 2 a card with everything on it, its menu with Move to open · 3 List* · 4 Trash, History · 5 Edit, Attachments · 6 the panel at 700, 470, 350 · 7 no project, could not load
**Factories** 8 list* · 9 a chosen factory, open; templates · 10 start: a warning, a wrong field, a PIN · 11 All runs · 12 trigger of each kind · 13 cleanup
**Editor** 14 `#editor`: departments open* · 15 all closed, one with a warning · 16 a manager's panel with Finish goes to · 17 models with Fable, auto-compact · 18 a decision, a wait, a line · 19 the factory's settings · 20 Issues, a card beside a node · 21 dragging a Finish · 22 Dry run · 23 changed elsewhere; an older server
**Run** 24 `#run`* · 25 waiting on you: permission and question in the docked chat · 26 paused, crashed, finished · 27 replay · 28 a transcript over the canvas · 29 `#detail`* · 30 a failed turn; the lanes · 31 `#bench`, `#bench,canvas`; at 560, 440, 367 · 32 the panel with no run
**Git** 33 changes with a diff side by side* · 34 unified, lines chosen, whole file · 35 several repositories, the picker · 36 graph with merges*; search; several chosen · 37 a commit; a merge's sides · 38 branches, stashes · 39 the menus of a commit, a branch, a worktree's branch, a tag · 40 merge form, reset, delete, a stale question · 41 under way; a conflict: choose, edit, deleted, resolved · 42 compare, history, blame · 43 running, failed, no repository, a collaborator · 44 the panel at 420: changes, diff, graph, conflict · 45 an older server
**Files** 46 tree with a file* · 47 list, search, nothing found · 48 row menu, several chosen, cut · 49 uploading, one failed · 50 editing, not saved, the question · 51 changed on disk · 52 find and replace · 53 a picture, a PDF, too large · 54 windows tiled, a diff among them* · 55 the panel at 420; outside the project

### 15.3 "Done when", delivery 4a

| Run's line | How |
| --- | --- |
| Every todo and card of the delivery passes | section 1's rows and section 13, one by one, by UAT |
| Matches the web screen for screen | 15.2; the two mockups' states |
| No feature discontinued | `features-that-stay.md` "Kanban and Factory", "Git and Files", R7a 4 and R7b 8 walked on the PC; section 14 |
| Nothing drawn while idle | section 5 in review; the still checks of 15.1 |
| An old factory and an older server | a factory from before branches opens, runs and saves byte for byte but for the edit; a server whose list of capabilities leaves out 3.1's, one group at a time: every row greyed as said there, no 404 asked for, no error |
| Tests, CI, UAT, the owner's try | as delivery 1. CI builds the three systems |

## 16. Build order

One lock for three people; `check -p` and `test -p` of your own crate are the everyday turns, the whole client at most once a step (`redesign-8.md` 12.1). `core` and `widgets` rebuild everything, so they go first and together. After that `planning` and `workspace` build apart: P2 in `workspace` never waits for N's code, only for the lock.

| Turn | Has the lock | Meanwhile |
| --- | --- | --- |
| 1 | **N5** (`core`, `widgets`, `planning`), then **P2f round 0** (`workspace`). Both join | P1 writes Kanban; P2 writes `git/store.rs`, `acts.rs`, `menus.rs` |
| 2 | **P1e**: `-p crundi-planning`, one client, its suites. Joins | N writes the flow model (pure: `test -p crundi-core` is short); P2 writes G1 to G5 |
| 3 | **N6's model**, then **P2f** half one (G1 to G5, G10, G15 to G18). P2 joins | P1 writes the list |
| 4 | **N6** canvas on the editor's old data. Joins | P2 writes graph, commit, branches, stashes; P1 goes on |
| 5 | **P1f**. Joins | N writes the editor; P2 goes on |
| 6 | **P2f** half two (G6 to G9, G11 to G14). Joins | P1 writes Files |
| 7 | **N7**. Joins | P2 writes the cards, then the panel |
| 8 | **P2g** cards first, joined alone; then the panel | N writes the run; P1 goes on |
| 9 | **N8**, then **P1g**. Both join | P2 takes the web's pictures |
| 10 | The delivery's tree: whole build, all tests, the suites of planning and workspace once; the still checks | review reads from turn 4 on |
| 11 | All fixes, one build for all of them | |

If the week is short, turns 1 to 6 are a delivery of their own (Kanban, the list, the canvas under today's editor, all of Git); nothing in it depends on the rest.

**Builds**: the table in `redesign-8.md` 12.2 goes on; every handoff adds its lines there. Nothing was built or run for this document.

# Phase 8, delivery 4b: the other tabs, Settings, Workers, the Inbox and the drawer on the PC client

Base: `a108b88f`. Read first: `docs/build/redesign-8.md` (Part A: rules, stay list, owners, build rules), `redesign-8-2.md` section 3 and `redesign-8-4a.md` sections 2 to 4 (shared shapes; not repeated here), `docs/design-system.md` (**DS**). What each screen does is `docs/build/redesign-7c.md` (**R7c**); how it looks is DS › Patterns. Where they differ, DS wins; where DS differs from the web's code, see B9. **W** is `src/webapp-html.js`, **V** `app/vendor/`, **DSJ** `V/crundi-ds.js`, **CSS** `src/design-system/`, **A** `android/app/src/main/java/mv/obitech/crundi/ui/`. A bare `x.rs` is a file of the crate named in its section. Sizes are never written here: they are DS's.

This delivery starts when 4a has joined, and ends the redesign of the PC client. Everything said about today's code was read in it on 23 Dec; nothing was built or run. Line numbers will have moved. What only running can prove is marked *prove first*.

**GPU frames are not here**: `redesign-8-gpu.md`. Where the two meet: 2.2.

## 0. Questions

### 0.1 For the owner

None. What he sees was decided in phase 7c and in DS. B6 and B12 are close to him: if you would rather not decide them, they are the two to pass on.

### 0.2 For the Director

Numbered B, so they do not meet D, K or O.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **B1** | Who does what? The code that is replaced or restyled is about 30,000 lines, a third each | **N**: Notes, Mindmap, Schedule (all in `planning`), and at the end the old names. **P1**: Media with the one viewer, Services with the add-forward form, Docker, Workers, Browsers and the drawer. **P2**: Settings with Skills, Backup, Cru, Kid mode and the PIN, Secrets, Inbox, Homepool, Info. P1 has the GPU frames too: if they are not in by turn 4, **Info and Homepool stay with P2 and Docker goes to N**, whole |
| **B2** | **Nine faults lose words or do harm today** (section 6), in the client the owner uses now. Wait for 4b? | No. They are small and need no new look. Fix them now: the Notes ones by P2 with delivery 2's P2d, who is in `notes/mod.rs` for `on_project` anyway; the others as one step on today's screens by whoever has the next free turn. Whatever has not landed by then is in 4b's first turn of that screen |
| **B3** | **A server fault, for every client**: `updateSchedule` (`src/schedule-store.js` 132) never writes `tz`, so a schedule edited from another time zone keeps running in the old one. Clients send `tz` already | One line (`if (updates.when) s.tz = clean.tz`) and a case in its test, by Web shell or Web chat now. No new capability. The clients need nothing |
| **B4** | The rules without a screen can be written while the PC builds something else, as for deliveries 2 and 4a | Android developer 2 ports them now as new files in `crates/core`: `workers.rs` (from `A/operations/WorkersModel.kt`, held by `workers-storage-ui.json`), `plain_text.rs` (`plain-text.json`), `day.rs` (`CrundiDS.dateText`), `sched_words.rs` (`whenWords`, `doesWords`, `condWords` of `V/crundi-schedule.js`), `hp_words.rs` (`V/crundi-homepool.js`). If not, each owner writes his own first |
| **B5** | Card 74b8778a asks for "Unlock the PC" with the locked state **and since when**. The page on the PC lies under the lock, so nobody sees it there; the web and the phone, where it can be seen, do not say since when (the server sends `since`) | The PC page has the row like the web's, Unlock included, because a lock begun elsewhere can come while the page is up. "since 14:02" is added to the row on **every** client: "Locked since 14:02, screen visible". Three words each in `crundi-settings-cru.js` and `SettingsAccess.kt`, not in this delivery's files |
| **B6** | Two looks exist only on the PC client and the web dropped them in 7c: Docker's squares, one per container, with five large figures; and the Google, GitHub and Telegram logos on Settings › Sign-in | Go as the web: the count line and the list say the same, and "every client matches". Nothing that can be **done** is lost |
| **B7** | Spacing 6 (376 uses) and 10 (276) has no name in DS's scale (2, 4, 8, 12, 16, 20, 24, 32) | A screen that is rebuilt takes DS's number for that place. What is left at the sweep: 6 becomes a named size of its control where a fixture says 6 (`page-components.json`: alert, key and value), else 8; 10 becomes 8 inside a control and 12 between things. Looked at in the gallery and the pictures, not decided one by one |
| **B8** | Polls while the window is minimised or in the tray. DS is silent; the web stops them (`visibilitychange`) | They stop, as on the web and as delivery 2's `w::elapsed`. One helper (4.4). On return: one read at once. The browser list, the worker and the homepool node on this PC are not polls of a screen and go on |
| **B9** | DS and R7c differ from the web's code in small things (section 21) | The code as it is, since UAT passed it. The Director or Web shell corrects DS in one commit; no builder touches DS |
| **B10** | Three things DS leaves open on the PC: does a Crundi that brings its own server show two update places; where do the warm browser rows of 93a92872 go; is a saved password linked from the PIN page | Updates says "updates with the app" and has no button (the web's own words for `embedded`); This PC has the one update. The rows go to This PC, part "Widgets and browser". No link: passwords are in the drawer |
| **B11** | It is a very large delivery | It can be tried in two: turns 1 to 5 (section 20) are Media, Notes, Services, Docker, Secrets, the Inbox and Settings but for Cru, Kid mode, the PIN, Skills and Backup; the rest and the sweep follow. Nothing in the first depends on the second |
| **B12** | Quitting with words the server does not have (offline, refused). DS is silent; the web only tries to send them as the page goes | Send, wait at most 2 s, then ask once: "Quit without saving?", "<title> is not on the server yet.", Quit, Stay. A shutdown of the PC does not wait. Nothing is written to disk: a note may be private, and no other client keeps a copy |

### 0.3 The Director's rulings (23 Dec)

- **B1, B4, B7, B8, B10, B11**: as recommended. B4's rules are Android developer 2's, after his groups 3 and 4. The cut of B11 is decided when 4a is in.
- **B2**: repaired early. H1 to H4 and H14 are job D, H5 to H8, H10 and H11 job E of `redesign-8-cloud.md`; H9 goes with the next work in Settings, H12, H13 and H15 stay here. What is not joined by 4b's start is in its first turn, as section 6 says.
- **B3**: done, in `src/schedule-store.js` with its test.
- **B5**: "since" is on the PC client, since the card asks for it. The web and Android get the same words in the same delivery.
- **B6, B12**: as recommended; told to the owner on 23 Dec.
- **B9**: the Tech lead corrects DS in one commit.

**A panel is given its project** (24 Dec, `redesign-8-windows.md` section 6): a store is found by project, a view is given its project, nothing under a panel calls `shell::project(cx)`. A panel may stand in a window of its own while another project is open in the main one. "Is it seen" asks whether its window is **visible**, not whether it is active.

## 1. What is in it

| Item | Where |
| --- | --- |
| Card 1d6f7686, todo c9e0cb1b: the mind map by keyboard | 8 |
| Todo b1ad6e41: a worker's storage and cleanup | 13 |
| Todo 0ce4b69d: Inbox, choose text and Copy | 19 |
| Todo 20729412: old token names removed | 5.2 |
| Todo 41d0366c: tests, a picture of every changed screen | 22 |
| Card 74b8778a6b551604: Settings parity, its text in 16.1 | 16 |
| The nine drawings still from Lucide | 5.1 |
| Every tab of R7c 3 but Widgets (delivery 3) and Usage (delivery 1) | 7 to 19 |
| D10 of delivery 2: Notes, Mindmap, Schedule and Media kept by project, now with their new look | 7 to 10 |

**Not here**: GPU frames. The chat's own secrets popover (2), the lock screen and the kid card (3), Things waiting on you, sign-in and usage history (1).

**Server changes: none** (B3 is a repair that needs no client). `MIN_SERVER` and `MIN_CLIENT` do not move.

## 2. Parts, files and owners

A file has one owner in the delivery. What you need in another's file, ask its owner in the handoff.

**24 Dec: all but P1k and N13 are cloud jobs** (`redesign-8-cloud.md`, "The third batch"), so that they do not wait for the owner's PC. That file gives each job its files; where it differs from this table, it is right.

| Part | Owner | Files | Waits for |
| --- | --- | --- | --- |
| **N9** Round 0 | N; what is left: **cloud job R** | `crates/theme/**`, `crates/widgets/**`, the new `core` files of B4 (joining them), `core/src/lib.rs`; `shell/src/{registry,nav}.rs`, the hidden-tab list in `shell/src/tabs.rs`, new `shell/src/{viewer,watch}.rs`; `workbench/src/add_menu.rs`; `operations/src/{lib,compat}.rs`; the empty files of 3.4 | 4a joined |
| **N10** Notes | **cloud job X** | `planning/src/notes/**`; `test/planning/{notes,notes-code}.mjs` | N9 |
| **N11** Mindmap | **cloud job Y** | `planning/src/mindmap/**`; `test/planning/{mindmap,mindmap-look,mindmap-press,map-view}.mjs` | N9 |
| **N12** Schedule | **cloud job Z** | `planning/src/schedule/**`; `test/planning/schedule.mjs` | N9 |
| **P1h** Media | **cloud job V** | `workspace/src/media.rs` → `media/**`; `planning/src/media.rs`; `workspace/src/lib.rs` (the Media lines); filling `shell/src/viewer.rs`; the Media part of `test/workspace.mjs` | N9 |
| **P1i** Services and Docker | **cloud job W**: Services and the form; Docker: **cloud job AE** | `operations/src/services/**`, `docker/**`, new `forward_form.rs`, `shell_term.rs`; `test/operations/{services,docker}.mjs` | N9 |
| **P1j** Workers | **cloud job AF** | new `operations/src/workers/**`; `test/operations/workers.mjs` (new) | P1i (`shell_term.rs`) |
| **P1k** Browsers and drawer | **Android developer 2** (Director, 24 Dec: he built the GPU frames, so he knows these files; from now, where N9 is not needed) | `desktop/src/{browsers,drawer,ui,rules,marks,downloads,passwords,pwstore,hpdrawer,hosts,lib,ctx}.rs`, new `desktop/src/panels/**`; `test/desktop/{browsers,drawer,passwords}.mjs` | N9; GPU step 2 or its leave |
| **P2h** Secrets and Inbox | **cloud job AH** | `operations/src/vault*` → `secrets/**`; `desktop/src/{inbox,inbox_ui}.rs` → `inbox/**`; `core/src/sreq.rs`; `test/operations/vault.mjs`, `test/desktop/inbox.mjs` | N9 |
| **P2i** Settings | **cloud job AI**: the frame and eleven pages | `operations/src/settings*` → `settings/**`; `chat/src/settings.rs` (its two rows move, 16.3); `desktop/src/updater.rs`, `desktop/src/local/**` (their parts only); `test/operations/settings.mjs`, `test/electron/{lifecycle,local,updates,voice}.mjs` | N9 |
| **P2j** Cru, Kid mode, PIN, Skills, Backup | **cloud job AJ**, from AI's first commit | `operations/src/skills/**`, `ptt.rs`; the state of `desktop/src/{pclock,idle,hotkeys}.rs`; `desktop/src/wake/mod.rs` `settings_part`; `test/operations/skills.mjs`, `test/desktop/wake.mjs`, `test/desktop/pin.mjs` (new) | P2i |
| **P2k** Homepool and Info | **cloud job AG** | `operations/src/homepool/**`, `info/**`; `desktop/src/homepool.rs`; `test/operations/{homepool,info}.mjs`, `test/desktop/node.mjs` | P2i; P1i's `forward_form.rs` |
| **N13** Sweep | N | every crate, names only (5.2); `tools/{check.sh,gen-icons.mjs,icon-map.json}` | everybody joined |

`operations` and `desktop` have two owners by file. Neither edits the other's; `operations/src/lib.rs` is done once, in N9, for all of them. `desktop/src/lib.rs` is P1's: P2 gives him his lines (the inbox's module, `set_node_host`).

### 2.1 Round 0 (N9), nothing changed on screen but colours that were wrong

1. **`theme` once.** A section per screen at the end of `T` with the structural sizes of all thirteen, read from the screen's CSS (`notes`, `mindmap`, `schedule`, `media`, `services`, `docker`, `homepool`, `workers`, `browsers`, `browser-drawer`, `info`, `secrets`, `settings`, `inbox`), under the CSS's prefix: `NT_`, `MM_`, `SCH_`, `MD_`, `SV_`, `DK_`, `HP_`, `WK_`, `BR_`, `BRD_`, `INF_`, `SEC_`, `ST_`, `IBX_`. `theme` rebuilds every crate, so after this nobody adds to it until the sweep; a size that was forgotten goes on a list for N.
2. **The tab.** "Workers" in `registry::TABS` after Homepool, in the group "This server", icon and tooltip as W's; in `GLOBAL_TABS`; in the collaborator's hidden list. That list becomes the web's (W 7958): `notes` and `workers` in, **`git` out** (the web offers it, the PC client hides it today). The "+" of the workbench and its row of kinds leave Notes out for a collaborator too: today nothing filters them.
3. **`operations`**: `workers` in `TABS`, `screen` and `each!`, drawing the older server's words until P1j lands. `register_settings_part` keeps its form; its slots are 3.3.
4. **Joins alone, first.**

Each owner's own first commit cuts his large file into the modules of his section, nothing changed on screen, so that review can read what follows: `settings.rs` (2,140), `docker.rs` (2,143), `services.rs`, `info.rs`, `homepool.rs`, `vault.rs`, `notes/mod.rs` (2,291), `mindmap/mod.rs` (1,673), `schedule/mod.rs`, `desktop/ui.rs`.

### 2.2 Where the GPU plan meets this one

`redesign-8-gpu.md` step 2 changes the picture's type in `desktop/{hosts,browsers}.rs` and `operations/{web,extras}.rs`, step 3 `desktop/lib.rs`. The first, second and last are P1's here too, so he orders them himself: a GPU step in progress joins before P1k starts. `operations/{web,extras}.rs` are nobody's in 4b.

## 3. Shared shapes, defined first

### 3.1 What the server can do

By `caps::has(cx, name)` (delivery 2). A missing one: the action stays, greyed, "This server does not support this yet. Update the server to use it."; a whole tab is `not_loaded`'s empty state "This server does not support <thing>", "Update the server to use it."

| Capability | Without it |
| --- | --- |
| `workers` | the tab's empty state |
| `worker-storage` | the Storage part says it; the rest of the worker stands |
| `homepool`, `homepool-in-chat`, `homepool-chat-title` | the tab's empty state; no "answered where and when"; the chat's id as today |
| `service-created-by` | no "Added by" |
| `secret-passphrase` | a new secret takes a PIN of six digits, and there is no other lock to choose |
| `voice-wakeups` | no Tickers and triggers |
| `pc-lock` | the PIN page has the PIN alone |
| `chat-defaults`, `claude-autocompact-settings` | as delivery 2's 9.8 |

Notes, Mindmap, Schedule, Media, Services, Docker, Forwards and the Inbox have no name: there a **404** says it. `not_loaded` (4.1) tells a missing route from a failure as `answer` in DSJ does. A 403 on the Inbox stays quiet, as today.

### 3.2 State (one entity per thing that changes alone)

| Entity | Notifies |
| --- | --- |
| `notes::Store` (list, trash), `notes::Page` per open page, `notes::Saver` | the list, one page, nobody |
| `mindmap::Map` (ideas, layout, selection), `Pan` as today, `Kept words` (8.3) | the map leaf; bar and details only when their own words differ |
| `schedule::List`, `schedule::Draft` | each row by its key; the editor |
| `media::Store` by project, `shell::viewer::Viewer` | tiles by id; the viewer |
| `services::Store`; **`services::Stats`**; `forward_form::Form` | a row by key; the figures' leaves alone |
| `docker::Store` by view; `docker::Stats`, `docker::LogBuf`, `docker::Job` | as named: today one frame of a log redraws the tab |
| `workers::Store`, `workers::Term` | a PC by id; its terminal |
| `homepool::Store`, `info::{Figures, People, Forwards, Log}` | each compared first |
| `secrets::{List, Requests}`, `settings::<Page>` one each, `skills::Store`, `backup::Store` | their own page. The Settings badge watches **one** bool, not the page |
| `inbox::{Threads, Thread}` | a row by id |

Rules for all: an equal answer notifies nobody; a late answer is dropped by project and by load number; `Kept<T>` shows the last one at once on return; rows keep their scroll and their focus (`splice`, never `reset`).

### 3.3 Hooks between the crates

`desktop` and `chat` know `operations`, never the other way.

| Hook | Set by | Used by |
| --- | --- | --- |
| `shell::viewer::set_page_host(cx, f)`: a PDF, video or sound as a page of the browser host | `desktop`, the host it already gives to `workspace::frames` | the viewer (10.3) |
| `shell::viewer::open(items, at, back, cx)` | | Media, Kanban, Mindmap, Inbox, the chat's pictures, the widgets' checks |
| `operations::register_settings_part(cx, slot, f)` with the slots `chats`, `voice-device`, `device-app`, `device-widgets`, `device-worker`, `pin-keys` | `chat`, `desktop` | the pages of 16 |
| `operations::homepool::set_node_host(Rc<dyn NodeHost>)`: `status`, `share`, `start`, `stop`, `forget`, `move_to`, `log` | `desktop/src/homepool.rs` | the "This PC" card (15.3) |
| `settings::open(page, cx)` | | Kid mode's row, the lock's toast, the update, Usage's Open, Homepool. Replaces `set_open`; the old section names are taken as well, because Cru and `run_action("open-usage")` use them |

### 3.4 Files N9 makes empty, so nobody waits

`shell/src/viewer.rs` (`open`, P1), `shell/src/watch.rs` (N, 4.4), `operations/src/{forward_form,shell_term}.rs` (P1), `operations/src/workers/mod.rs` (P1), `operations/src/secrets/dock.rs` (P2), `operations/src/settings/{pages,pin,wakeups,kid}.rs` (P2).

### 3.5 What is remembered on this PC

`crundi_notes_font`, `notes_panes_<project>`, `crundi_notes_last_<project>` as today. New under the web's names where it has one: the Media scope and kind, Services' scope, Docker's folded stacks and filter by view, Settings' last page (until the app is closed), the drawer's width. Not remembered, as on the web: a mind map's folds and filters. Unsent words are not written to disk (3.6).

### 3.6 Words that have not reached the server

Notes, the mind map and an open form all have them. One rule: **what was typed is kept until the server has it or the person throws it away**. In memory, for as long as the client runs, as on the web and Android. A page of Notes and an idea with unsent words count as `Busy::Working` (delivery 2, 3.3), so their project is not let go. Quit, sign-out, the tray's Quit and an update that restarts the client send first and wait at most 2 s; then B12.

## 4. Shared pieces to add (N, in `crates/widgets`, each in the gallery)

Deliveries 1, 2 and 4a leave: `view_page`, `cols`, `sect`, `set_row`, `lrow`, `row2`, `kv`, `stat`, `meter`, `notice`, `output_box`, `crumbs`, `tree`, `empty`, `search_field`, `secret_field`, `segmented`, `menu`, `form`, `ask`, `when`, `spark`, `code_view`, `split_pane`, `drop_mark`, `foot_band`, `elapsed`. A builder who misses one asks N before writing his own.

| # | Piece | For | Web |
| --- | --- | --- | --- |
| 4.1 | `not_loaded(what, err, retry, again)` | first load failed; refresh failed over what is shown; route missing | `CrundiDS.notLoaded`, `answer` |
| 4.2 | `leave(cx, go)`, `dirty form` in `form` and `view_page` | "Leave this page?"; three changed fields ask before Esc, the scrim and Cancel | `CrundiDS.leave`, `form` |
| 4.3 | `zoom_view` | the viewer, Files' picture | out of 4a's `workspace/files/picture.rs`, moved with its tests |
| 4.4 | `shell::watch(tab_or_panel, every, cx, f)` | every poll of section 6.2 | runs `f` only while the thing is on screen, the window active and visible (as `workbench/launcher.rs` 112 does for one place); at once when it comes back; one request at a time; dropped with its guard |
| 4.5 | `log_view(buf, …)` | Docker, Info, a service, a worker, a job | `ds-pre`: virtual, lines by tone, filter with marks, Follow, Copy; follows only from the end; a leaf per screen, at most four draws a second while lines pour in |
| 4.6 | `tile_grid` | Media, Browsers | virtual, columns by the container's width |
| 4.7 | `figure(value, spark, limit)` | Services, Docker, Info | words and a line, grey, coloured past a limit only; a leaf that redraws for its own number |
| 4.8 | `row_menu(row, items)` | every list | "…", right-click, Shift F10 and the Menu key open the same rows; a greyed row says why |

`arm_button` (press again) goes: its 20 callers are Docker (17) and Settings (3), and both ask now. `option_buttons`, `toggled`, `square_button`, `dashed_button`, `filter_chip`, `seg_tabs`, `status_pill`, `chip` go with their last caller (`redesign-8.md` 6.3).

## 5. Icons and names

### 5.1 The last nine from Lucide (`tools/icon-map.json`, the nulls)

| Lucide | Where today | Becomes |
| --- | --- | --- |
| `Bot` | `widgets/chat_controls.rs` | `network`, the web's for agents (`claude-chat.js` 5889). Delivery 2 may have done it |
| `ChevronsRight` | the rail's fold, `shell/views.rs` | gone with delivery 1's rail |
| `EllipsisVertical` | `factories/cp_head.rs` | gone with the file (4a, K5) |
| `Hexagon` | Docker, six places | `docker` |
| `LoaderCircle` | `widgets/spinner.rs` | the drawn ring, `ds-spin`: no icon |
| `MousePointer2` | Claude's cursor over a page, `webview/view.rs` | the drawer's own cursor (`brd-cur` in `V/crundi-browser-drawer.js`), kept as one drawing in `theme/assets`, not in the icon set |
| `PinOff` | `workbench/head.rs` | `pin`, pressed (delivery 1) |
| `Sun` | the kid's break screen, `desktop/cru_ui.rs` | delivery 3's `cru_kid_ui.rs`; if it still stands, that screen's drawing as W's |
| `TextWrap` | a code block's Wrap, `notes/view.rs` | `corner-down-left`, as the web |

Then every `IconName::` in `crates/` (661 on 23 Dec) is an `Ico::`, by script from `icon-map.json`. `icon-map.json`, `LUCIDE` and `LUCIDE_KEPT` keep only what the kit's own controls ask for by path (`gpui-component`), and `check.sh` refuses `IconName` outside `crates/theme`.

### 5.2 The old names (N13, last)

`theme/src/lib.rs` has 101 new names and, below "The names of before", 571 old ones, used about 7,100 times: `planning` 1,775, `operations` 1,677, `widgets` 1,241, `chat` 852, `desktop` 847, `workspace` 318, `shell` 250, `workbench` 110, `webview` 47, `app` 17. Rebuilt screens bring most of that down on the way.

1. **On the way**: a rebuilt file holds no old name. Its owner checks with `tools/check.sh --names <path>` (N9 adds it: it lists, and fails only for the paths given).
2. **At the end, by script**, in one commit that changes names and nothing else: colours by DS › Tokens and migration; `SP_n`, `TEXT_n`, `W_*`, `R_*`, `ICON_*` to the name with the same value. `accent_dim`, `accent_hover` as a fill `bg3`, as text `t1`. Before and after, the gallery's pictures are the same to the pixel: that is its test.
3. **By hand after it**: spacing 6 and 10 (B7), text sizes with no style in DS (9, 10, 15, 18, 26), weight 700.
4. **Old area sections** (`MINDMAP_`, `NOTES_`, `DOCKER_`, `INBOX_`, `KID_`, `CRU_`, `PCL_`, `WS_`, `FACTORIES_`, …) go; what a screen still needs has been in its new section since N9, or in the delivery that rebuilt it.
5. The boundary comment and the aliases are deleted; the compiler then finds what is left. `check.sh` refuses the old names everywhere from then on, `rgb(`, `rgba(` and `hsla(` outside `theme` as since delivery 1.

Widgets' frames keep the web's old CSS names inside their pages: that is the pages' contract, not ours.

## 6. First: harm and idling

### 6.1 Words lost and harm done today

Each has a test that fails on today's code. B2 asks to repair 1 to 9 before this delivery.

| # | Today | Becomes |
| --- | --- | --- |
| **H1** | **Notes: a project switch loses what is not saved.** `on_project` flushes after the project has changed, and `post` adds the **new** project: "Page not found" (`notes/mod.rs` 413, 625) | every request carries the project and page it was made for |
| **H2** | Notes: a page that was left drops the answer to its save: refused, offline and conflict all vanish (951), and the offline retry stops | 7.3 |
| **H3** | Notes: on a conflict the other version is shown before the copy exists, and the toast says it was made even when it was not (982) | the copy first; the other version only when it is there |
| **H4** | Notes: a trash, a sign-out and quitting do not save first; after a failed load the empty editor takes words that are never saved | save first; no editor without a page |
| **H5** | **Homepool: changing the PC browser's key makes it a software key** (`kind` falls to 0, `homepool.rs` 351) and the server drops which chats and projects may use it | the kind is never sent for a change of an existing key, the lists stay |
| **H6** | Homepool: an expiry that cannot be read means "never", a cap that is not a number means none | an error under the field |
| **H7** | **Info: Merge, Revoke and New passcode act at once** (`collab_action`, 465 to 475); the web shows the commits and the conflicts and asks | 14 |
| **H8** | Docker and Homepool: a Public forward is made without the question (`docker.rs` 409); Refuse acts at once | ask |
| **H9** | Settings: a blank spending limit is saved as 0 and a bad day as 1, silently (`settings.rs` 1194). Opening the tab, or any save, fills every field again: what was typed elsewhere on the page is gone (`on_tab`, `render_done`). A choice of notifications sends the whole map over another device's change | 16.2 |
| H10 | Mindmap: an idea the server refused goes off the map with everything under it (`mindmap/mod.rs` 929); a refused edit is overwritten by the next load; Details' Save closes whatever the answer is | 8.3 |
| H11 | Schedule: drawing the editor changes the draft (`schedule/mod.rs` `model`, 407): a project, service, card or subtask that is not in the list becomes the first one or nothing, also when the board merely failed to load, and Save stores it | 9.2 |
| H12 | Services: another address deletes the old one first; refused or waiting for the owner, the service is left with none (601). The web does the same | make the new one first when the name differs; the same name: as today. Told to Web shell |
| H13 | A form that was refused is empty: Register, Pull, Invite | forms stay open |
| H14 | Notes: every save writes every block again through the marks: a mark before a space, a backtick inside code and `%20` in a link change (`notes/doc.rs` 185, 317, 344) | only blocks that were touched are written again; the others go back as they came. Cases for the four |
| H15 | Media: a late answer for another project wins; a failed load reads "No media here yet" (`media.rs` 98 to 110) | 3.2, 4.1 |

### 6.2 Nothing drawn while idle

Every row is **blocking** in review. "Hidden" is another tab, a panel that is not on screen, a minimised window or the tray.

| Today | Where | In 4b |
| --- | --- | --- |
| Every write to Settings redraws every open section and measures them again; so does **every tab switch in the app**; and the tab bar, for the badge | `settings.rs` `upd` 173, `on_tab` 285, `register_badge` 182 | 3.2 |
| A layer over the whole window redraws for each Skills or Backup change | `skills.rs` 76 | the notice alone, and only while there is one |
| Stats every 2 s: one number redraws the Services page | `services.rs` 197 | `watch`, `figure` |
| Docker: 3, 4, 5 and 10 s, the whole tab each time; stats 2 s; a line of a log redraws everything on any sub-tab; filter and Inspect worked out again at every draw | `docker.rs` 329, 806, 741, 1738, 1867 | `watch`; 3.2; `log_view`; worked out when they change |
| Docker: a job is asked every 0.7 s after the tab is left, too | `docker.rs` 601 | while its drawer or its tab shows, else every 5 s: its end is a toast |
| Homepool every 3 s; the drawer's every 15 s with no look at the window | `homepool.rs` 192, `hpdrawer.rs` 52 | `watch` |
| Info every 2 s; a server log line redraws the page **for ever once it was opened** | `info.rs` 246, 182 | `watch`; there is no message to stop the lines, so away from the page they go into the buffer (2,000) and nobody is notified |
| Notes tries again every 4 s for ever, hidden or not, two draws each | `notes/mod.rs` 969 | the same 4 s only while a page is shown and unsent; hidden: at `Connected`, then 30 s, no draw |
| Carets blink: a container's shell, a worker's (new), every field | `docker/shell.rs` 393; `theme` 1365 | they stand still: `CursorBlink` off (4a), no loop in `shell_term.rs` |
| The Mindmap, Schedule and Media answer events of a hidden project, lay out, fetch every picture whole | `on_project` of each; `media.rs` 120 | the data only; laid out when shown; pictures as they come into view, six at a time |
| Pairing a phone: 1 s and 1.5 s, the whole page each | `settings.rs` 964, 973 | "until 14:12", no clock; the 1.5 s question only while the dialog shows |
| A sign-in test: 1.5 s for ten minutes after leaving Settings | `settings.rs` 646 | ends with the page, and by "Stop waiting" |
| The microphone's level and the wake training redraw the page at 60 ms | `speaker.rs` 61, `wake/mod.rs` 91 | a leaf of its own, only while recording |
| Hey Cru looks every 2 s with a program started each time on Linux; auto lock every 15 s; the node's thread 50 times a second | `wake/mod.rs` 168, `idle.rs` 18, `homepool.rs` (desktop) 246 | no drawing, so not blocking. The first asks the bus instead of starting `loginctl`; the last blocks on its socket |
| A spinner while a thing loads, runs or records; one-shot timers (2.4 s flash, 3 s Delete again, 30 s until a secret hides) | | stay: they end |

## 7. Notes (N10)

Web: `V/crundi-notes.js`, CSS `notes.css`; R7c 3.1; DS › Notes. Android: `A/planning/{Notes,NotesModel}.kt`. The keys are read from its `onKey`; every one the PC client has already stays.

### 7.1 Files

`notes/{mod,store,save,list,page,blocks,keys,select,menus,driver,doc}.rs`. One text box per place that serves the block with the caret, the virtual lists and `splice_diff`, and the drag layer stay as they are built today.

### 7.2 Gaps

| # | Today | Becomes |
| --- | --- | --- |
| NT1 | the list over the page when narrow, no way back | `cols` from 760; narrower one at a time with Back |
| NT2 | "Notes" and A−, A, A+ | the page's bar: title, save words, smaller, larger, "…" (Copy as Markdown, Reset text size, Move to trash; sizes in it under 520) |
| NT3 | dashed "+ New page", Pages and Trash as a segment | search and New page; Trash a row at the foot with its count, a view with Back, newest first, when each was trashed |
| NT4 | rows with "Edited 5m ago", which goes stale; right-click with one row | `lrow`: icon, title, first words, "14:05" or the day; `row_menu`: Open, Open in a workbench pane (greyed when it is open), Move to trash |
| NT5 | "Editing…", raw errors, a floating dot | "Saving…", "Saved", "Not saved", "Offline, kept here" |
| NT6 | a refused save is a toast | the alert over the page with Retry; a toast when the page was left |
| NT7 | while loading it says "No pages yet"; a failed page leaves a dead editor | loading; `not_loaded`; the four empty texts of the web; "Choose a project to see its notes" |
| NT8 | block menu without Indent, Outdent, Copy as Markdown, Send to a chat, keys | complete, with keycaps and the reasons of greyed rows |
| NT9 | "/" and languages with letters as signs, other words | icons; "Nothing matches “q”" |
| NT10 | other sizes; tools stand at the page's edge at every level; selected blocks indigo; code in red | DS; the tools follow the block's level |
| NT11 | letters as the format bar, "+ Row", "− Row" | icons |
| NT12 | a code block's head shows only under the pointer | always: language, Wrap, Copy |
| NT13 | the panel's chooser: heading, sentence, dashed button | search, New page, the list, its two empty texts |
| NT14 | the search stays when the view changes; folding over the caret loses it; Duplicate leaves the caret behind; a trashed page's failure is swallowed | as the web |
| NT15 | code: Ctrl+Enter does nothing; Tab types two spaces, Shift+Tab nothing | leaves the block; Tab and Shift+Tab move the lines; brackets close |
| NT16 | Tab on a heading or a quote is swallowed | indents, as the web |
| NT17 | deleting for good is not awaited | the question stays until answered |

### 7.3 Saving (`save.rs`)

As the web's `Saver` and DS › Notes, Saving: one line of saves per page that outlives its editor. It holds project, page, base version and the blocks; the editor hands it a new version and forgets. One request at a time; the newest waits. Refused: the words are kept with the reason. Conflict: create the copy, then load the other. Offline: 6.2. A page opened again while its line still holds words shows those words. Trash, sign-out, quit and a project switch go through it. **A remote save** reloads the open page only when nothing in it is unsaved; an answer that comes after the first new letter is dropped (today it overwrites).

### 7.4 Stays

Blocks dragged to a chat, a terminal or another page; things dropped into a page as references, at the pointer; Ctrl click on a link; choosing across blocks and its keys; edge scroll; one page in one pane; Pages button and text size in a pane's header; the last page per project; a page as a pane of the workbench; every `planning:notes-*` action and counter.

## 8. Mindmap (N11)

Web: `V/crundi-mindmap.js`, CSS `mindmap.css`; R7c 3.2; **DS › Mindmap, whose list and key table are the whole of it**. Android: `A/planning/MindMap.kt`.

### 8.1 Files

`mindmap/{mod,store,save,keys,edit,drag,layout,bar,map,details,dialogs,help,tree,idea_el,driver}.rs`. **How it draws stays**: the painted idea, the `Pan` entity, the margin (a small pan renders nothing), its own hit test, kept line paths, only ideas on screen. `state()`'s `nodes[].box`, `has_node` and `flash_node` keep their shape: Cru uses them.

### 8.2 Gaps

| # | Today | Becomes |
| --- | --- | --- |
| MM1 | "+ Add idea", Media, a small filter; one fold | the bar of DS with its folds at 1000, 760, 600 and 560 |
| MM2 | projects as a row of chips; "N hidden" counts projects | a menu with ticks, General last, Show all; "N ideas hidden" with Show all counts ideas |
| MM3 | no Show finished | the switch, and finished ideas quieter |
| MM4 | no count, nothing scrolled to; "add idea" boxes vanish while filtering | "3 ideas", "None found", scrolls to the first; what does not match is dimmed |
| MM5 | no zoom buttons or Fit; the first view goes down to 25% | zoom out, zoom in, Fit; first view as DS |
| MM6 | loading shows nothing; **any failed refresh replaces the map**; a refusal is an empty map | loading; `not_loaded`; the line over the map |
| MM7 | one line when empty | icon, words, Add idea |
| MM8 | two lines, half bold, top ideas tinted, linked ones green, a dot pattern, a halo | DS's node, lines, "add idea" boxes, selection, dragged, saving. The dots go, and `mindmap-dots` with them |
| MM9 | one link icon, "↳ name" | the tags with their icons and tooltips |
| MM10 | "+" and "−" as text | the fold with the count |
| MM11 | details in a modal over the map | a 320 column beside the living map; a sheet under 600 |
| MM12 | details lack: project from above, a subtask's state, Open, "No notes yet", "4 ideas under it · edited 2 h ago", Move, Fold | all of DS › Details. `Node` keeps the card's id, `createdAt`, `updatedAt`, which it drops today. "2 h ago" is worked out when it opens |
| MM13 | no Move | the dialog: up, down, top level, Put it under with search and tree |
| MM14 | Link: other words; a failed board says "No matching tasks" | DS's words; `not_loaded` in the dialog. A collaborator's Unlink only when a card is linked |
| MM15 | Delete: "and all its sub-ideas?", not awaited; the second press is amber, under the idea | the two questions with the count, awaited; `--bad`, over it: "Press Delete again to delete it (and the N ideas under it)" |
| MM16 | a load during a drag redraws under the hand; an idea dropped on one not yet saved | the load waits; "That idea is not saved yet" |
| MM17 | a jump to an idea of a hidden project or a finished one finds nothing | it turns them on |
| MM18 | the idea's media: ten pictures, read once | the strip of 10.4, live |
| MM19 | help in capitals, "ring", "amber", six rows missing | the web's groups and rows from one table; Touch last |
| MM20 | ideas jump to their place | they glide (DS's enter time, once, not under reduced motion, not while dragging, only those on screen). A glide moves painted rectangles, no elements |

### 8.3 Not saved (`save.rs`)

As `saveText`, `withKept`, `sendNew` and `retry` in the web: an idea's words stay on the map with the tag "Not saved", its title the reason; a press or an edit tries again; a load never takes them away; new ideas are sent in order, a child after its parent; until then only its words can be changed or it deleted. Details, Move and Link stay open until the answer.

### 8.4 Keys, each by hand on Linux and on Windows (c9e0cb1b)

The table in DS › Mindmap is the check list; `map_key`, `draft_key`, `edit_key` and `help.rs` are kept through the restyle, not written anew. Read against the web, these differ today:

| Key | Today | Becomes |
| --- | --- | --- |
| Enter, Delete on an idea that is not saved | nothing | edits it, drops it |
| Ctrl and +, Ctrl and − from the details' fields | nothing | zooms |
| Ctrl+Shift+Up, Down while typing | reaches the map only if the box lets it through | *prove first*; the web saves and walks |
| A press in the filter or in a chat while an idea is typed | the box closes and **the focus jumps back to the map**, by reading (`end_draft`, `render`, `focus_canvas`) | *prove first*; the focus stays where he pressed |
| The numeric keypad's +, −, Enter; "=" and "+" with and without Shift on a layout where they differ | not read | the same as the main keys; tried with a German layout |

**Focus.** Keys work the moment an idea is selected, by a click, by a key or by the end of typing. Opening the tab alone does not take the focus from a chat. Coming back to the tab gives it to the map if an idea was selected. In a workbench pane the keys go to the map only while its panel has the focus, and Ctrl and + is then the map's zoom, not the panel's text size. Another window coming over does not close a box: the web's code keeps it (B9).

A test sends every row of the table by the driver through the real window, on Linux and in the Windows VM; the help table and the test are built from the same list, so none can be missing.

### 8.5 Stays

Scrollbars; Shift and Ctrl with the wheel, pinch; one drag both moves an idea and carries it to a chat or terminal; pointer caught over the whole window; Cru's marks on ideas; tab and pane both alive, each with its own zoom and selection; the details' text and notes with their add and remove.

## 9. Schedule (N12)

Web: `V/crundi-schedule.js`, CSS `schedule.css`; R7c 3.5; DS › Schedule. Android: `A/planning/Schedules.kt`.

### 9.1 Gaps

| # | Today | Becomes |
| --- | --- | --- |
| SC1 | a card with chips and two buttons, the project's short name | DS's row; `row_menu`: Edit, Copy the address when called, Delete |
| SC2 | "Mo,We,Fr 09:00", "2026-12-01 10:00", "Daily", "kanban task = done", a chat says nothing | `sched_words.rs`: when, if, does, the first line of the prompt, "Ran 07:05"; ", past" |
| SC3 | US dates with AM and PM | `day.rs` |
| SC4 | nothing while loading; "Error: …" in place of the list; the old project's rows stay | 4.1; `Kept` |
| SC5 | **every event throws the list back to its top** (`list.reset`) | rows by id |
| SC6 | a dialog that opens only after the board has answered | a page at once, "Schedule / Morning review", Save in the foot; the board's part loads in place |
| SC7 | sections Name, Project, When, Action, Extra conditions; no On; week from Sunday; "CLI command" | DS's order and words; Monday first; On; `w::when` with today as the least |
| SC8 | When called offers all four, refused at Save | Chat and Service only |
| SC9 | the address and secret in the open, no Copy; "The old URL stops working" | hidden with eye and Copy; New key and New secret ask in the web's words |
| SC10 | conditions by four "+" buttons | "Add a condition" with its rows, their hints, Remove; the board loading or failed, with Retry |
| SC11 | "Create it now" makes a new conversation at once | "Start a new one", done at Save |
| SC12 | an unknown model shows as "Default" | under its own name |
| SC13 | one toast for a wrong field; two presses save twice | the reason under each field, the first one focused; busy; the server's reason over the foot |
| SC14 | Cancel, × and the scrim throw away; a schedule deleted elsewhere is saved into nothing | "Leave this page?"; "This schedule is gone. It may have been deleted elsewhere." |
| SC15 | the switch waits for the list; Delete is not awaited | at once, back with its reason; awaited |

### 9.2 The draft

`Draft` is the server's object with changes on it; drawing only reads it. What is not found in a list is shown as "No longer there" and stays (`withGone`); Save asks for another. A list that has not loaded says so and changes nothing. A change of project keeps the conditions; a card of the old project then reads "No longer there". Fields this client does not know are not sent; the server keeps them. Esc is Back; Ctrl+Enter saves, as in every form.

## 10. Media and the one viewer (P1h)

Web: `V/crundi-media.js`, CSS `media.css`; R7c 3.3; DS › Media. Android: `A/workspace/media/**`.

### 10.1 Files

`workspace/src/media/{mod,store,bar,grid,upload,dialog,strip}.rs`. `planning/src/media.rs` keeps its hooks (`after`, `back`, `upload_link`, `upload_project`) and opens `dialog.rs`; its own copy of the grid and its viewer go. If 4a's P1e left it otherwise, this section stands.

### 10.2 Gaps

| # | Today | Becomes |
| --- | --- | --- |
| MD1 | All, Kanban, Mindmap, Unlinked as chips that ask the server again | the kinds as a segment, here on what is loaded; what it is linked to in "…" |
| MD2 | This project, All always shown; stays All after one is opened | gone without a project; "…" under 760 |
| MD3 | a card with a badge, a link line and four buttons; no size anywhere | the tile of DS; `row_menu` with Go to the card or idea, greyed "Its subtask was deleted" |
| MD4 | Upload at the left; one at a time behind a toast; no way to drop files | at the right, saying where it goes; "Uploading 2 of 5 to X, the open project"; one alert per place with Retry and Dismiss; files dropped on the tab and on a dialog (`ExternalPaths`), with the drop's words |
| MD5 | the "media" event is not heard | the tab, a dialog and a strip reload and change only the tiles that differ |
| MD6 | Go to the card opens the project and the tab | and flashes the card, opens the idea |
| MD7 | Delete: plain words, a toast when refused | its name, what goes, the reason in the question |
| MD8 | loading shows nothing | 4.1 and the two empty texts |
| MD9 | three viewers, each different; **Esc does nothing in the tab's** | 10.3 |

### 10.3 The viewer (`shell/src/viewer.rs`)

The whole window on `bg0`, a top overlay: its bar (name, size, where it is linked as a button, Previous, "2 of 6", Next, Download, Close) and the thing itself. In `shell` because the chat, the Inbox and Operations have no other crate in common. A picture by `zoom_view`; a text is not shown; a PDF, a video and a sound by the page host, made when it is shown and let go when it is passed. **Keys while such a page has the focus**: Esc, Left and Right are caught before they go to the page (the drawer's way, `keys_first`), but Left and Right stay with a video that plays. Esc closes this alone and gives the focus back. Pictures come from the store that opened it; it never asks for a list of its own.

Used by: Media, a card's and an idea's media, the Inbox, the chat's pictures and videos, the Widgets tab's checks. A video in the chat keeps playing in place as today; the viewer is what a press on a picture opens.

### 10.4 Stays

A tile dragged onto a chat or terminal; the system's open and save dialogs; edge scroll; Media as a panel; `media-*` and `media-modal-*` of the driver; the strip's Attach. The strip: `media::strip(link, cx)`, squares as DS, wrapping, live.

## 11. Services and forwards (P1i)

Web: `V/{crundi-services,crundi-forward-form}.js`, CSS `services.css`; R7c 3.6; DS › Services. Android: `A/operations/Services.kt`, `Forwards.kt`.

| # | Today | Becomes |
| --- | --- | --- |
| SV1 | one page of tall cards | the list beside the service from 760; narrower with Back |
| SV2 | no count; no All projects with one open | "2 of 3 running"; the project or All |
| SV3 | `crashed` is grey and in capitals | the dot of DS; Starting, Stopping, Restarting until the state says so |
| SV4 | green, yellow and red figures, filled | `figure`: grey, red from 85% |
| SV5 | rows of buttons | Start or Stop and `row_menu` with Port…, Log, Delete…; greyed with the reason |
| SV6 | command, uptime and a pid | the service's page: who added it, project, command, folder with Copy, port, measured by which containers |
| SV7 | an address is typed into the card; Off removes at once; pressing the one that is on starts the tunnel anew, so **its address changes** | "Reach it from outside" with its four and one line of what each is; asks before it removes; nothing happens to the one that is on |
| SV8 | the log by a button, never read again, errors not marked | on the page, `log_view`, read again when the state changes |
| SV9 | forwards: no menu, **deleted without a question**, shown to a collaborator | DS's rows; Copy, Project…, Warn me, Remove… (asks); the owner's only |
| SV10 | Register closes when refused | a form |
| SV11 | "waiting for the owner" is a green toast, for two of three | the notice, for all three. *Prove first* what `kit::refused` makes of a 202 at Register |
| SV12 | the port and Delete of another's service fail with a toast | greyed: "Only for services you added" |

**The add-forward form** (`forward_form.rs`; `open(Opts { port, service, container, project }, done)`): one for Services, Docker and Info, in the words of `CrundiForwardForm`. The name is checked as it is typed, with the address it will have; "A name of its own" greyed with its reason; Public asks; "Warn me if it goes down" at once.

Files: `services/{mod,store,list,page,reach,forwards,register,kit}.rs`. Stays: reload after a reconnect, `last_url`, the uptime (now `w::elapsed`, today it stands still), every `services-*` action.

## 12. Docker (P1i)

Web: `V/crundi-docker.js`, CSS `docker.css`; R7c 3.7; DS › Docker. Android: `A/operations/{Docker,DockerContainer}.kt`. Files: `docker/{mod,store,bar,containers,stacks,things,forwards,system,detail,logs,stats,jobs,fmt}.rs`; its shell moves to `operations/src/shell_term.rs` with the four message names as a parameter, for Workers.

| # | Today | Becomes |
| --- | --- | --- |
| DK1 | tabs, Refresh everywhere, no engine version | DS's bar: segment or select, counts, "Engine 27.x", one primary, the cleans in "…" with "Remove stopped containers", which is missing |
| DK2 | squares and five figures (B6) | the count line |
| DK3 | "press again"; Restart and Pause ask nothing | `ask` with what it means; Rename and Remove are forms ("Also its anonymous volumes", "Stop it first") |
| DK4 | stacks as flat cards, all drawn | a tree that folds and is remembered; Pull; "Needs the compose file, which was not found" |
| DK5 | a filter that misses a stack's image, a volume's folder, a forward's words | as the web |
| DK6 | volumes and networks without folder, use, or why Remove is off | with them |
| DK7 | forwards without project, watch or the owner's answer | the shared form and rows |
| DK8 | orphans: a number | their names; which failed |
| DK9 | System without warnings and Retry | with them |
| DK10 | a container's page: all buttons in a row; **Overview and Inspect stay old after a start or stop** | crumbs, a segment, "…"; read again |
| DK11 | dates with slashes and seconds | `day.rs` |
| DK12 | coloured stats; lost each time they open | `figure`, kept while the tab lives |
| DK13 | a log jumps to its end every 0.7 s and at every start, loses its place at 5,000 lines, begins to follow unasked | `log_view` |
| DK14 | a failed poll replaces the list, no Retry; a failed status reads "cannot reach it" | the list stays; `not_loaded` |
| DK15 | leaving a view empties it | kept, with its scroll |
| DK16 | Pull forgets the name when refused; a job's drawer cannot be put away | a form; folds, and can go on unseen |

Stays: the real terminal in Shell with its choosing, paste and 5,000 lines, alive while the tab is hidden; colours in a log; the forwards kept 15 s; no Docker, no tab; every `docker-*` action.

## 13. Workers (P1j), new

Web: `V/crundi-workers.js`, CSS `workers.css`; R7c 3.9; DS › Workers; `features-that-stay.md` "Phase 7c: Workers". Android, the nearest model for a client that is not a page: `A/operations/{Workers,WorkersModel}.kt`. Files: `workers/{mod,store,list,page,storage,clean,dialogs,jobs,term}.rs`; the rules in `core/src/workers.rs`.

**The PC client has none of it today**; `/api/workers` is used only to join this PC. The web is copied whole, so there is no list of gaps but this one of parts:

| Part | Web | Notes |
| --- | --- | --- |
| **WK1** List | `drawBar`, `drawList`, `rowModel`, `dotOf` | the owner's only; list beside page from 760 |
| **WK2** Add a PC | `addCard` | code and command with Copy; "until 14:12"; one timer at its end; codes waiting; "<name> joined". First the way without a code: this client's Settings › This PC, a button that opens it |
| **WK3** Its page | `drawDetail` | state line, figures, labels, what it may do, storage, jobs, terminal, tools found, from the PC, history, its key: the web's order |
| **WK4** What it may do | the switches | at once; refused: back, with the reason |
| **WK5** Storage | `storageState`, `drawStorage` | eight states; the disk; groups by project; a copy's row and menu; chosen ones in a bar that stays in view |
| **WK6** Removing | `removeCheck`, `removeCopies` | safe, asks, or blocked with its reason. **One copy that holds work: its folder's name is typed. Several: each is ticked by name** (DS, Decided in phase 7c) |
| **WK7** Free space, clear caches, its own files | `freeSpace`, `clearCaches`, `clearOwn` | each says what it frees before it asks |
| **WK8** A cleanup | `cleanCard` | per item, then what it freed and what stayed; put away |
| **WK9** Refusals | `REFUSED` | seven, word for word: `expect.refusals` |
| **WK10** Jobs | `drawJobs` | newest 15, open for the output, Cancel |
| **WK11** Terminal | the `worker-term-*` messages | `shell_term.rs`: `ref`, `worker`, size; at most 8 at one PC; the caret stands still; **the server ends it when the connection drops, so after a reconnect it says "The shell ended"**, and a new one is a press away; closed when another PC is chosen |
| **WK12** Its key | `revoke`, `remove`, reissue | ask |

- `POST /api/workers {action}`: `code`, `reissue`, `set`, `rename`, `revoke`, `remove`, `history`, `jobs`, `job-log`, `job-cancel`, `worker-storage`, `worker-storage-status`, `worker-storage-clean`. Shapes: the head of `src/workers.js` `act`, and the fixture.
- **Opening a PC asks only for its status, not for a new scan**; "Measure again" does.
- Live: `workers` (a reload at most once a second, only while shown) and `worker-storage`, over the socket or the event stream.
- An offline PC: its last report with its age and no actions. An older PC app: "needs-update". An older server: 3.1.
- `core/src/workers.rs` passes every part of `workers-storage-ui.json`: rows, states, groups, `removeCheck`, the clone with its chats, free space for 0, 7 and 30 days, results, refusals, sizes.
- **Not added**: a mark on "this PC" in the list. No client has it.

## 14. Info (P2k)

Web: `V/crundi-info.js`, CSS `info.css`; R7c 3.12; DS › Info. Android: `A/operations/Info.kt`. Files: `info/{mod,now,server,reclaim,people,forwards,log,rules}.rs`.

| # | Today | Becomes |
| --- | --- | --- |
| IN1 | one long list | two columns from 1100, uptime in the bar; no Refresh |
| IN2 | words and one coloured line for the CPU | the tiles: cores, memory, disk, swap, load, traffic in and out; `figure`; no tile for what the machine has not |
| IN3 | three cards, nothing to copy | "This server" as `kv` with Copy and System |
| IN4 | Reclaim by a second press; no reason when off | asks, naming what goes; greyed with why |
| IN5 | rows of buttons for people; **H7** | a card per person, `row_menu`; Revoke, Remove, New passcode, Merge and the sandbox ask. **Merge shows the commits, and where it conflicts it cannot be pressed** |
| IN6 | Extend and Limit as typed text ("7d", "2M") | forms with their choices |
| IN7 | "Remove" does not say what is lost | that work not committed goes |
| IN8 | an invitation form always open, kept full after success, 12 hour dates | "Invite someone"; the passcode once, Copy for each line and everything with projects and end |
| IN9 | **no Forwards at all** | grouped by what is behind them, with `forward_form` and its rows. The groups' words: DS |
| IN10 | the log says "(loading...)" for ever after a failure, loses lines that come while it loads, always jumps to its end | `log_view`; Open gives it the whole tab |
| IN11 | failures as a sentence | `not_loaded` in each part |

Stays: the row of a server that is offline; 2,000 lines kept; allowed sites; the sandbox; usage reset; every `info-*` action.

## 15. Homepool (P2k)

Web: `V/crundi-homepool.js`, CSS `homepool.css`; R7c 3.8; DS › Homepool. Android: `A/operations/Homepool*.kt`. Files: `homepool/{mod,store,networks,this_pc,access,key,requests,activity,editor,once,rules}.rs`.

### 15.1 Gaps

| # | Today | Becomes |
| --- | --- | --- |
| HP1 | four fixed tabs; "Requests 0" third; opens on Networks | Requests first and only while some wait, and it opens there |
| HP2 | an Add button per tab | one Add with its menu |
| HP3 | "2/5" over words in capitals | `stat` tiles |
| **HP4** | **"This PC" is not on the page at all**: sharing it works only through the test driver | 15.3 |
| HP5 | a node: one line of words, a select, a switch, three buttons; "up 4m", which goes stale | DS's row with the data of today, the meter of its cap, clock times, `row_menu` |
| HP6 | keys as cards with "How to use" inside | a row that opens the key's page: facts, what it is for, how to use it with Copy for each line, port block, slots in use |
| HP7 | the way out in other words; "off" missing | `hp_words.rs`: up, using the server, none and why, off |
| HP8 | answered requests at half strength among the waiting ones; Refuse at once | waiting ones as cards; Refuse asks; the answered in Activity, with where and when |
| HP9 | the log in three columns, without by whom and from where | sentences, `log_view`, refused logins marked |
| HP10 | a chat by eight characters, the browser's key as "software" | its title; "PC browser" |
| HP11 | the access form in a dialog, the end typed as text, no checks | a page, quick ends and `w::when`, the reasons under the rows, "Leave this page?" |
| HP12 | shown once: one block | user and password with their own Copy, status, "Copy the setup" |
| HP13 | a switch jumps back while the answer is under way; late answers win | holds until answered; numbered |
| HP14 | "connect ECONNREFUSED" | the web's words |

### 15.2 Stays

The painted QR; codes wiped at sign-out; `shown` and `polling` in the driver; all of `desktop/src/homepool.rs` (share, start, stop, forget, the refusal of private addresses, the pause of a stream).

### 15.3 This PC

`node_host()`'s status drives the card: shared or not, its network, the switch, since when, open now, data, slots, today's use, which keys used it, its log, Move to…, Stop sharing… (asks). Without a host (a build without `desktop`) the card is not drawn. "This PC runs the server" when the client's own server is the one signed in to; when the PC is shared with **another** server than this one, the card says so ("Shared with <host>") and has only Stop and Stop sharing. Before it is drawn, `streams` is repaired: a closed stream is taken off twice (`desktop/homepool.rs` 292 and 367), so "open now" would be wrong.

## 16. Settings (P2i, P2j)

Web: `V/{crundi-settings,crundi-settings-cru,crundi-settings-store}.js`, CSS `settings.css`; R7c 2; DS › Settings. Android: `A/operations/Settings*.kt`, `Skills.kt`.

### 16.1 Card 74b8778a6b551604, its text

"Rust PC client settings parity: 'Tickers and triggers' under Cru, and 'PIN and PC lock' (with auto lock) under Access."

- **Tickers and triggers**, in Settings › Cru › Voice assistant: the list of Cru's wake-ups, the built-in heartbeat included, each with its switch and its schedule, as on the web; hidden when the server has none.
- **PIN and PC lock**, *not* under Voice assistant: a section of its own under Access. Set and change the one PIN, 4 to 8 digits, used by the PC lock and by kid mode, with the note on five wrong tries. Lock the PC: "Lock, visible" and "Lock, full", unavailable until a PIN is set, or "Unlock the PC" with the locked state and since when. Auto lock: on or off, after N idle minutes (the server's list), full or visible, saved when it changes; the hints on idling and on the keys (Ctrl+Shift+L, Super+Shift+L).
- Kid mode stays under Cru and points to Access › PIN and PC lock.
- Endpoints: `/api/voice/kid`, `/api/voice/kid/pin`, `/api/lock`, `/api/lock/start`, `/api/lock/auto`, `/api/lock/end`. Hidden, or "not supported by this server", when the server lacks them.
- Todos: 2f73f4ea the tickers; 5101caf8 the PIN with its error and lockout; f73dd8bc lock and unlock; d559da32 auto lock; 87661b7f missing endpoints; 1345f27d pictures compared.

The wording is the web's since 7c: "Lock now" with **Screen visible** or **Full**.

### 16.2 The frame

Files: `settings/{mod,pages,frame,server,config,chats,prompt,general,notify,signin,sessions,phone,device,voice,wakeups,kid,pin,rules,speaker}.rs`, `skills/{page,list,store,backup}.rs`.

`pages.rs` is one table, `Page { id, group, title, icon, when, news, make }`, the web's `ORDER`: Updates; Configuration; Backup and restore; New chats; System prompt; Skills; Usage and idle panes; Voice assistant; Kid mode; Notifications; Sign-in; PIN and PC lock; Signed-in devices; Phone app; This PC; What's new. Each is an entity made when it is first opened, with its own load, its own dirty state and Retry. List beside page from 760, else one with Back. **A page loads when it is opened and when it is older than 5 s and nothing in it is touched**; never by a tab switch, never by another page's save.

| # | Today | Becomes |
| --- | --- | --- |
| ST1 | sixteen folds under one another, all alive | pages |
| ST2 | H9: fields filled again | above; Save in the foot; "Leave this page?" |
| ST3 | no second line, no notice | news only: "On now", "Not set", "1.23 of the app is available"; an update as a notice |
| ST4 | "checked 1m ago", AM and PM | `day.rs` |
| ST5 | a refused switch stays switched | goes back, with the reason in its row |
| ST6 | sign out, Revoke, Sign out the others by a second press; the push key removed at once | ask |

### 16.3 Its pages

| Page | Missing today | Stays from the PC client |
| --- | --- | --- |
| **Updates** | why an update failed and its log after it; the notes' link; "Updating Crundi" until the new server answers (today an error takes its place); "updates with the app" (B10). After Restart the client reconnects as it always does, then reads the page again | |
| **Configuration** | the three Telegram fields of an older server; Restart after Save; the path of the file; values trimmed; an example path of the **server's** system | |
| **Backup** | hours and how many are checked; Test, runs, waiting and staged notices as DS; `w::when` for the hour | the notice over the app, at the web's corner; restore at first sign-in |
| **New chats** | the page | delivery 2's two rows (`chats` slot) |
| **System prompt** | "9 of 8000"; too long is said, not cut. A project switch does not empty what is typed | |
| **Skills** | list by scope, a skill's page, a file's page, Add as a menu, sources in words | upload by the system's dialog, download, restore |
| **Usage and idle panes** | the two together; a refusal in the row | |
| **Notifications** | where, then the 19 events with one select each; `factory` has no row today; only the changed one is sent | the system's own notifications are the PC's "This browser": no row for it |
| **Sign-in** | a row per method with state, next step, "…", switch; the code with Copy, "Open the authenticator" and "I have it"; Stop waiting | |
| **Signed-in devices** | this one and the others in two parts | |
| **Phone app** | pairing, push key with Test, relay | |
| **This PC** | parts: App (version, channel, look for updates, start with the system), Terminals (New line key), Worker, Widgets and browser (B10). The worker's folder follows its state | all of it; the update's dot on the tab |
| **What's new** | a row that opens it | |

### 16.4 Cru

Order: DS › Voice assistant. Missing today: the brains compared; the voices as a step further in with Hear; switches where checks are; spending as rows with their own error; the notebook's search; Tickers and triggers. Saving keys never clears limits. **On this device** (slot `voice-device`): Push to talk with its key, Hey Cru with training and voice check, unchanged in what they do.

**Tickers and triggers** (`wakeups.rs`; `V/crundi-settings-cru.js` 232 to 252): `GET /api/voice/wakeups`, `POST {id, action: enable | disable | delete}`. A row: name; the server's `summary` as it is sent (never put together here), purpose, "Last woke Cru 14:02, 3 in all. Made by you."; the switch; the bin for all but the built-in heartbeat, which asks. Tickers before triggers. Empty: "Nothing wakes Cru by itself" with its example. Under it the sentence with the limit and how many were used. After Keys, before Memory. Not shown until there was a good answer. Read again at the `voice-wakeups` event, since "Stop everything" pauses them too.

**Kid mode** (`kid.rs`): the page does not exist today, only start and end. All of the web's (`V/crundi-settings-cru.js` 533): start, "Uses your PIN" which opens the PIN page, how kid Cru talks, improving games at night, progress with its range and subject, games (on, off, back a version, seen), name, what is remembered, instructions. While it runs: off, with the line. `voice-kid` and `voice-kid-games` keep it true.

### 16.5 PIN and PC lock (`pin.rs`)

As the web (`crundi-settings-cru.js` 646 to 702), from `GET /api/voice/kid` and `GET /api/lock`:

- **PIN.** Set or Change; a hidden field of digits, 4 to 8; "4 to 8 digits. Five wrong tries lock it for a minute, then longer." The server's refusals in the form (400, 423). While kid mode runs, off: "Kid mode is on: end it to change the PIN". The server tells nobody of a change, so the page reads both again after it and each time it is opened.
- **PC lock.** "Set a PIN first", "Unlocked", "Locked, screen visible", "Locked" (B5). Lock now asks which; `/api/lock/start {mode, by: "settings"}` and then the client locks through `pclock` as for the keys.
- **Auto lock.** Switch, After (from `autoMinutes`), As; each saved at once by `/api/lock/auto`; the client's own idle clock (`idle.rs`) takes the answer. Without a PIN off.
- **Under it** the web's words. The slot `pin-keys` (from `hotkeys.rs`) changes them where they would be untrue: a key taken by another program is left out with "Another program uses Ctrl + Shift + L"; on Wayland and macOS, where neither can be had, "Lock it from here, the tray or the phone". The auto lock is one setting for every PC signed in to this server, as today.
- `pclock.rs` keeps `pinSet`, `since`, `by` and `autoMinutes`, which it drops today. Its clock stops when a visible lock turns full (`tick` has ended by then): it starts with the mode. (If delivery 3 has not repaired it.)
- `/api/lock/end` without a PIN is for the web and the phone; the PC's Unlock row calls it too, but the lock screen never offers it.

## 17. Browsers and the drawer (P1k)

Web: `V/{crundi-browsers,crundi-browser-drawer}.js`, CSS `browsers.css`, `browser-drawer.css`; R7c 3.10, 4; DS › Browsers and the browser drawer. Android: `A/browser/**`. What the drawer **does** is finished (`browser-rework.md` and delivery 1); this is its look, its bar and the gaps below. Files: `desktop/src/panels/{homepool,passwords,history,annotate,clear}.rs` out of `ui.rs`.

### 17.1 The tab

| # | Today | Becomes |
| --- | --- | --- |
| BR1 | two rows, "+ Open"; Enter does nothing; `localhost:3000` goes out bare; an empty address is a toast | the bar as the form; Enter opens; `http://` is added as in `address()`; the field marked; busy |
| BR2 | a list in one column | cards, three, two, one |
| BR3 | "Click to take screenshot"; the old picture goes; no time | the picture kept, dim while the next is taken, with its time; pressed again it opens in the viewer; "No picture: …" |
| BR4 | the raw key as a name, "on the server" | the site's name; "This server" or "Desktop app", as the web; the project, size, console lines |
| BR5 | address and three buttons in every row; closes at once | `row_menu`: Go to, Screenshot, **Open in the drawer** (missing), Close, which asks |
| BR6 | a failure is a toast over nothing | 4.1; the older server |
| BR7 | the pictures of closed browsers stay in memory, and are read on the drawing thread | let go; read beside it |

The two toasts "Browser opened" and "Browser closed" go: the card comes and goes. `browsers.mjs` checks the card.

### 17.2 The drawer

| # | Today | Becomes |
| --- | --- | --- |
| BD1 | its own width | DS's, once: a width he chose stays |
| BD2 | its tabs take no keys | arrows, Home, End, Delete |
| BD3 | the network menu asks after it opened; "(no exit up)" | asks first, with each network's way out under it |
| BD4 | device sizes in the label | at the right; Custom as a form |
| BD5 | panels take the page's place; Esc does nothing | they lie over it, under the bar; Esc closes. The page is a texture, so this works; it keeps its size and is not told |
| BD6 | clearing data: a panel, the site always asked, toasts | a form; the site only for "Only this site" |
| BD7 | history with a button in its head, the year always | its foot; `day.rs`; the empty text |
| BD8 | passwords: several shown for ever; a delete that does not name it; the old name of the PIN page | one at a time, hidden again after 30 s; named |
| BD9 | **the ticks of a homepool panel are thrown away by the next answer** (`reset_picks`) | kept until saved |
| BD10 | "Make the PC browser key" and "Save" in red | primary |
| BD11 | Send to chat only copies | fills the composer of the open chat; none open: copies, and says so |
| BD12 | "Unloaded while not shown" | the web's words with how long |
| BD13 | empty: words and a button | globe, words, Open a tab |
| BD14 | closing all loads the unloaded ones first; the project's name with capitals is not matched to its key | closes them as they are; lower case |

Stays: pages that boot, fail and are made again; sleep after 5 minutes and unload after an hour; DevTools; popups as tabs; sizes and touch; downloads with the system's dialog; passwords in the system's store; suggestions; annotations and a chat's marks; Claude's hidden browsers; the two cursors in their own colours, the only ones that are not tokens.

## 18. Secrets (P2h)

Web: `V/{crundi-secrets,crundi-secret-lock,crundi-chat-secrets}.js`, CSS `secrets.css`; R7c 3.11; DS › Secrets. Android: `A/operations/Secrets.kt`. Files: `secrets/{mod,store,list,form,lock,request,dock,rules}.rs`; the tab's id stays `secrets`, the driver's `vault-*` too.

| # | Today | Becomes |
| --- | --- | --- |
| SE1 | "Add a secret" stands open on the page | Add opens a form |
| SE2 | the value is typed in the open | a hidden field with an eye, several lines |
| SE3 | five buttons in a row; Copy only when shown | eye, copy (asks for the lock and shows nothing), `row_menu` |
| SE4 | no age, no old lock | "today", "N days ago", then the day, as of the last draw; "Old lock", "Old PIN" with their titles |
| SE5 | **a value stays until the tab is left** | hides after 30 s by one timer each, when he leaves, and when the secret goes |
| SE6 | the PIN over the whole page, Esc only | the lock's dialog; six dots for a PIN; refused, it stays with the reason; a press outside cancels |
| SE7 | the current lock is always asked at an edit | only when the value or the lock changes |
| SE8 | requests as a yellow box | "Waiting for you" with the count; the request card: what for, the command in a box, "Claude will be able to read this value." or that it will not; the lock in the card; "Allow for this chat" with how long; Reject, Allow |
| **SE9** | **a request shows only on this tab**; elsewhere the shield says "Open secrets" | the same card floats over every other tab, bottom right (`dock.rs`, `register_overlay`), as W's `sec-dock`. Not over the compact page of a factory's transcript twice. The parts of the deleted `factories/cp_head.rs` (4a, K5) that drew it are its start |
| SE10 | the search always | from eight secrets on |
| SE11 | `{ok: false}` reads as "no secrets"; no older server | 4.1; "No secrets yet" with Add |
| SE12 | a server without `secret-passphrase` gets a passphrase it does not know | six digits there |
| SE13 | each key typed draws the whole screen | the field's own entity |

Stays: the queue that offers a new lock ("A new lock for <name>", Not now, Update); values wiped at sign-out; the filter that keeps a PIN to digits; the badge. A value never goes into a log, the driver's `props` or a picture: the pictures show a seeded one.

## 19. Inbox (P2h)

Web: `V/crundi-inbox.js`, CSS `inbox.css`; R7c 3.13; DS › Inbox. Android: `A/inbox/**`. Files: `desktop/src/inbox/{mod,store,threads,thread,message}.rs`.

| # | Today | Becomes |
| --- | --- | --- |
| **IX1** | **no Copy, and no text can be chosen** (0ce4b69d) | Copy on each message: `plain_text::whole`, title first, "Copied"; the words by `w::markdown`, which can be selected; a change elsewhere never draws a message anew that did not change, so what is selected stays |
| IX2 | the words as raw text with their marks | Markdown |
| IX3 | no way from a message to where it points | "Open chat" or "Open" under it, when it leads somewhere its conversation does not |
| IX4 | a message is deleted at once; a conversation closes silently | both ask |
| IX5 | "Mark all read" always; no Refresh, no menu | only while something is unread; Refresh; `row_menu` |
| IX6 | "5m", "now", "Nov 3", which go stale | `day.rs` |
| IX7 | a failed load reads as empty; no loading | 4.1; the older server |
| IX8 | read as soon as it comes, also with the window hidden | when it is on screen in an active window |
| IX9 | older pages are lost at the next event; a link to an old message is not found | they stay; it reads back five pages at most |
| IX10 | pictures open in the system's program | the viewer, with Download |
| IX11 | an indigo edge for unread; two columns always | the dot; one at a time under 760, with Back |

Stays: the count at the rail; the picture with letters; both lists virtual; events gathered for 150 ms; downloads with a name of their own; a notification's press; following the newest.

## 20. Build order

One lock for three people; `check -p` and `test -p` of one's own crate are the everyday turns, a whole client at most once a step (`redesign-8.md` 12.1). `theme`, `widgets` and `core` rebuild everything: in turn 1 and in the sweep, never between. `planning`, `workspace`, `operations` and `desktop` build apart, but `desktop` waits for the other three, so a change in them is followed by at most one `desktop` build a turn.

| Turn | Has the lock | Meanwhile |
| --- | --- | --- |
| 0 | B2's repairs, if you say so, in a gap of delivery 2 or 3 | Android developer 2 writes B4's rules |
| 1 | **N9**. Joins | P1 writes Media and the viewer; P2 writes Settings' frame |
| 2 | **P1h**: `shell` (viewer), `workspace`, `planning/media.rs`; one client. Joins | N writes Notes, its saving first; P2 goes on |
| 3 | **P2i**: `operations`; one client; its suites. Joins | N finishes Notes; P1 writes the form, Services, Docker |
| 4 | **N10**: `planning`. Joins | P1 goes on; P2 writes Secrets and the Inbox |
| 5 | **P1i**, then **P2h**, one client for both | N writes the mind map |
| 6 | **P2j**: `operations`, `desktop` | N goes on; P1 writes Workers |
| 7 | **N11**. The keys on Linux; then the Windows VM, nothing beside it | P1 goes on; P2 writes Homepool and Info |
| 8 | **P1j**, then **P2k**, one client for both. Join | N writes Schedule; P1 writes the drawer |
| 9 | **N12**, then **P1k**. Join | P2 takes the web's pictures; review reads since turn 4 |
| 10 | The tree: all fixes of the review in one build | |
| 11 | **N13**, the sweep: names by script, one build; by hand what is left, one build. Nobody else has open work | |
| 12 | The delivery's tree: whole build, all tests, the suites of `planning`, `workspace`, `operations` and `desktop` once; Windows by `pc-win.sh` | UAT |

- The sweep touches every crate, so it is last and alone. If a fix is open then, it joins first.
- If someone falls behind, a **whole** part moves: B1 names them. Never a file in the middle.
- **Builds**: every handoff adds its lines to `redesign-8.md` 12.2.

## 21. Where the documents and the web's code differed (B9)

Corrected on 23 Dec in `design-system.md` and `redesign-7c.md`, each read in the code first; those files now say what the web does. What was wrong, for whoever read them before:

| Document said | The code, and now the document |
| --- | --- |
| DS › Services: Off acts at once; the page's bar has Start or Stop and "…"; another sentence for a bad name | Off asks when it removes a forward, and the way that is on is left alone; Restart too, when wide; the shared form's words |
| DS › Docker: "2 d ago"; Pull always in "…"; a select "on the phone"; Restart not among what asks | "3 days ago"; Pull and Add forward are the view's button, in "…" under 900; a select under 700; Restart asks, a stack's Stop, Restart and Down too |
| DS › Homepool: "a chat asked for access" in the log | "A chat in harbour asked for chat access" |
| DS › Workers: a job's log up to 360; an expired code at 45%; copies that need no confirming are listed | `ds-pre`, 320; `--t3`; they are counted |
| R7c 3.9: opening a PC scans; "As of …"; the largest first | the status only; "Measured …"; by project |
| R7c 2.1: 18 events. R7c 3.2: a select for the map's projects | 19, `factory` when the server sends it; a menu with ticks |
| DS › Mindmap: the window losing focus closes the box | another window in front leaves it open |
| DS › Schedule: "Once, Thu 24 Dec 2026" | the year only when it is not this one |

Two rows are the PC client's own, noted as such in DS: the **kid mode card** is in the side bar (delivery 3), and Notes' **"Offline, kept here"** is `--bad` in the tab and in a pane. The web's tab has it grey and Android `--warn`: three clients, three colours, for the Director to bring together.

## 22. Checks

Rules as in `redesign-8.md` 11: on the PC only, through `tools/pc-build.sh` and the one lock; a passed test is not run again on the same code; the handoff names the commit. No sign-in of the owner's is used; suites that start a chat run against `tools/stub-server.sh`.

### 22.1 Tests

| Part | Unit, headless | End to end |
| --- | --- | --- |
| N9 | sizes equal the CSS (read from the file); `day.rs` over midnight and a year's end; `watch`: nothing asked while hidden, once on return, never two at a time; `form` asks from three changed fields; `not_loaded` tells 404 from 500 | gallery: the new pieces, at rest no frame |
| N10 | H1 to H4, H14 each; the line of saves: refused, offline, conflict with a copy that fails, a letter typed while a load is under way; Markdown there and back for every block; list and trash words | `notes.mjs`, `notes-code.mjs`: words typed, project switched at once, back: they are there; the same with the server stopped; a page changed by a second client; keys of the web's list |
| N11 | layout by `mindmap` cases already there; walk, folds, filter counts; the queue: a refused parent keeps its children; the help and the test from one table | `mindmap.mjs`, `-press`, `-look`, `map-view`: **every key of DS's table, with the focus rules of 8.4**; a pan inside the margin renders nothing; Move, Link, details beside the map; a refused idea survives a reload |
| N12 | `sched_words` from the web's cases; the draft: drawing never changes it, with a board that failed, a service that went | `schedule.mjs`: each kind made and edited, two presses save once, refused, gone, a list that keeps its scroll |
| P1h | kinds and links; late answers; the queue of uploads by place | `workspace.mjs` Media: drop, a failure with Retry, the event; the viewer with a picture, a PDF, a video: Next, Esc, focus back |
| P1i | `crashed`; states until confirmed; the forward's name; `shell_term` with both sets of messages; a log at 5,000 lines | `services.mjs`, `docker.mjs`: moved to the new words; Public asks; another address that is refused leaves the old one (H12) |
| P1j | **every `expect` of `workers-storage-ui.json`** | `workers.mjs` with a PC played by the test, as `scripts/test-workers-ui.mjs` does: join, switch refused, storage in its eight states, one copy typed, several ticked, a cleanup with a refusal, the terminal, a reconnect ends it |
| P1k | `address()`; history's words; picks kept | `browsers.mjs`, `drawer.mjs`, `passwords.mjs`: BR and BD rows; a panel over a page |
| P2h | `plain-text.json`; the 30 s; what an edit asks; requests by kind and lock; `whole` with a cut title | `vault.mjs`: add, copy unseen, edit, upgrade, a request answered from another tab; `inbox.mjs`: Copy, selection kept through an event, read only when seen, older pages kept |
| P2i, P2j | the table equals the web's `ORDER`; H9; spending; a refused switch; tickers' row; PIN rules, 4 to 8, 423 | `settings.mjs`, `skills.mjs`, `pin.mjs`: each page opened alone, leaving with a change, PIN set and changed, lock both ways, auto lock saved and used by `idle` with a fake clock, a server without each capability; `wake.mjs`, `electron/*` with the new page names |
| P2k | H5, H6; `hp_words`; the stream count; groups of forwards | `homepool.mjs`, `info.mjs`, `node.mjs`: the key of the browser changed and still its own; This PC shared and stopped; a merge with a conflict |
| N13 | `check.sh`: no old name, no `IconName`, no Lucide of ours | the gallery's pictures before and after the script are equal |

**Still**: each tab, open and untouched for 3 s, moves no `rendered()` counter; Services, Docker and Info with figures that do not change neither; with the window minimised no request goes out. It measures nothing.

**Old words in tests**: the suites pin today's wording in about forty places ("NODES UP", "press again", "ADDING IDEAS", "every section starts folded", "Uploaded 1 file"). Each part moves its own; a check is moved, never dropped.

**Windows**: fixtures through the CRLF helper; a server's path is never taken for this PC's; `USERPROFILE` beside `HOME`.

### 22.2 Pictures beside the web, same size

1440 × 900, those marked * at 1024 × 700 too, in `native-v2/screens/redesign-8/4b/<name>-{native,web}.png`, both from one server with `scripts/seed-tabs-try.mjs`. The old pictures of these screens are replaced.

**Notes** 1 list and page* · 2 every kind of block; "/" open; blocks chosen · 3 trash; empty; not saved · 4 in a panel; its chooser
**Mindmap** 5 the map* · 6 chosen, typing, about to be deleted · 7 details beside it; edit · 8 Move, Link · 9 filter, projects, finished hidden · 10 not saved; empty; help · 11 in a panel at 600 and 420
**Schedule** 12 list* · 13 the editor, each When · 14 conditions, errors · 15 called, its address
**Media** 16 tiles* · 17 menu; uploading, one failed; dropping · 18 a card's media · 19 the viewer: picture, video, PDF, a file it cannot show
**Services** 20 list and service* · 21 a crashed one; its log · 22 the forward form; Publish? · 23 a collaborator
**Docker** 24 containers* · 25 stacks, images, volumes, networks · 26 forwards · 27 System · 28 a container: overview, logs, stats, shell · 29 a job; not reachable
**Homepool** 30 networks with This PC* · 31 requests · 32 access, a key's page · 33 the form · 34 shown once · 35 activity
**Workers** 36 list and PC* · 37 storage, all kinds of copies · 38 one copy typed; several ticked · 39 a cleanup, running and done · 40 offline; needs an update; older server · 41 add a PC; jobs; the terminal
**Browsers** 42 the tab* · 43 the drawer with a page* · 44 its four panels, clearing data · 45 empty, unloaded
**Info** 46 the page* · 47 people, a merge that conflicts, the passcode · 48 forwards; the log open
**Secrets** 49 list*, a value shown · 50 add, edit, the lock · 51 a request here and over another tab
**Settings** 52 each of the sixteen pages, 53 to 60 those with states: updating, an update failed, a backup running, a skill and its file, voices, tickers, kid mode running, **PIN: none, set, locked, auto lock on*** (card 74b8778a) · 61 leaving with a change; narrow with Back
**Inbox** 62 a conversation* · 63 text chosen, Copied · 64 narrow; empty; failed

The web halves already taken for 7c's UAT are used again where the screen is unchanged since.

**The web's halves are taken** (24 Dec, 237 states, 15 at 1024 wide, 4 at 700): `notes/web-4b/<state>-web.png` in the run's data folder, by `native-v2/test/tools/shots-{states,seed,answers,front}-4b.mjs`. Where a picture and this list differ, this list is right: What's new is a window opened from Settings' order (picture `whats-new` of delivery 1); clearing browser data is a dialog and the drawer has three panels (History, Passwords, Homepool); "This PC" is compared with `settings-device-app`; "since" of the lock (B5) comes to the web in this run. **Faults of the web seen in them are not copied** (card 2c1d065ee9847314): "Show all" of hidden ideas and "No pages yet" stand once, every time is local, a project is called by its name and never its alias, a refused save's alert covers no field, a floating notice covers nothing and never repeats the page's own, Heartbeat's last words are whole, a link to a deleted card says so.

**The web's repairs of 24 Dec that the PC client follows here:** "Offline, kept here" is `bad`; unsaved words of a page deleted for good become a page of their own; one idea's edits go one after the other, a new unsaved idea outlives a deletion above it, a refused deletion puts everything back; a link to a deleted card reads "removed", with no Open; "Scope to a project, or link a task" (planning `mindmap/draw.rs` 333 has the old one); another project keeps a schedule's Kanban conditions; a refused save's alert has a row of its own; an address is changed by adding the new one first; "A backup is due" and kid mode's card have their own place between the tab bar and the page (`.shl-notices`: one line from 720 wide, no height when empty) and do not stand on the page that says the same.

### 22.3 "Done when", delivery 4b

| Run's line | How |
| --- | --- |
| Every todo and card of the delivery passes | section 1's rows; H, NT, MM, SC, MD, SV, DK, WK, IN, HP, ST, BR, BD, SE and IX one by one, by UAT |
| Matches the web screen for screen | 22.2 |
| No feature discontinued | `features-that-stay.md` "Phase 7c" and R7c's tables walked on the PC; the "Stays" of each section. Removed on purpose: press again (asks), Docker's squares and figures, logos at Sign-in (B6), the map's dots, two toasts of Browsers, "Show Mini" (delivery 1) |
| Nothing drawn while idle | 6.2 in review; the still checks |
| The mind map by keyboard | 8.4 by hand and by test, Linux and Windows |
| An older server | one whose list leaves out 3.1's, one at a time, and one whose routes answer 404: every tab says it, no error, nothing asked twice |
| No old name, no Lucide of ours | `tools/check.sh` |
| Tests, CI, UAT, the owner's try | as delivery 1. CI builds the three systems |

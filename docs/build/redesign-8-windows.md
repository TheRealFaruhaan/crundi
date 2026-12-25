# Build spec: panels in their own window (PC client)

Card `875a1d36bfcf117b`, the owner, 24 Dec: "make it able to drag workbench windows out as separate windows, re attach to workbench when closed." The PC client only: a phone has no windows, a browser has tabs. Base `23a6492d`. The rules of `redesign-8.md` hold and are not repeated. Everything is in `native-v2/`; `vendor/`, `test/` and `crates/` below are in it.

**Read in the source, nothing built or run.** What only running can prove is marked *prove first*. The look is `docs/design-system.md` › Panels in their own window.

Words: **main window**, the client's own; **panel window**, a window with one panel in it; **out**, a panel that is in a panel window; **header**, the panel's.

In one paragraph: a panel's view can be drawn by another window and keeps everything in it, with one small patch to GPUI. The panel's place stays in the saved layout, so putting it back is showing it again, and an older client just shows the panel in its workbench. Three things need care: the layers (menus, dialogs, toasts) are one set for the whole app today; Git, Files, Kanban and others hold one project at a time; and on GNOME with Wayland no app may know or choose where its windows are.

## 0. Questions

### 0.1 For the owner

| # | Question | Recommendation |
| --- | --- | --- |
| **O6** | On your desktop (GNOME on Wayland) an app cannot say where a window goes. A panel pulled out opens where GNOME puts it, not under the pointer, and after a restart its size comes back but not its place or screen. On Windows and X11 both come back. Running the client through X11 instead would give the place, but its text is blurred when the screen is scaled to 125% or the like | **Stay on Wayland and accept it.** Nothing else in the client gets worse for this |
| **O7** | Choose another project in the main window while a Git, Files, Kanban or Notes window of the first is open. Chats and terminals stay live. The others hold one project at a time today | **Bring chats and terminals first, live at all times. The other panels follow in the same feature as each learns to hold two projects** (section 6). Until then such a window stays, keeps its place, and says "Open crundi in the main window to see this", with a button that does it |

### 0.2 For the Director

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **W1** | Your default 2 lets a window be dragged back over the workbench. Moving a window by its bar tells a Wayland client nothing: no place, no end | In a panel window the header's **empty part moves the window** (it is the title bar) and the **icon takes the panel back**: press it, drag over the workbench, let go. The same on every system, and a window moved across the main one never lands in it by mistake |
| **W2** | GPUI ties focus, activation and visibility listeners to the window they were made in, so after a move a text box would have no caret and send no Blur | A patch (i) in `vendor/gpui`, about 80 lines (3.1). It also repairs what is probably a fault today: after × to the tray and Open on Wayland, kept chats' boxes listen to a window that is gone (*prove first*) |
| **W3** | A window that sticks to the pointer while it is torn off (as a browser's tab) needs `xdg-toplevel-drag-v1`. Mutter has it since 48, GPUI does not, and GNOME Shell 49 crashed with Chrome's use of it, which ends the whole session ([2397256](https://bugzilla.redhat.com/show_bug.cgi?id=2397256), [2399795](https://bugzilla.redhat.com/show_bug.cgi?id=2399795)) | Not now. A dashed outline inside the window, and the window opens on letting go |
| **W4** | When the PC is locked in full, or kid mode starts, are panel windows covered or closed | **Closed, and opened again after.** A minimised or hidden window draws no new picture, so its last one, with the chat in it, would stay in the desktop's overview. Cost on GNOME: after an unlock they stand where GNOME puts them |

**Director, 24 Dec: W1 to W4 as recommended.** O6 and O7 were told to the owner on 24 Dec and are built as recommended unless he says otherwise. The place in the run: W-A when GPU step 2 and cloud job F are joined, W-B after delivery 2 and before 4a. Section 1 went to the Native client developer on 24 Dec.

## 1. For N2, from the start

For the Native client developer, before the rest. Nothing here opens a window or changes what is seen; it keeps N2 from being written twice. All in `crates/workbench/**` and `core/src/mosaic.rs`.

1. **A panel does not know the Workbench.** `PaneHead` holds a `WeakEntity<Workbench>` and asks `frame_of(key)`. Give it a host instead:
   ```rust
   pub enum Host { Workbench(WeakEntity<Workbench>), Window }       // Window: filled by step W-B
   pub enum HeadAct { Focus, Press(Point<Pixels>), Close, Pin, Full, SplitRight, SplitDown, MoveLeft, MoveRight, Maximize, TextSize(i8), OwnWindow }
   ```
   The header calls one `host_act(HeadAct, window, cx)`. No other line of it names `Workbench`.
2. **Header and body are one view**, `PanelFrame { key, head, body }`, held by the host and drawn with `.child(frame.clone())`. Making it (`pane()`: `kind_of`, `make`, `PaneHead::new`) is a free function that takes the key and gives a `PanelFrame`; the Workbench only keeps it.
3. **`Frame` comes in from outside** (width, full, pinned, armed, focused), set by the host on the header when it changes. The header's folds use the width of its own bounds, never the main window's `viewport_size`.
4. **Panels are found by `(project, key)`**: `PanelId { project, key }` in the map of frames, even while `project` is always the open one. P2d needs the same (`redesign-8-2.md` 7.2).
5. **The layout can leave panels out.** `Mosaic::layout_without(w, h, out: &HashSet<String>)`: a leaf in `out` takes no space and gets no gutter; a split with nothing left takes none; the gutter knows the two children it stands between (`a`, `b`), not `index` and `index + 1`; shares are not changed. `layout` calls it with an empty set. Tests in core: first, middle, last, a whole split, a pinned neighbour, dragging the gutter across the gap, all out. `leaves()`, Move left and right, Even out, "Share the width out again" and `focus_key` go by what is laid out; `keys()` stays all, `keys_here()` is what is laid out.
6. **One question, one function**: `workbench::place_of(cx, project, key) -> Place { None, Workbench, Window(AnyWindowHandle) }`, today never `Window`. "Is it open", "put it in front" and "is it seen" go through it.
7. **A drag has three ends**, not two: on a leaf, inside the window beside every leaf (nothing), outside the window (`Dropped::Outside(size)`, today nothing). The drag's code does not cut the pointer to the window. And the drop on a leaf is a function that takes a point, `drop_at(id, point)`, so a panel can come from elsewhere.
8. **"…"** keeps a place for "Open in its own window": after Move right, before Rename. Not shown until W-B.
9. **No `cx.active_window()` or `cx.windows().first()`** in new code. Use the `window` of the event, or `place_of`.
10. **Nothing of a panel in `Shell` or in a `thread_local`** by "the" panel: hover, rename, armed close belong to the header or the frame.
11. "Sure?", rename, the "Aa" menu and the state's clock must work with `Host::Window`: they need no neighbour and no grid.

## 2. What the code does today

- **One window is taken for granted**: `main.rs` `open_main`; `desktop/lib.rs` `WINDOW` with `ctx::on_app`; about 20 places with `active_window().or(windows().first())`, five with `windows().first()` alone (`chat/composer/mod.rs` 373, 378, `planning/schedule/mod.rs` 77, `operations/{vault,homepool}.rs`); the test driver takes the first window. With two, "first" may be either.
- **The layers are the app's, not a window's**: `modal`, `ask` and menus, `toast`, `tip`, `find`, `ref_drag` in `crates/widgets` are one global each, drawn by `Shell`. A second window that draws them shows each menu twice; one that does not shows none.
- **Drag**: `head_press`, `drag_move`, `drag_end` (`workbench/lib.rs` 452 to 575). Let go outside: `leaf_at` finds nothing, nothing happens.
- **Layouts** are in `session.json` by project. An older client reads the file whole and writes it back **without fields it does not know**, so a new field there would be lost.
- **By id, so good for two projects at once**: chats, terminals (after P2d keeps them). **One for the open project**: Git, Files, Media, Kanban, Mindmap, Notes, Schedule, the factory panel, widgets' state.
- **× on Wayland closes the main window** and Open makes another (F127); on X11 it is unmapped, on Windows hidden, on macOS the whole app is hidden (`cx.hide()`), which would take panel windows with it.
- **We run natively on Wayland** when there is one (`guess_compositor`); only the browser host's Chromium is on X11, drawing off screen. So a web page goes into any window. The owner's PC, looked at on 24 Dec: GNOME Shell 50.1, Wayland, Mutter 50.1.

### 2.1 What each system allows

| | GNOME, Wayland | X11 | Windows | macOS (built, not tried) |
| --- | --- | --- | --- | --- |
| Let go outside the window is seen | yes: the pointer stays ours while the button is down (*prove first*) | yes | yes | yes |
| The new window under the pointer | **no**, GNOME chooses | yes | yes | yes |
| Size back after a restart | yes | yes | yes | yes |
| Place and screen back | **no** | yes | yes | yes |
| Dock by moving the window | **no** | possible, not used (W1) | possible, not used | possible, not used |
| Dock with the icon | yes (3.4) | yes | yes | yes |
| Raise a window | by a token from the person's press; else GNOME says "is ready" | yes | yes | yes |
| Know it is covered | yes (`suspended`) | **no**, only minimised | yes | yes |

## 3. Design

### 3.1 GPUI patch (i): listeners follow the view

A view drawn in another window works already for what upstream looks up by entity: `subscribe_in`, `observe_in`, `defer_in`, `with_window` (`current_window_by_entity`, the last window that drew it). `notify` wakes only windows that show the view, so no window makes another draw. The first frame in the new window builds the panel whole once; scroll positions, lists, selections and terminals are entities and handles and come along.

These do not follow, and patch (i) makes them: `Context::on_focus`, `on_blur`, `on_focus_in`, `on_focus_out`, `observe_window_activation`, `observe_window_bounds`, `observe_window_visibility`. The subscription keeps the view's entity id. A window that has an event calls those whose view it shows now; a view not drawn anywhere yet counts as the window it was made in. No caller changes. In `vendor/gpui/src/{window.rs, app/context.rs}`, beside patch (h) and not in its places; written down in `PATCH.md`.

Not covered, changed by hand: `window.subscribe` (`planning/kanban/mod.rs` 299, `planning/factories/parts.rs` 212, 246, 276) becomes `subscribe_in`; stored `AnyWindowHandle`s (`workspace/files/mod.rs` 160, `planning/factories/cp_head.rs` 432, `operations/info.rs` 456) ask for the window of their view when used; `pclock`, `cru_ui`, `WINDOW` are the main window's and stay.

**Order of a move**: the old host lets go and is drawn or closed first, then the new window opens with the view. The last to draw wins, so both must never have it. While it is in neither, its frame is held by the map of 1.4: nothing is rebuilt.

**What is not carried over**: the texture of a web page (`redesign-8-gpu.md` section 2: the new window makes its own and asks for a whole frame; the page itself is not loaded again), a hover, an open menu (closed by the move), a drag of text in progress. If a kind cannot be moved after all, that is a finding, not a reason to make it again in silence.

### 3.2 A window has its own layers (`crates/widgets`)

`modal`, `ask`, menus, `toast`, `tip`, `find`, `ref_drag`, each keyed by `WindowId`. `modal(window, …)` and `toast(window, …)` have the window already; menus take the window of the press. A new `w::layers(window, cx)` draws the set in today's order (dialogs, menus, toasts, tooltip) and is what `Shell` and a panel window both call. A window that closes drops its set, and a dialog in it is answered as Cancel. A toast with no window (an answer from the server) goes to the window that has the panel it is about, else to the main one. Notices of the server (update, lost connection) are the main window's only.

### 3.3 The panel window (`crates/workbench/src/window.rs`)

`PanelWindow { id: PanelId, frame: Entity<PanelFrame> }` is the root view: the header, the body, `w::layers`, the frame's edges to resize by, key context `CrundiWindow` and `focus_root`, as `Shell::new` does. **One row**: the header is the title bar.

- Options: client-drawn, the same `app_id` and icon, so the desktop groups them with Crundi; at least 360 by 240; its title for the system is `<panel>, <project>` and follows a rename.
- The header is `w::panel_head` in the mode `Host::Window`: icon, title, the project's name in `--t3` where the kind stands (the kind goes in the tooltip), state, the kind's tools, "…", minimise, maximise, ×. No pin, no Full screen: they are about the workbench. Text buttons fold as in the workbench, by width.
- "…": what folded, **Back to the workbench**, Rename, the kind's rows, and last **Close panel**. No splits, no moves. Close panel asks "Sure?" in the row where the header's × asks it today, and is the only thing here that ends or closes the panel itself.
- × , the system's close, Alt F4 and "Back to the workbench" all put it back.
- Double click on the empty part maximises. Windows: the caption area through `winctl::start_move`, as in the top bar.
- Size at the start: the panel's in the workbench. In X11, Windows and macOS its corner lies where the dashed outline was, moved onto the screen the pointer is on if it hangs over.

**Every panel kind**, by the registry: nothing is listed by name here, so a new kind has it for free. Left out: an empty leaf and a pending launcher (`pend:`), which have nothing to show. A file, a diff or a picture opened from a panel in a panel window opens over **that** window (`workspace/wins.rs` gets the window as `w::layers` does); it is not a panel and cannot be pulled out itself.

### 3.4 Out and back (`crates/workbench`)

**Out by dragging.** As N2's drag; outside the main window's bounds the ghost stays at the edge and reads "Let go to open in its own window". Let go there: 1.7's `Outside`. Esc ends a drag. Out over a panel window counts as out.

**Out by the row** "Open in its own window": always there, also for a maximised window.

**The place is kept by leaving the leaf where it is.** The saved layout still has the key; this client lays out without it. So the gap closes, and coming back gives the same place, share and pin. An older client sees an ordinary layout with the panel in it. If the leaf is gone (a preset, a layout chosen again): `place()`, as for a new panel.

**Back by the icon** (W1). Press the icon in the panel window and drag. On letting go outside it, whichever of our windows next gets the pointer has it at that point: the main one docks the panel there by `drop_at`, with the rules of a move within the workbench (a pinned leaf says so and the panel goes back to its own place). None of ours within 250 ms: nothing happens. This needs no position of any window: a Wayland compositor sends "enter" with the place to the window under the pointer as soon as the button is up, and GPUI already makes a mouse move of it (`gpui-pre-linux`, `wayland/client.rs` 2407; *prove first*, on GNOME). X11, Windows and macOS go by the windows' positions and `window_stack()`: GPUI drops X11's enter after a grab (`x11/client.rs` 1396). While dragging the panel window shows "Let go over the workbench". The leaf that will be hit cannot be lit on Wayland before the button is up; X11 and Windows can light it. For Wayland that would need a private drag type in `gpui-pre-linux`, not vendored today: not in this card.

**Where it is asked for elsewhere**: the "+" menu, the jump list, a notification and Cru's `show_in_crundi` go by `place_of`; a panel that is out is raised, never opened twice. The "+" menu marks it "In its own window".

### 3.5 What is remembered (`core/src/panel_windows.rs`)

A file of its own, `windows.json` in the config folder, by server and person: project, key, size, maximised, and where the system tells it, position and the screen's name. Not in `session.json` (section 2). Written 500 ms after the last change and at quitting; a file that cannot be read is empty. An older client never looks at it.

At start, after sign-in and once the projects are known: a window for each panel that still exists, at most 12, not in front of the main one. A pure function places it: on its screen if there, else on the main window's; not larger than the screen; the header always in reach. A chat that has ended while the client was closed is dropped from the list as from a layout.

### 3.6 The project (default 5)

- A project with a panel window counts as open for `keep::plan` (`redesign-8-2.md` 3.3): never let go, its chats and terminals subscribed.
- Title and header say the project. Choosing one in the main window changes no panel window.
- A panel asks **its** project, not `shell::project(cx)`. Rule for all code of a panel's: the project is given to it by `PanelId`. That is the work of section 6 for each kind.
- Until a kind can (O7): the window keeps its header; its body is one `empty` line, "Open <project> in the main window to see this", and the button "Open <project>". Nothing of the wrong project is ever drawn: `PanelWindow` compares the project before drawing the body. When its project is the open one it is live again.
- **Project removed, or access taken away**: the window closes, its entry is dropped, the main window's toast says "<panel> closed: <project> is no longer there." or "…you no longer have access to <project>." Words not sent are treated as when the panel itself is closed.

### 3.7 Tray, quit, restart (default 6)

- Main window's ×: hidden as today; panel windows stay. macOS: the window alone is hidden (`orderOut`), not the app, when there are panel windows.
- **The pump must run without a main window.** `desktop/lib.rs` runs in the main window or `windowless`. With panel windows open and the main one closed (Wayland), chats' notifications, web pages, lock and tray go on through `windowless`; *prove first* which effects open the main window for no reason. Pages drawn in panel windows go on.
- Without a tray, × on the main window quits today. With panel windows open it still quits, with the one question if something is unsaved; the panels are there again after a start.
- Quit, once for all: B12's question of 4b, "Quit without saving?", with one line for each thing unsaved, whichever window it is in; shown over the main window, or over the window in front when the main one is hidden. Panel windows do not ask one by one.

### 3.8 What must never be shown (default 7)

**One gate**, `shell/src/gate.rs`: `gate(cx) -> Gate { Open, ReadOnly, Shut }`. `PanelWindow::render` asks it first, and is the only place that draws a panel in a panel window. Shut draws an empty `--bg0` with nothing else, so that a mistake in the order below still shows nothing. The gate is set **before** the state is told to anyone else.

| # | When | Panel windows | Test |
| --- | --- | --- | --- |
| S1 | PC locked in full; by the tray, a key, the idle time, another client | closed at once, before the main window goes full screen; opened again after the right PIN, not in front | lock with two out: the driver lists no panel window, and none can be raised or typed in |
| S2 | PC locked, screen visible | stay in sight, as the main one does; no press, wheel or key reaches them, their tooltips and menus are closed, the main window takes the focus back | type and click in one while locked: nothing changes, no request goes out |
| S3 | Kid mode, from its first frame to the PIN | as S1. The watchdog looks for panel windows too | start it with one out and one minimised |
| S4 | Locked or in kid mode at the start of the client | none is opened until it is over | start with `windows.json` and a locked server |
| S5 | Sign-in over, signed out, another server, another person | closed, their views and data dropped with everything else; remembered for that person on that server and for nobody else | sign out and in as another person: none; as the same: back |
| S6 | "Too old", either way; the server screen | closed; back when the main window shows the workbench again | a stub server with a high minimum |
| S7 | Server lost | stay, with the last content, as the main window's; a grey dot and "Reconnecting" in the header; the main window's line says the rest | cut the stub: words typed stay |
| S8 | Access to a project taken away, or the project removed | 3.6 at the server's event, before anything of it is asked again | collaborator loses a project |
| S9 | A menu's or notification's press, Cru, the driver, the "+" menu while Shut | open and raise nothing | each once, while locked |
| S10 | Where Cru leaves Crundi's own windows out of what it sees (`docs/cru-pc.md`) | every window of the process, never one by title or by the first handle | when that code is written, a case with a panel window |

The titles for the taskbar go with the windows. A notification's own text follows today's rules.

### 3.9 Keys (default 8)

Table in `workbench/window.rs`, one place:

| Key | In a panel window |
| --- | --- |
| Typing, Esc, copy, paste, undo, find, a panel's own keys | the panel, as in the workbench |
| Ctrl K (jump) | raises the main window with the list open |
| The "+" menu, a project, a tab | nothing: they have no keys today. A key added later goes in this table |
| Alt F4, Cmd W | back to the workbench |
| Ctrl Shift L, Super Shift L (lock) | locks, from any window |
| Cru's push to talk | works; Cru answers in the main window, which is not raised |
| Notes' and voice's app-wide keys (`intercept_keystrokes`: `notes/mod.rs` 368, `voice.rs` 143, `ask.rs` 110, `wins.rs` 216) | only for the window that has their view: each compares `window` first |

### 3.10 Who asks which window

- `shell::main_window(cx)` and `workbench::window_of(cx, project, key)` replace every `active_window().or(first())` of section 2. An answer that comes later goes to the window of the panel that asked.
- **Notification**: its press raises the window with the chat. Raising on Wayland wants the token of that press; `notify.rs` hands it on if the desktop gave one, else GNOME says "is ready" (today's behaviour for the main window too).
- **Seen**: a chat counts as read and gives no notification if its window has the focus. `presence.rs` (D8) and `host::window_active` count any of our windows, with its project.
- **Cru**: `ui_where` says "chat X in its own window" for a panel window in front; `show_in_crundi` raises that window and rings there (`cru_spot`, `w::find` by window). Cru's own screen stays in the main one.
- **Driver**: `state` gets `windows: [{ id, main, project, panel, title, bounds, active, visible, draws }]`; every command takes `"window": "<project>/<key>"`, without it the main one, never the first. `draws` counts frames, for the tests of 5.

### 3.11 Drawing (default 9)

Each window has its own frames, and `notify` reaches only those that show the view. What is needed: a poll or a clock goes by "is my view in a visible window" (4b's `shell::watch` and `w::elapsed` ask `place_of`, not the tab; and `watch` asks whether the window is **visible**, not active: of two windows in sight only one is active); a panel that is out does not count as hidden because another tab or project is chosen; a minimised or suspended panel window stops its web page's frames as a hidden panel does. On X11 with a compositor "covered" cannot be known: there a covered window counts as seen, and draws only when its content changes.

## 4. Files, owners and steps

Three steps. **W-B waits for N2, P2b, P2d and delivery 1**; W-A only for cloud job F and GPU step 2 (below), and for a free PC build.

| Step | What | Owner | Files |
| --- | --- | --- | --- |
| **N2** | section 1 | N | `crates/workbench/**`, `core/src/mosaic.rs` |
| **W-A** Ground | 0: the probe of 4.1. Patch (i); layers by window; `main_window`, `gate.rs`, the driver's `window` and `windows`. Nothing to see | N | `vendor/gpui/src/{window,app/context}.rs`, `PATCH.md`; `widgets/src/{modal,ask,menu,toast,tip,find,ref_drag,layer,lib}.rs`; `shell/src/{gate.rs (new),lib.rs,views.rs}`; `app/src/{main,driver}.rs` |
| **W-B** The windows | 3.3 to 3.11 for chats and terminals, and for every other kind while its project is the open one; O7's line for the rest | N | `workbench/src/window.rs` (new), `lib.rs`, `head.rs`, `add_menu.rs`; `core/src/panel_windows.rs` (new); `desktop/src/{lib,ctx,pclock,kidlock,cru_kid,notify,cru,cru_spot}.rs`; `test/windows.mjs` (new) |
| **W-C** Every project | section 6, kind by kind, and the leftovers of section 2's list | the kind's owner in 4a and 4b | the kind's own files |

**Meeting others.** GPU steps 2 to 4 (Android developer 2) hold `webview`, `browser-*`, `desktop/{hosts,cru_frame,page_wake}.rs`, `vendor/gpui-pre-*` and block (h) of `vendor/gpui/src/{platform,window}.rs`: patch (i) is in other functions, and W-A waits until his step 2 is joined. Cloud jobs: F has new files in `widgets` and lines in its `lib.rs`; G and J `planning/factories`; H `workspace/git`; I the new crate `native-widgets`: W-A and W-B touch none of them but `widgets/src/lib.rs` (W-A after F is joined). `window.subscribe` in `factories/parts.rs` is handed to W-C, after J. 4b's P1k has `desktop/src/{hosts,lib,ctx}.rs` and P2's parts `inbox*`, Cru and the lock: **W-B comes before 4b's turn for those, or after it, never beside it**; the Director puts it in the order. Best place: after delivery 2, before 4a, so 4a and 4b write their stores by `PanelId` at once and W-C is little work.

### 4.1 Prove first (half a day, before W-A, a throwaway example, on the PC)

1. On GNOME: press in window A, let go outside it: does A get the release with a point outside its bounds?
2. The same let go over window B of ours: does B get a mouse move within 250 ms, at the right point?
3. An `InputState` made in A and drawn in B: which of caret, Focus, Blur, the input method work without the patch, and all of them with it.
4. After × to the tray and Open, on Wayland: does a chat's box blink and send Blur? If not, patch (i) also closes that fault: say so in the changelog.
5. Is a chat with a playing web page still playing after a move.

If 1 fails: out only by the row on Wayland. If 2 fails: back by dragging only on X11 and Windows. Neither stops the card; both are told to the owner.

**Answers (PC builder 2, round 7, 24 Dec, on 7b7b90d3).** A throwaway example, not committed: two 400×300 windows of ours, A at x 0 and B at x 500, every mouse event each one gets written with its time, and one `InputState` made in A (with A's own `on_focus`/`on_blur` and a subscription to its events) drawn in B. It was driven by xdotool on Xvfb with no window manager (plain X11, gpui-pre 0.3.12 as vendored, without patch (i)). GNOME (mutter, on X11 or Wayland) needs the owner's own session, which a worker may not use, so 1 and 2 on GNOME are still open.

1. **X11: yes.** Pressed in A at (98, 150) and moved right: A keeps every move, with `pressed=Left`, out to (698, 150), 298 px past its right edge, and gets the release there: `A up (698, 150)`. B gets nothing meanwhile (the pointer is grabbed by A). GNOME Wayland: not measured.
2. **X11: no move to B.** After the release over B, B hears nothing until the pointer next moves: its first event came 1.0 s later, with the next xdotool move. The release shows no Enter or move at that point. So "back by dragging" must take the place from A's own release (A's origin plus the release point; on X11 it is outside A's bounds, as 1 shows), not wait for a move in B. GNOME Wayland: not measured.
3. **Without the patch (X11):** a press on the box in B focuses it (`is_focused(B's window)` true), and typing works (three `Change` events, value "abc"). **Not working:** no `InputEvent::Focus` or `Blur` was ever sent; the `on_focus`/`on_blur` registered in A never fired; the caret is not drawn and does not blink (B was drawn again only on the presses and keys, never on a blink beat; the picture after the last press shows the ring and "abc", no caret); and after a press in A, B still draws the box as focused, with no Blur. The input method could not be tried: Xvfb has no IBus or fcitx. **With the patch:** it needs Native's vendored patch (i), not on the PC yet, so not tried.
4. **Not tried:** it needs the tray and Wayland (the owner's session).
5. **Not tried:** it needs a playing web page in CEF in a panel window, which is W-B's.

**Ruling (Director, 24 Dec):** "back by dragging" (3.4) takes the place from A's own release point on every system, and a move in B only where it comes. W-C's stores by project are built before W-A and W-B (PC builder 2, round 8), tested with two projects' panels in the one window; `test/windows.mjs` shows them in two once W-B is in.

So 1 holds on X11 and 2 does not as a move: it needs the release point. 3 confirms that patch (i) is needed for caret, Focus and Blur.

**Answers with the patch (Native, round 9, 25 Dec, on 94dd4b8b with W-A).** The spec's patch (i) is (j) in `vendor/gpui/PATCH.md`, as (a) to (i) were taken. Item 3 was run in gpui's test platform (`TestAppContext`, two windows, an `InputState` made in A with A's own `on_focus`/`on_blur` and a subscription to its events, then drawn in B): **all of it works.** Focus arrives once, from B. The caret blinks: 6 frames of B in 3 s, the 500 ms beat. The input method's path (`simulate_input "héllo"`) types into the box in B, which gets Focus and then 5 `Change` events. Blur arrives once, when B's focus moves on. After Blur the caret stops: B is not drawn again (0 frames in 3 s), so nothing is drawn while idle. Focus moving inside A sends the box nothing. The patch's own tests are `crates/shell/tests/gpui_patch.rs` `j_*`: a moved view hears focus, blur, activation, bounds and visibility once, from 2 only; window 1 closed; a view never drawn, or only read, hears its own window.

**GNOME on Wayland (Native, round 9, 25 Dec, on 46176e96), section 5's headless shell.** This was a private `gnome-shell --headless --wayland --no-x11 --unsafe-mode --virtual-monitor 1600x1000` (GNOME Shell 50.1) with its own `dbus-run-session`, `XDG_RUNTIME_DIR`, HOME and dconf, the extension `ubuntu-appindicators` on (its tray watcher), never the owner's session. The same throwaway two-window example was used, A at (100, 100) and B at (600, 100), both 400×300, placed by `Eval` (`move_frame`). The pointer came from a Clutter virtual device (moves) and Mutter's `RemoteDesktop` session (the button: the virtual device's own button never reached a window).

1. **GNOME Wayland: yes.** Pressed in A at (200, 150) and dragged down and right: A keeps every move with `pressed=Left`, out to (450, 500), past its right and bottom edges, and gets the release there: `A up (450, 500)`, then `exit`.
2. **GNOME Wayland: yes, at once.** Pressed in A and let go over B at screen (800, 250): `A up (700, 150)` (outside A, as in 1), and in the same millisecond `B move (200, 150)`, the right point in B. So on GNOME Wayland the move in B comes within 250 ms (0 ms here); the Director's ruling (the place from A's release) still holds for X11, where it does not.
4. **Not answered by machine.** The client was run in the same headless GNOME on Wayland, signed in to a stub server, the tray up (the appindicator watcher), a chat open. The × closed the window for real (`hideHow` "close"), the tray's Open opened a new one, and the driver named it `main` before and after. The blink is read from the frames the main window draws (the driver's `windows` → `draws`). It drew none with the box focused, before the × as after it, because the window was never active: a window started with no person's input is held back by GNOME's focus-stealing prevention, and GPUI sends focus events only to the active window. On Xvfb (no window manager) it is the same. So the question stays for the owner's session, or for a run that activates the window first. What it depends on is in place and tested: item 3 above (focus, the caret, Blur and the input method follow the window that draws the view), and patch (j)'s tests for a view whose window was closed.

### 4.2 W-B as built (Native, round 10, 25 Dec, on 2fbe0ad9)

**What is in.** `workbench/src/window.rs` (the panel window, the keys' table of 3.9 in its header), `core/src/panel_windows.rs` (`windows.json` by server and person, `to_open`, `place`), the "…" rows (Open in its own window after Move right; in the window: what folded, Back to the workbench, Rename, the kind's rows, Close panel with "Sure?" for a chat), the header as the title bar (the project where the kind stands; its empty part moves the window, a double click maximises; the icon takes it back; Minimise, Maximise and × "Back to the workbench" at the right), out by a header dragged past the main window (the card reads "Let go to open in its own window") and by the row, back by ×, by the row, by the icon let go over the workbench (on X11 and Windows by the release point; on Wayland by the main window's next pointer within 250 ms, 3.4), a pinned leaf refused with "A pinned pane stays where it is. Unpin it to move it.", a leaf gone placed as a new panel. `place_of` knows windows: `shell::seen`, Kanban's `seen` and a terminal's create (`replace_in`, 6.1's last part) find a window's project. The "+" menu says "In its own window" and raises it; the jump list lists it with that meta and raises it; a notification raises the chat's window (`desktop/notify.rs`, through `ctx::on_app_only`, so with the main window hidden too). Every kind goes out and stays live while another project is open in the main window (W-C): O7's line is not used.

**The gate (3.8).** `shell/src/gate.rs` is set by the desktop's pump before anything else hears of a lock: kid mode or a full lock Shut (the windows close at once, their frames held, opened again after the PIN, not in front), the visible lock ReadOnly (in sight; a cover takes every press and wheel, keys stop at the window, menus close, the main window takes the focus back). Too old (S6) moves the gate by `gate::moved`. A client started while locked opens no window until the lock's state is known and over (S4). Signed out: closed and forgotten for that person (S5). The server lost (S7): the windows stay with their content, the header shows a grey dot and "Reconnecting". S9: nothing raises or opens while Shut.

**Layers (Director, round 10).** A panel window draws its own `w::layers` (dialogs and menus, toast) in the order of the main window's; Cru and the locks stay the main window's. Cru's ring and flash (`cru_spot`) are drawn where their target is (`shell::register_window_overlay`): show_in_crundi with a chat that is out raises its window and flashes it there; `ui_where` says "chat "…" in its own window" when one of ours is in front.

**Two GPUI patches** (`vendor/gpui/PATCH.md`): (k) a deferred callback runs as of the window it was deferred in (a header's "…" opened its menu in the main window before); (l) a highlight carries a font family (Notes' inline code in the code font). Patch (e) changed for F213: a cached view is skipped only wholly outside its mask (under a wide clip, past the margin), and a child cut by a clip inside its parent (a pane's body clipping its log) no longer leaves the parent whole only where it was shown, so a chat entering across the grid's edge is replayed.

**Remembered (3.5).** Size, maximised, the screen's name and the place from that screen's corner (so another screen there takes it as far in); positions are not kept on Wayland (O6). Written 500 ms after a change and at quitting. Opened again once signed in, the projects known, the lock's state known and the workbench made (the workbench tab is made after sign-in, so its making tries again).

**Quit (3.7).** The main window's × hides it with a tray (the panel windows stay) and quits without one, with the one question of B12 for whatever is unsaved in any window; the windows open again at the next start. A dev edition step: `app/vendor/whatsnew/next/panel-window.html` ("A panel in a window of its own", PC app).

**Tests and builds.** On 2fbe0ad9 with this round's work: `test/windows.mjs` 85 passed, 0 failed (openbox under Xvfb; two notes: openbox declines an activation without a real press, so the "+" menu's and Cru's raise are on the owner's list); `test/workbench.mjs` 102 passed (F213's check unmoved: the entering chat's log and composer 0 renders in 17 frames); `gpui_patch` 20 passed; `crundi-core` panel_windows 4, `crundi-workbench --lib` 21, `crundi-shell --lib` 47. Client builds at -j6, 31 to 161 s, peaks 2.3 to 3.1 GB, at least 6 GB left, no kill (`~/.cache/crundi-native-logs/builds.tsv`). GNOME on Wayland, the private headless shell of section 5: out by a header dragged past the main window and back by the icon let go over it, 3 runs of 4 (the first press in a fresh shell started no drag; the next three did, no pause needed).

### 4.3 Round 11 (Native, 25 Dec, on 267bdeea)

**A reply goes to the window the act came from.** `crundi_shell::run` takes `crundi_window_now()` when the work starts and hands the answer back as of that window (GPUI patch (k)'s `App::crundi_as_of`), so `win::here` in an answer is the window the act came from: a toast, a dialog and the dialog's reply from a panel in its own window are that window's. The six last "first window" sites take `win::here` (operations `panels.rs`, `skills/common.rs`, `services/kit.rs`, planning `util.rs`, desktop `inbox/store.rs`), and Media's show the main window (it opens Planning's tab there); `crundi_shell::toast` goes to `win::here` too. `tools/check.sh` lets no file through any more. `test/windows.mjs`: Media in its own window, its upload's toast there and not in the main one, its Delete asking there and the reply closing it there.

**The drag's card outside** is the label alone, as wide as its words, on a solid `--bg2` with the accent edge (it was the pane's width at 0.92, the dimmed header showing through).

**Wayland's first press.** GPUI drops a press only before the pointer has entered the surface, and the out-drag keeps no serial (the press serial is used for the later raise alone): the one missed first drag in a fresh headless shell was the compositor's start (a new virtual pointer's press before its enter), not ours.

**Builds and tests (on 267bdeea plus this round, PC farhan-RP-15, -j6, 10G cap, lock).** Client 147 s, peak 2436 MB, then 172 s, peak 2444 MB (least free 6.5 to 6.9 GB); gpui_patch 63 s, 1538 MB; lib tests 155 s, 1766 MB; no OOM kill, so -j6 stays. gpui_patch 20/20; lib tests of shell, widgets, workbench, workspace, desktop, chat, planning and operations pass except operations' `panels::words` on W-B's lines (the Director's words.rs fix, not taken here); windows.mjs 94/94, workbench.mjs 106/106.

## 5. Tests

| Where | What |
| --- | --- |
| `core` unit | `layout_without` (1.5); `windows.json` read, written, broken, from another person; placing on screens: gone, smaller, two; the keys' table |
| Patch (i), `vendor/gpui` with its test platform | a view moved from window 1 to 2: focus, blur, activation, visibility come once and from 2 only; a view never drawn; window 1 closed |
| `widgets` | a menu, a dialog, a toast in 2 leave 1's set empty; closing 2 answers its dialog |
| `test/windows.mjs`, Xvfb **with a window manager** | out by drag and by the row; words, caret, selection, scroll, a terminal's screen kept; back by ×, by the row, by the icon onto a chosen leaf, onto a pinned one; back when the leaf is gone; close and "Sure?"; rename and title; two panels out; every registered kind opens and comes back (a loop over the registry); restart with size and place, and with a smaller screen; main hidden; quit's one question; S1 to S9; 3.9's keys; `draws` stands still for 3 s with a window idle, and when only the other window changes |
| An older client | a `session.json` written with panels out, read by the test of today's `store` and `mosaic` |

**The window manager.** Neither the PC nor CI has one on Xvfb; without one a window has no focus, no minimise and no order. CI: `openbox` in the `apt-get install` line of `native-v2.yml`. The PC, without sudo: `apt-get download openbox` and its two libraries, unpacked with `dpkg -x` into the run's build folder. `give_keys` in the driver is then not used.

**Wayland by machine**, tried once: `gnome-shell --headless --virtual-monitor 1600x1000` with its own `dbus-run-session`, `XDG_RUNTIME_DIR` and config, as the GPU spec's 7.3 does, the client on Wayland in it, the pointer through Mutter's `RemoteDesktop` interface. If it runs, 4.1 and out and back are tested there and the owner is not needed for them. If not in an hour, leave it.

**Only the owner, on GNOME**: where GNOME puts a window; dragging with his own hand between two screens; a notification's press; a scaled screen; the overview while locked. A list of six lines at the end of W-B.

**The Windows VM**: out, back by × and by the icon, moving, snapping to an edge, lock, restart with place. No speed. **macOS**: builds.

## 6. Kinds that hold one project today (W-C)

A kind is done when its view takes `PanelId.project`, its store is by project, and `test/windows.mjs` shows two projects of it at once.

| Kind | What there is, or is planned | With |
| --- | --- | --- |
| Chat, Terminal | by id; P2d keeps them | W-B |
| Git, Files | `GitStore` and `FilesStore` by project (4a 3.2; Git's is cloud job H); the panel's view must take the store it is given | 4a |
| Factory panel, Director's chat | run view by project in P2d 7.5; `FactoriesHandle` is one | 4a |
| Media | `media::Store` by project | 4b, P1h |
| Notes, Mindmap, Schedule | kept by project in 4b 7 to 9 | 4b, N10 to N12 |
| Kanban | one board; `load`, `on_batch` and the open card by project | 4b, whoever has it |
| Widgets | by id; `on_project` clears | with delivery 3's widgets, else W-B |

One line for each of those owners, from now on: **a store is found by project, a view is given its project, nothing under a panel calls `shell::project(cx)`.**

### 6.1 Where W-C stands (24 Dec, rounds 8 and 9, PC builder 2)

The `crundi_shell::project(cx)` calls left in `workspace` and `planning` (52 outside tests), each sorted:

- **Stay (35)**: they are the open project's tab, the main window or its wins layer, a project switch or sign-in, the driver (Git's tab, `seen::tab`, the Workbench branch of `seen::panel`, Files' and Media's tab views and stores, Media's "Go to the card", Kanban's `store()` and `seen()`, Mindmap's `project_of` for the tab, Notes' tab list, Schedule's `ensure`, the factory lists' fallbacks).
- **Done this round (10)**: `At::same_project` in `git/asks.rs` asks the store's own project (`seen::project_shown`: the main window's, or one whose Git panel has a window of its own); a terminal pastes, drops, attaches and uploads into its own project (`terms.rs`, five); a Notes pane keeps its page and hears note events under its own project (`saved_pane`, `save_pane`, `on_notes`); the media dialog is given the board's or the map's project (`planning/media.rs`). Unit tests put two projects side by side: Git's acts (`two_projects_side_by_side_each_hears_its_own`), Notes' panes (`each_pane_hears_its_own_projects_notes`); the factory panel had one already (`two_projects_panels_each_with_its_own_run`).
- **The workbench's `PanelId` (round 9)**: a pane is made and told its project and key, never only the key.
  - `MakePane = Rc<dyn Fn(&PanelId, &Stores, &mut Window, &mut App) -> PaneParts>`; `make_panel(&PanelId, …)`.
  - `KindHead::on_action(|id: &PanelId, action, window, cx| …)`, kept as `on_panel`; `head_of` binds it to the panel being made (`extra::making`, set by `make_panel` while its head is made), through `each` too, so `head.rs` still calls `on_action(key, action)` and is unchanged. Outside a make it falls back to the key in the open project.
  - `launcher::Launch { id: PanelId, kind, place, session }`; a `Launcher` is made with its `PanelId` and launches, remembers its mode and asks the chooser in that project.
  - Windows (W-A, W-B) make a panel with `make_panel(&PanelId { project, key }, …)`; nothing else is needed for a kind to show its project.
- **Given its project (round 9, W-C 2)**: every kind's `make` and Refresh take `PanelId.project`.
  - Git's panel and Refresh; Kanban's panel and Refresh (`store_of(&id.project)`); Mindmap's pane (its filter; the map is one for all, so Refresh reads it all); the factory panel's `make`, and its Refresh reads its own project alone (it read every panel on show).
  - Notes: a pane attaches in its own project (`attach_in`); `on_project` moves the tab's place and the main window's panes only, a pane of another project stays (`a_project_switch_leaves_another_projects_pane`).
  - Files and Media: a view of their own for each panel (`files::panel`, `media::panel`, a weak list: it goes with its pane), fixed to its project; the tabs' view follows the open project as before (`follows`). The driver and Esc use `on_screen` (the open project's panel on the Workbench, else the tab's). A file saved tells every Files view of its project (`stores_of`). Tests: `two_projects_panels_side_by_side` (a panel gone is freed and the media event asks nothing for it), `a_panels_store_keeps_its_project`.
  - A terminal's launch and create: the launcher's `PanelId.project`.
  - A path clicked in a chat: `crundi_shell::OpenPathChat` (the chat's id, set by one line in `chat/src/log/mod.rs`), and "open-path" opens it in that chat's project (`project_of_chat`).
- **Left for W-A and W-B**: a terminal's create replaces the launcher in the main workbench (`terms.rs` create's answer), which must become the panel's own workbench or window; `place_of` never says Window yet, so `seen::project_shown` and Kanban's `seen` find a window's project by `keep::open` only.
- **Stores**: by project for Git, Kanban, the factory benches, terminals, Media's lists and the Files and Media panels' views; one for all for Notes (`S`, with a project per place), Schedule (no panel kind) and the Mindmap's `Data` (every project's ideas in one).

## 7. Done when

| The card | Shown by |
| --- | --- |
| A panel's header dragged out opens it in its own window, live, with what was typed, chosen and scrolled | `windows.mjs`; the owner on GNOME |
| The row in "…" does the same | `windows.mjs` |
| Closing puts it back where it was; no chat or terminal stops | `windows.mjs`: the chat's process is the same before and after |
| Dragged back onto the workbench it goes where it is dropped | by the icon (W1); `windows.mjs`, GNOME by 4.1 or the owner |
| Every kind works | the loop over the registry; section 6 for two projects |
| Back after a restart, also without a screen | unit tests, `windows.mjs`; on GNOME the size only (O6) |
| Hidden, covered or idle, a window draws nothing | `draws`; covered on X11 as 3.11 says |
| Linux and Windows; builds on macOS | CI, the VM |
| Never more than the main window shows | S1 to S10 |

What's new gets one step with a picture (`app/vendor/whatsnew/<version>/`), for the PC client only.

## 8. Of the Director's defaults: what cannot be, or is different

1. **Place on Wayland** (1, 6): neither under the pointer nor back after a restart. O6.
2. **Docking by dragging the window** (2): not possible on Wayland; by the icon instead, everywhere. W1.
3. **Lit target while dragging back** (2): not on Wayland; on X11 and Windows yes.
4. **Live in every project** (5): at once for chats and terminals; the others with section 6. O7.
5. **Covered** (9): cannot be known on X11 with a compositor. Drawing nothing while idle holds there too.
6. **Moved, not made again** (3): possible, with patch (i). Only the page's texture is made again.
7. **Lock and place** (7): closed rather than covered, so on GNOME the windows are placed anew after an unlock. W4.

## 9. Risks

| Risk | What to do |
| --- | --- |
| A view drawn by two windows for one frame: focus goes to the wrong one | 3.1's order; a debug assertion in `PanelWindow` and the Workbench that a frame has one host |
| Closing the last window while the main one is hidden | `QuitMode::Explicit` is set already; a test |
| GNOME refuses focus to a new window ("is ready") | it opens from the person's own press, which gives a token; with the row *prove first* |
| A resize of a panel window makes a terminal send a new size | as a gutter does today: sent once at the end; the server has one size per terminal, and a panel is in one place only |
| Another owner's new code asks for "the first window" | a line in `tools/check.sh` that finds `windows().first()` and `active_window().or` outside `shell/src/lib.rs` |
| Two people's `windows.json` on one PC account | keyed by server and person (S5) |

# gpui-pre 0.3.12, patched for native-v2

This is the published `gpui-pre` 0.3.12 (crates.io; a snapshot of Zed's gpui
at d2a4fb6) with two changes to how cached views are reused, one to what a click
redraws, one to how a replayed view enters the scene (d) and one to how a
clip that things move under records them (e). The owner chose
this on 21 Nov 2026 (shared/OWNER-DECISIONS.md, F146): patch GPUI until
upstream has an equivalent fix.

It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`. To go back
to the published crate, delete that table and this folder. Cargo.lock then
gets the registry source and checksum back for `gpui-pre`.

Trimmed from the published crate: `examples/`, `benches/`, `tests/` and their
`[[example]]`, `[[bench]]` and `[[test]]` tables in `Cargo.toml`. Only gpui's
own unit tests used them, and they don't run here: `vendor/` is excluded from
the workspace. Everything else is byte for byte the published crate, except
the lines marked `crundi patch (a)` to `crundi patch (e)` (and the
`crundi_phases` diagnostic) in:

- `src/view.rs`: `prepaint_view`, `paint_view`, `ViewElementState`,
  `view_state_type`, `view_state`, `shift_prepaint`, `shift_paint` and
  `inside`
- `src/window.rs`: the `Window` fields `unsettled`, `settle_seq`,
  `settle_task` and `frame_seq`; `PrepaintStateIndex::shifted`,
  `PaintIndex::shifted`, `reuse_prepaint_moved` (`reuse_prepaint` calls it),
  `offset_reusable`, `reuse_prepaint_at`, `note_unsettled` and
  `reuse_paint_at` (`reuse_paint` calls it); `frame_seq` counts up where
  the frames are swapped in `draw`
- `src/text_system/line_layout.rs`: `LineLayoutIndex::shifted`
- `src/scene.rs`: `can_offset`, `extent` and `replay_offset`; (d)
  `replay_shifted` (`replay` and `replay_offset` call it) and
  `Primitive::order`
- `src/bounds_tree.rs` (d): `BoundsTree::insert_span`
- `src/window.rs` (d): `crundi_scene_batches` (tests only); the
  `crundi_phases` module and its calls in `draw_roots`, `draw` and `present`
- `src/key_dispatch.rs`: `DispatchTree::focus_in`
- (b) in `src/view.rs` also `reveals_nothing`, `outside` and
  `ViewElementState::skipped`; in `src/window.rs` `painted_extent`,
  `deferred_in` and `focus_drawn_in`
- `src/elements/div.rs` (c): `paint_mouse_listeners` (the pending press,
  its release, the active style), `clear_active_tooltip_if_not_hoverable`,
  `register_tooltip_mouse_handlers` and `show_tooltip`
- (e) in `src/scene.rs`: `Scene::cut_stack`, `insert_primitive` (it calls
  `draw`), `draw`, `push_cut`, `pop_cut`,
  `PaintOperation::StartCut` / `EndCut` (and their replay in `replay`,
  `replay_offset` and `replay_shifted`), `Primitive::set_order`; in `src/window.rs`: `Window::cut_stack`,
  `with_wide_clip`, `current_cut`, `cut_depth`, `visible_mask`,
  `paints_handlers`, the `Hitbox` fields `recorded`, `cut` and
  `cut_depth` (set in `insert_hitbox`, cut again in `reuse_prepaint_at`),
  `reuse_prepaint_moved` (nested views' recorded regions follow) and
  `Invalidator::painting`; in `src/view.rs`: `ViewElementState::recorded`
  and `ext_local`, the cache key's `cut` and `cut_depth`, and
  `prepaint_view`'s checks; in `src/elements/div.rs`:
  `Interactivity::wide_clip`, `InteractiveElement::wide_clip` and
  `with_clip`; `Window::rec_spoiled`, `spoil_recorded` and `rekey_hitboxes`, and
  `note_recorded` and the rekeyed reuse in `src/view.rs`
- (f) kinetic scrolling for a touchpad: in `src/gestures.rs`
  `TouchGestureRecognizer::precise`, `momentum_pointer`, `precise_scroll`,
  `precise_scroll_ended`, `stop_pointer_momentum`, `pointer_momentum`, the
  flag's reset on a touch's start and the pointer source in
  `tick_momentum_at`; in `src/window.rs` the `Window` fields
  `precise_quiet`, `precise_seq`, `no_glide` and `scroll_age`,
  `kinetic_input` (called from `dispatch_event`), `set_no_glide`,
  `set_scroll_age` and `gliding`

- (b, T8) `Scene::holds` and `Window::paint_range_valid`: a cached view's
  paint range that the last scene doesn't hold (stale) is never sliced:
  `extent`, `can_offset`, `replay` and `replay_offset` check it, and
  `prepaint_view` makes such a view render (its `painted_in` reset)
  instead of reusing it (the scene.rs:197 panic on a sideways scroll)
- (f, T1) `crundi_flick` and `TouchGestureRecognizer::precise_steps`: a
  touchpad's glide starts only after a real flick (the last ~80 ms, the
  last step a motion, no pause, directions agreeing, ≥12 px at ≥150 px/s,
  not slowing into a hold)
- (g, T7) in `src/elements/div.rs` `paint_scroll_listener`: Shift and the
  wheel scroll sideways; a box that scrolls only up and down leaves a
  sideways scroll alone; one whose content is wider than it claims it
  (`Window::claim_x`, `claimed_x`, the field reset per scroll event in
  `dispatch_mouse_event`), so a workbench pane passes an unclaimed sideways
  scroll to the strip
- (h) the page texture (docs/build/redesign-8-gpu.md section 2): the new
  file `src/page_texture.rs` (`PageTexture`, `PageTile`, `PageFormat`,
  `GpuIdentity`, `page_picture`, `page_picture_rounded`), its `mod` and
  `pub use` in `src/gpui.rs`; in `src/platform.rs` the `PlatformAtlas`
  methods `new_page_texture`, `new_page_texture_as`, `write_page_texture`,
  `drop_page_texture`, `page_texture_live`, `read_page_texture`,
  `read_page_texture_part`, `page_gpu`, `import_page_slot`,
  `drop_page_slot`, `page_slot_live` and `copy_page_slot`, each with a
  default answer ("not supported"), so the headless and test atlases are
  unchanged; in `src/window.rs` one block, `Window::new_page_texture`,
  `new_page_texture_as`, `write_page_texture`, `read_page_texture`,
  `read_page_texture_part`, `page_gpu`, `import_page_slot`,
  `drop_page_slot`, `page_slot_live`, `copy_page_slot` and `paint_page`.
  The three renderers implement the atlas methods, each in its own vendored
  crate (`vendor/gpui-wgpu`, `vendor/gpui-windows`, `vendor/gpui-apple`;
  their PATCH.md say where)
- (i, N2) in `src/window/a11y.rs` `A11ySave`, `A11yNodeBuilder::seen_log`,
  `savepoint`, `rollback` and `A11y::crundi_on`; in `src/window.rs` the two
  lines of `transact` that call them and `crundi_a11y_on`: a prepaint tried again takes its a11y nodes
  back with the rest of the frame's state

`crates/shell/tests/gpui_patch.rs` checks both behaviours in `cargo test`
on every OS: a clean cached child isn't rendered when its parent is, a moved
one is replayed and then settles with one render, and a resized one
renders; one moving out across its clip's edge is replayed, one moving back
in renders, and one wholly outside isn't rendered, even when it changes,
until it is in view again. (d) a replay batches as the render did. (e)
inside a wide clip, a view coming into view across its edge is replayed, a
press lands on it only where the clip shows it (before and after a replay
moves it), one wholly outside the clip isn't rendered nor pressed; a pan
within the margin is replayed and draws what a render there draws, and one
past it renders; a view that rendered while a child was skipped isn't
replayed over that child's place. And (a) against two downstream reports:
a child made by its parent with `cx.new`, reused while the parent and the
root render again, still wakes the window when it notifies (koan#2031; the
per-scope access sets already cover it); a cached view under an
`invisible()` parent, and a `deferred` cached view in a cached ancestor
reused whole (MaestrIA-rs#52), neither panic nor draw stale.

Both changes are platform-independent (no `cfg`). They touch only the frame
building, not any OS's window or renderer.

## (a) A cached view that renders again keeps its clean cached children

**Upstream.** When a cached view (`Entity::cached`, `AnyView::cached`) is
dirty and renders again, `prepaint_view` sets `window.refreshing = true` for
its whole subtree. `refreshing` is the only flag a cached view checks besides
its own key and `dirty_views`. So every cached view inside one that changed
renders again, even when nothing it shows changed. Caching worked at one level
only. A layout view (the browser drawer's layout, a settings page) could not
be cached without its cached leaves (bars, sections) redrawing with it on
every frame of any of them.

**The change.** That one assignment is gone: rendering a view again leaves
`refreshing` as it was. A child whose state changed is still in
`dirty_views` (a notify marks the view and every view above it), so it still
renders. A clean child is replayed from its last frame, exactly as a cached
view under an uncached parent always was. A real window refresh
(`Window::refresh`, `App::refresh_windows`, a forced render after a GPU
recovery) still sets `refreshing`, and everything renders.

**What makes it sound.** A cached view records where its prepaint and
paint landed in the frame: its ranges in each of the frame's lists
(hitboxes, dispatch nodes, element states, line layouts, scene operations,
listeners and so on). It replays them from the previous frame. Upstream,
those records were always current, because nothing cached inside a replayed
view was ever replayed on its own. With (a) that changes:
- **Nested ranges follow their parent.** When a cached view's ranges are
  replayed, the cached views drawn inside them aren't visited. Their data is
  copied along with the parent's, to new positions. So
  `reuse_prepaint_moved` and `reuse_paint_at` shift each nested cached
  view's recorded ranges by the parent's shift, list by list
  (`PrepaintStateIndex::shifted`, `PaintIndex::shifted`). The nested views
  are found in the replayed range of accessed element states. Without the
  shift, the next time the parent renders, a child would replay ranges of an
  older frame: a panic in `reuse_layouts` ("range start index out of range")
  or wrong drawing.
- **Only what was painted in the previous frame is replayed.**
  `ViewElementState::painted_in` is the frame (`Window::frame_seq`) the view
  was last painted in, set by its own paint or by a shifted replay. A view
  whose last frame prepainted it without painting it renders rather than
  replay half-stale ranges.

The child's cache key (bounds, content mask, text style, opacity) still has
to match. A child the parent resized renders again; one it moved is
replayed moved, under (b).

## (b) A cached view that only moved is replayed at an offset (F130)

**Upstream.** A cached view's key includes its bounds' origin. Inside
anything that scrolls, every cached view moves on each scroll frame, misses
its cache and renders again. A view scrolled by the wheel cost as much as a
view that changed.

**The change.** In `prepaint_view`, a view whose key differs only in its
origin is replayed from its last frame, moved by the difference, when all of
these hold:
- its size, content mask, text style and opacity are as before, and it is
  neither dirty nor refreshing;
- the move is a whole number of device pixels on both axes, so glyph sprites
  keep their subpixel variant and land on the same pixel grid (a fractional
  move renders again);
- the move brings into view nothing its content mask cut off before
  (F241). The scene keeps only what lies inside the mask (a primitive wholly
  outside is dropped when it is inserted, an element may skip what it can't
  see), so a view coming into view across its clip's edge renders again. A
  view wholly inside its mask before and after qualifies at once. Otherwise
  its extent (its bounds and what its last paint drew, unclipped:
  `Window::painted_extent`, `Scene::extent`) is taken back by the move, and
  the part of it now in view must have been in view before
  (`reveals_nothing`). A pane crossing the grid's edge on its way out, or
  moving further out of it, is replayed; one coming in renders;
- its last frame has no deferred draws (an anchored popover is placed in
  window coordinates) and no sprite drawn through a transformation (its
  matrix is in window coordinates): `Window::offset_reusable`.

What is moved:
- **Prepaint:** the hitboxes, whose clips are moved and then intersected with
  the current content mask (`reuse_prepaint_at`).
- **Paint:** every scene primitive's bounds, content mask (moved, then
  intersected with the current mask), path vertices, a shadow's element
  bounds and layer bounds (`Scene::replay_offset`), and the test-support
  debug bounds.

A replayed primitive's clip is moved, then intersected with the current
mask, which is right where it is needed: inside the part now in view, which
was in view before.

**Where the last scene is whole** (with (e)). A view keeps the region where
its last frame's scene is whole (`ViewElementState::recorded`): the
content mask it rendered under, moved with each replay and cut to the mask
there (a replay cuts each primitive's clip the same way). The reveal check
tests against that region, not against the mask: after a few moves the
scene no longer holds what lies where the mask was at the first. The
extent is scanned from the scene once after a render and kept, relative to
the view's origin, while the view is replayed (`ext_local`).

Dispatch nodes, tab stops, cursor requests, tooltips and element states have
no positions and are replayed as they are. The cached views nested in a
moved one have their recorded bounds moved too.

**Wholly outside its clip (F241).** A cached view none of whose extent (its
bounds and, at the last paint, what it drew unclipped) is inside its content
mask is neither rendered nor painted, whether it is dirty or not
(`ViewElementState::skipped` keeps that extent, relative to its origin).
Its prepaint and paint ranges are empty, its entities aren't accessed, so a
change in them doesn't wake the window: a terminal printing in a pane out of
the grid's view draws nothing. It renders as soon as any of its extent is in
view again, or the window refreshes. Not skipped: a view with a deferred draw
last frame (an anchored popover may be anywhere), one holding the focus (its
dispatch nodes must stay in the tree for keys and blur;
`Window::focus_drawn_in`, `DispatchTree::focus_in`), one whose size changed,
and any view during a window refresh (a focus change refreshes the window,
so a view given the focus while hidden renders).

**What the checks cost.** Both tests look at the view's bounds first (a few
comparisons) and scan its scene operations for the extent only when the
bounds alone pass: a view whose bounds are outside its clip, or whose move
reveals nothing of its bounds. A first version scanned every cached view's
operations on every frame and cost planning+stream+scroll about 10% of its
frames under 7 ms on the PC (perf/pc-2026-11-22-architect-f241.md).

**Settling.** Listeners an element registered while painting may have
captured window positions: a text input's bounds, say, for mapping a click
to a character. Those closures are replayed unchanged. So each moved view
that registered a mouse listener or an input handler in its last paint
(`Window::paints_handlers`, (e); one with neither has no closure that
could hold a position) is recorded (`Window::unsettled`), and 120 ms after
the last move the window notifies those views once (`note_unsettled`). They then render for real, and
what they captured is current again. While the wheel keeps moving them, the
timer keeps restarting, so a scroll costs one real render of each moved view
when it stops, not one per frame. A click landing on a moved view before
that render would use the old positions; within 120 ms of a scroll, that
is not something a person does.

## (c) A click and a tooltip redraw their own view, not the window (F105)

**Upstream.** `div.rs` answers a press on any element with a click
listener, its release, the active (pressed) style, and a tooltip shown or
cleared by the pointer with `window.refresh()`: every view in the window
renders again. With the panes, the top bar and the overlays cached, one
press-drag-release on a pane's head rendered every Shell and overlay view
one to two times (shared/uir-round3/shell.md).

**The change.** The press and its release change nothing that is drawn
(`pending_mouse_down` is read by the listeners and the tooltip checks, not
by a render), so they redraw nothing. The active style, a tooltip shown,
and a tooltip cleared by a press or the wheel notify the view that drew the
element (`window.current_view()` at paint, as upstream's own hover and
tooltip-visibility code already does): that view renders, its ancestors
with it, and their clean cached children are replayed. A tooltip hidden by
its timer or by the window's prepaint check still refreshes the window, as
upstream (they are rare and outside any scroll or drag). A GPUI drag
(`on_drag`, `cx.active_drag`) still redraws the window on every move,
as upstream.

## (d) A replayed view keeps its draw orders (F245)

**Upstream.** `Scene::replay` copies a cached view's last scene operations
into the new frame through `insert_primitive`, one by one, as if they were
painted fresh: each primitive's clipped bounds go into the frame's
`BoundsTree` (an R-tree) to find its draw order (one above the highest order
it overlaps), and leave a leaf there. With the panes, heads and shell views
cached, most of a frame is replay: every primitive of every pane (each glyph
a sprite) went through the tree on every frame, and the tree held a leaf for
each of them.

**The change.** `replay_shifted` replays a range without the tree per
primitive. One pass reads the range's lowest and highest order and its
extent (the union of its primitives' clipped bounds and its layers' bounds,
moved and cut to the current mask when it is replayed moved). One
`insert_span` then finds the highest order the extent overlaps, and puts one
leaf over the extent holding the range's highest new order. Each primitive
keeps the order it had, shifted by the same amount: `order - lowest + base`,
where `base` is one above what the extent overlaps. Its path id is given
anew; a moved replay moves and clips it as `replay_offset` did.

**What makes it sound.** Draw order matters only between primitives that
overlap. Inside the range, every pair keeps its relative order, so what
overlapped draws as it did (and batches as it did). Everything drawn before
the range that overlaps any of it overlaps the extent, so it is below
`base`. Everything drawn after over any of it overlaps the extent's leaf,
so the tree puts it above the range's highest. Orders may be higher than
upstream would give (the extent is coarser than each primitive), which
changes no overlap's outcome. A range replayed inside an open layer
(`push_layer`) takes the plain path, as upstream: there, every primitive
takes the layer's order anyway, and the tree isn't touched.
`crates/shell/tests/gpui_patch.rs` (`replayed_views_draw_in_the_same_order`)
checks that a frame replaying a cached view, in place and moved, twice in a
row, batches exactly as the frame that rendered it.

## (e) A wide clip records what it moves past its edge (F213, F247)

**Upstream.** The scene keeps only what lies inside a primitive's clip: one
wholly outside is dropped when it is inserted, and an element may skip what
it can't see. So a cached view coming into view across its clip's edge
(a pane entering the workbench grid during an edge scroll) or a content
panned under a fixed clip (the mind map) shows what its last scene doesn't
hold, and renders on every frame of the move ((b) replays only a move that
reveals nothing).

**The change.** An element with an overflow clip may make it a wide clip
(`InteractiveElement::wide_clip(margin)`, `Window::with_wide_clip(clip,
margin, f)`). Inside one:
- **Recorded wide, drawn cut.** The content mask is the clip grown by
  `margin` on each side (not cut by the masks around it), so elements draw
  and the scene records everything there, each primitive under that mask.
  The real clip (the clip cut to every mask and real clip around it) is a
  second stack (`Window::cut_stack`; in the scene, `StartCut` / `EndCut`
  operations, so a replay of a range that holds them restores them, moved
  with it). A primitive is drawn with its clip cut to the innermost real
  clip (`Scene::draw`), and not drawn when that leaves nothing; its scene
  operation keeps the wider mask, for a later replay. Its draw order is
  found as upstream, with its wider clip.
- **Hitboxes** are cut to the real clip when inserted (`Hitbox::content_mask`,
  what hit-testing reads) and keep the mask they were recorded under and
  the real clip they were cut to (`recorded`, `cut`, `cut_depth`). A replay
  that moves them moves the recorded mask (cut to the mask there) and cuts
  it again: to the real clip open where the view replays, or, for a hitbox
  inside a wide clip of the view's own, to that clip moved with it.
- **The reveal check** ((b)) tests what comes into view against where the
  last scene is whole, which is the wider mask (as moved since), and what
  is shown is the real clip: a move that brings into view only what was in
  the wider mask is replayed. A view is skipped, as in (b), only wholly
  outside the wider mask: one outside the real clip but in the margin is
  recorded too (drawn cut), so coming into view it is replayed.
- **A child drawn cut.** A cached view skipped wholly outside its mask
  records nothing that would have been recorded, so the view around it
  stays whole. A cached view drawn while only part of it was shown (its
  scene holds less than its own mask lets through of its bounds) leaves
  the view around it whole only where it was shown (`Window::rec_spoiled`,
  `note_recorded`): moving that one so the missing part comes into view
  renders it. What a clip inside the view around it cuts away (a pane's
  body clipping its log, the log its messages) is not missing: it stays
  cut as the two move together (F213: a chat entering across the grid's
  left edge rendered on 15 of 16 frames, its body counted as holding
  less than its bounds because the log inside it scrolls). The real clip
  and the number of wide clips open are part of a cached view's key.
- **A clip that turns wide or plain** (the grid's, while a pane is moved)
  changes the key of every cached view in it. A view in the same place
  that lies, all it drew, inside what was shown before and is shown now
  draws the same: its key takes the new clip and it is reused, its
  hitboxes taking the new real clip (`Window::rekey_hitboxes`). Only a view
  partly out of view renders.
- **A view that culls** to its view must cull to the wider mask instead:
  the mind map's content (`MapContent`) culls to the view and its margin,
  and renders again only when a pan leaves the region it recorded.

**What it costs.** Everything recorded in a margin is replayed every frame
(moved, cut, not drawn): a margin is as small as the moves it must cover.
The grid's is a grid's width (a pane body clips itself to its box, so no
pane records more than its box), and only while a pane is moved: at other
times a pane partly in view would replay its whole body every frame. The
map's is a quarter of its view, at most 200 px, each side, and none
while pans follow each other within 20 ms (a sweep goes past any margin in
a few frames: drawn with a margin, each of those renders would cost more
than one of the view alone, so the frame builds the content inline then);
150 ms after they stop the content renders once with the margin again (perf/pc-2026-11-22-architect-f247.md).

## The `crundi_phases` diagnostic

With `CRUNDI_FRAME_PHASES=1`, each window prints on stderr, every 2 s that
drew, the mean time of the frames' phases (request layout; layout and
prepaint; paint; finishing the frame, where the scene is sorted; present)
and the scene's mean primitive and operation counts. Unset, each phase reads
one cached flag. It changes nothing drawn.

## The upstream fix to watch for

Zed's gpui, `crates/gpui/src/view.rs`, `prepaint_view`:
- for (a), a cached view rendering again without
  `mem::replace(&mut window.refreshing, true)`, or nested view caching by
  another means;
- for (b), a cache key that tolerates an origin change: replay at an offset,
  or element-relative coordinates in the scene and hitboxes.

For (c), a click's or a tooltip's state change notifying its view rather
than `window.refresh()`.

For (d), a replay that keeps draw orders (or a scene that refers to the
previous frame's primitives instead of copying them).

For (e), a clip that records past itself (or a scroll that composites a
cached layer: a view drawn once into a texture larger than its clip).

When a `gpui-pre` release (the snapshot gpui-component pins) has all five,
delete the patch: the cached views here are written for the published
semantics plus these two. When it has only one, keep the other here, and
re-measure with `tools/measure-pc.mjs` on the owner's display either way.

## (f) A touchpad's scroll glides on when the fingers lift

The owner's call (22 Nov 2026): touchpad scrolling stopped dead when the
fingers lifted, where Electron and the web ease out. On Linux, a precise
scroll (pixel deltas: Wayland's continuous axis) feeds the touch pan's own
velocity tracker (least squares over the last 100 ms); 50 ms after its last
step (gpui-pre-linux drops Wayland's axis stop, so the stream going quiet
stands for the lift) it continues as the touch pan's momentum, with its
physics (exponential decay), one step a frame through the ordinary scroll
dispatch, so every scrolling list and pane glides and stops at its edge. A
line scroll (a mouse wheel), a press, a key or a pinch stops it. X11 sends
every scroll as lines, so nothing changes there; Windows and macOS send their
own momentum for a precision touchpad, so nothing is added there (`cfg`
Linux only). The test driver's wheel never glides unless asked (`precise`),
so the suites' exact offsets stay; test/workbench.mjs "Kinetic scrolling"
checks the glide, its stop, the edge, a press catching it and the wheel.

## (h) A page's picture is a texture of its own, written in place

The web pages of the PC client (Chromium off screen, in the browser host)
were drawn as a new `RenderImage` per frame: the app copied the frame out of
shared memory, GPUI uploaded it into a new atlas tile, and the old one was
freed. A page texture is one texture per page and window, the size of the
frame, made by the window's renderer and kept in its atlas as an ordinary
colour (polychrome) texture holding one tile. `write_page_texture` writes a
rectangle into it in place, straight from the frame's bytes (wgpu
`Queue::write_texture`; Direct3D 11 `UpdateSubresource`; Metal a shared
buffer and a blit at the start of the next frame's command buffer, never
`replaceRegion`, which would change a texture the GPU may still read).
`paint_page` draws it as a `PolychromeSprite`, so clipping, round corners,
opacity, layers and cached views work as for any image, and a cached view
that is replayed shows the newest picture.

A texture belongs to one window's renderer (`PageTexture::window`); a page
drawn in another window gets a new one there. Each texture has a
generation, so a handle to a texture that was dropped or lost with the
device (`page_texture_live`) is never mistaken for a new texture in the
same slot; a sprite whose texture is gone is skipped, as upstream skips a
removed image's. Dropping the last `PageTexture` clone frees it.
`read_page_texture` (screenshots and tests only) waits for the GPU;
`read_page_texture_part` reads a rectangle of it (the measure strip of
tools/measure-pages.mjs).

The GPU path (build spec 3, step 4: Linux). `page_gpu` answers on wgpu
with Vulkan and dma-buf import: the render node, the driver and the
layouts (DRM modifiers) the device can import as BGRA. `import_page_slot`
takes a slot the browser host made (`PageSlotDesc`, and its handle: a
dma-buf fd on Linux) and gives a `PageSlot`; a layout not in `page_gpu`'s
list, a stride or offset past the buffer, or a size past the device's limit
is refused before Vulkan sees it (an explicit modifier the driver does not
take can crash it). `copy_page_slot` copies a rectangle of a slot into a
page texture on the GPU, taking the slot from the host's queue and giving
it back (the queue-family ownership of `VK_QUEUE_FAMILY_EXTERNAL`), and
calls `done` when the GPU has finished, so the slot can go back to the host
(`Release`). `new_page_texture_as` makes a texture in the slot's format
(BGRA or RGBA). A device lost clears the imports with the atlas; the owner
makes them again from the handles it keeps.

On Windows (step 5) a slot is a Direct3D 11 texture shared by an NT handle
the browser host duplicated into the app (`PageSlotHandle` is an
`OwnedHandle` there, an `OwnedFd` on Linux, a `PageSurface` on macOS).
`page_gpu` answers with the adapter's LUID (`adapter`), which the host's
device and Chromium (`use-adapter-luid`) follow; `import_page_slot` opens
the handle (`OpenSharedResource1`) and refuses a texture of another format
or smaller than the slot said; `copy_page_slot` copies the rectangle
(`CopySubresourceRegion`) and waits on an event query, 100 ms at most,
before `done`; past that it warns ("a page slot's copy did not end in
100 ms") and gives the slot back all the same, which at worst shows one
frame torn, never a stall. Seen once, on Windows' software graphics (WARP,
"Microsoft Basic Render Driver", in the owner's VM on 24 Dec): it was the
check's copy, and the check's byte-for-byte comparison that followed
passed. A device lost clears the slots with the atlas.

On macOS (step 6) a slot is an IOSurface the browser host made; its mach
port crosses by a bootstrap service the app checked in, and the app holds
the surface as a `PageSurface` (one retain; `try_clone` retains again).
`page_gpu` answers with the Metal device's registry id (`adapter`), its
name and the system's version; `import_page_slot` makes a texture on the
surface's plane 0 and
refuses a surface smaller than the slot said or of another pixel format;
`copy_page_slot` blits the rectangle into the page texture on a queue of
the atlas's own, calls `done` from the command buffer's completed handler,
and waits for it (100 ms at most) so the next frame's draw on the
renderer's queue sees it. An RGBA slot copies into an RGBA page texture
(`new_page_texture_as`), still read back as BGRA. The Metal renderer has no
lost-device path, so its slots are never cleared for one.

Whether the GPU path is on when nobody says (`CRUNDI_BROWSER_GPU` unset,
`browser-link/src/gpu.rs` `DEFAULT_ON`): on Windows yes, behind the check
of build spec 3.6 (D13; the sharing test in `vendor/gpui-windows/PATCH.md`
runs in CI); on Linux no:
measured (`perf/pages-2026-12-24.md`), it costs the processor far less at
1920x1080 but not at the drawer's size, where a video costs more, so the
rule of build spec 7.3 is not met; on macOS no, until somebody with a Mac
has seen it draw (O5).

## (i) A prepaint tried again takes its a11y nodes back

`Window::transact` runs a prepaint that may be thrown away: a `list` with
an item that asked to be revealed prepaints its items, finds the item off
screen, and tries again at the new offset. The first try's hitboxes,
tooltips, dispatch nodes and text layouts were rolled back, its a11y nodes
were not, so the second try pushed the same ids again: a duplicate-id
assert in a debug build, and in a release build the items' nodes dropped
from the tree. Kanban held its reveals back to dodge it (round 3).

Now `transact` takes `A11yNodeBuilder::savepoint()` before the try and
`rollback` on its failure: the nodes pushed since, their ids (`seen_log`
keeps the order they came in), any node still open on the stack, the
children they gave the node they went under, and focus and the active
descendant go back to where they were. With a11y off the builder is
empty and this costs a few lengths. `Window::crundi_a11y_on` (tests only)
turns the tree on as a screen reader would.

Test: `a_list_laid_out_again_puts_each_row_in_the_a11y_tree_once` in
`crates/shell/tests/gpui_patch.rs`: a list whose row asks to be revealed far
below; without the rollback it panics on the duplicate id (debug) and keeps
the first try's rows in the tree (release). Kanban's workaround
(`with_reveal`, `holds_input` in crates/planning/src/kanban/view.rs) is gone.

## (j) A view's window listeners follow the window that draws it

Build spec `docs/build/redesign-8-windows.md` 3.1 calls this "patch (i)";
(i) was taken by then, so it is (j) here. A panel's view can be drawn by
another window: what upstream looks up by entity (`subscribe_in`,
`observe_in`, `defer_in`, `with_window`) and `notify` follow it already.
These did not, being kept in the window they were made in:
`Context::on_focus`, `on_focus_in`, `on_blur`, `on_focus_out`,
`observe_window_activation`, `observe_window_bounds` and
`observe_window_visibility`. A text box made in one window and drawn in
another had no caret, no Focus and no Blur (spec 4.1 item 3, measured).

Now those seven keep their listener in one set for the app (`App`'s
`crundi_focus_listeners`, `crundi_activation_observers`,
`crundi_bounds_observers`, `crundi_visibility_observers`), and every
window calls the set where it called its own (`draw` for focus,
`on_active_status_change`, `bounds_changed`, `refresh_visibility`). Each
listener first asks `App::crundi_hears(view, window)`: whether `window` is
the one that draws its view now. `App::crundi_drawn_in` holds that window
for each view that has such a listener: the window it was made in
(`crundi_listen`), until a frame draws it as a view
(`DispatchTree::crundi_draws_view`, a node with its `view_id`, reused
subtrees included); then the last window whose frame did
(`crundi_note_drawn`, called in `draw` just before the focus listeners, so
the first frame in a new window hears its own focus). Only drawing moves
it: a view read in another window's render stays where it is drawn. A
window that closes leaves its views pointing at it, so they hear nothing
until a window draws them; a view released drops its entry. With one window
nothing changes: every view is drawn there and was made there.

One more, for the client's layers by window (spec 3.2):
`App::crundi_window_now()`, the window being updated now (upstream's
`window_update_stack`, made readable), so a menu or a toast opened in an
event's handler goes to that event's window without its caller passing it. And
`Window::crundi_frames()`, the frames a window has drawn (patch (b)'s
`frame_seq`), for the test driver's `draws`.

The window-level `Window::on_focus_in`, `on_focus_out`,
`observe_window_visibility` and the window's own `*_observers` are as
upstream. Lines marked `crundi patch (j)` in `src/app.rs` (the fields,
`crundi_listen`, `crundi_hears`, `crundi_note_drawn`, `crundi_window_now`, one line in the
release of an entity), `src/app/context.rs` (the seven methods),
`src/key_dispatch.rs` (`crundi_draws_view`) and `src/window.rs` (the four
dispatch points, `crundi_frames`; `AnyObserver` made `pub(crate)`,
`AnyVisibilityObserver`).
Platform-independent.

Tests in `crates/shell/tests/gpui_patch.rs`: a view made in window 1 and
then drawn only in window 2 gets focus and blur once and from 2 only,
activation and visibility from 2 only; a view never drawn hears the
window it was made in; with window 1 closed the moved view still hears 2;
a view only read by window 2's render stays with window 1.

## (k) A deferred callback runs as of the window it was deferred in

`App::defer` (and so `Context::defer`) keeps `crundi_window_now()` as it
was when deferred, and the callback sees it while it runs, unless that
window has closed meanwhile. A panel's header opens its "…" menu in a
`defer` (the menu reads the header, which is being updated); upstream it ran
outside any window, so the menu went to the main window though the header
was in a panel window of its own (spec 3.4, the layers of a panel window are
its own). A `window.update` inside the callback still wins (the stack is
read first). Lines marked `crundi patch (k)` in `src/app.rs` (a field,
`defer`, `apply_defer_effect`, `Effect::Defer`'s `window`, one `or` in
`crundi_window_now`). `App::crundi_as_of(window, f)` runs `f` the same
way as of a window taken earlier: `crundi_shell::run` takes the window when
a server call starts and hands its answer back as of it, so a toast or a
dialog that answers an act goes to the window the act came from.
Platform-independent.

Test in `crates/shell/tests/gpui_patch.rs`: deferred in window 1 and in
window 2, each callback (and one deferred again from it) sees its own;
deferred outside any window, none; its window closed before it runs, none;
`crundi_as_of` window 2, and a defer from inside it, see window 2.

## (l) A highlight can carry a font family

`HighlightStyle::font_family: Option<&'static str>` (a `&'static str`, so
the style stays `Copy` and every `..Default::default()` literal upstream
and in gpui-component still builds); `TextStyle::highlight` takes it as the
runs' family, `HighlightStyle::highlight` keeps the later one, `Hash`
includes it, a style made from a `TextStyle` has none. Notes' inline code
is in the code font with it (`planning/src/notes/rich.rs`), as on the web.
Lines marked `crundi patch (l)` in `src/style.rs`. Platform-independent.
Test in `crates/shell/tests/gpui_patch.rs`.

## (m) A text cut to one line draws its line breaks as spaces

A text kept to one line and cut at its end (`truncate()`: `white-space:
nowrap` with an ellipsis) laid its line breaks out as lines of their own,
each drawn under the one before, over whatever was under its row: a folded
Bash row whose command had a heredoc drew 22 lines in a row 28 high (card
`81f5ba0665af5828`, next-2.md E). Such a text now draws each line break
as one space, as CSS draws one in a `white-space: nowrap` box: `\n` and
`\r` each a space, `\r\n` one (a no-break space, U+00A0, two bytes for its
two); one line, cut with its ellipsis. One byte for one byte, so runs,
highlights and hit-testing keep their offsets (a run that ended between
the `\r` and the `\n` ends after them, once each, F58). Unlike CSS, only
for a cut text (`nowrap` and `text_overflow` set): a text that is merely
`nowrap` (a code block's lines) keeps its lines; nor are spaces folded
together. Left as it is: a text cut by `line_clamp(1).text_ellipsis()`
without `nowrap` still lays out its line breaks as lines
(`truncate_wrapped_line` returns early), so a caller that keeps a text to
one line adds `nowrap` (`truncate()` does; a widget's text with `lines: 1`,
`crates/native-widgets/src/content.rs`, adds `whitespace_nowrap()`, F58).
Lines marked `crundi patch (m)` in `src/elements/text.rs`
(`crundi_one_line`, called in `TextLayout::layout`). Platform-independent.

For tests only (`test-support`): `crundi_texts::start()` and `take()`
record every text laid out and placed meanwhile, with what it draws (a cut
one with its ellipsis), its bounds and its number of lines
(`TextLayout::prepaint`), so a test measures that no text
is drawn over another (`crates/testkit/src/overlap.rs`). Nothing is kept
unless a test starts it.

Tests: `crates/widgets/src/chat_rows.rs` (a folded row with a 20-line
command, narrow and wide, at 100% and the largest chat text; a cut text's
`\r\n`, `\r` and `\n` one space each, a highlight ending inside a `\r\n`,
`a_cut_texts_line_breaks_draw_as_one_space_each`; runs ending inside two
`\r\n`, one emptied, `runs_ending_inside_two_line_break_pairs_end_after_them`),
`crates/native-widgets/src/tests.rs` (a widget's text with `lines: 1`,
`a_text_kept_to_one_line_lays_its_breaks_out_on_that_line`) and
`crates/operations/src/secrets/request.rs` (the secret prompt).

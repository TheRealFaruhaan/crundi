# gpui-pre-windows 0.3.12, patched for native-v2

This is the published `gpui-pre-windows` 0.3.12 (crates.io; Zed's
`gpui_windows` at d2a4fb6, the Windows window and renderer of `gpui-pre`)
with five changes: one marked `crundi patch (w)`, in `src/vsync.rs` (card
69a19e4d, "PC client on Windows: spinners don't turn"), the page texture,
marked `crundi patch (h)`, in `src/directx_atlas.rs`, the dashes, marked
`crundi patch (k)`, in `src/shaders.hlsl`, the modifiers after an
activation, marked `crundi patch (i)`, in `src/events.rs` and
`src/window.rs`, and a debug build's shaders from its own source, marked
`crundi patch (s)`, in `src/directx_renderer.rs`.

It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`. To go back
to the published crate, delete that line and this folder. Cargo.lock then
gets the registry source and checksum back for `gpui-pre-windows`.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`. Everything else is byte for byte the published crate.

## (w) The vsync thread ticks even while DWM is idle

**Upstream.** Windows draws a window on WM_PAINT. A frame that is wanted
outside input (a timer's notify, a socket's update) waits for the vsync
thread (`begin_vsync_thread` in `src/platform.rs`), which invalidates every
window after each `VSyncProvider::wait_for_vsync`. That wait is `DwmFlush`,
which returns at the desktop compositor's next composition, and DWM composes
only when something on the desktop changes. So once the last frame is on
screen and nothing else moves, the thread can wait until the next input,
and the frame a timer asked for is not drawn until then. An unthrottled
animation never meets this (it presents every frame, so DWM keeps
composing); a throttled one (`with_max_fps`: a timer, then `cx.notify`) does
on every frame: the owner's spinners showed but did not turn (13 Dec,
1.21.9).

**The change.** `DwmFlush` runs on a helper thread ("DwmFlush") that signals
each return into a one-slot channel; the vsync thread waits for the next
signal at most two refresh intervals and ticks either way (a timeout is
reported as `LocalSchedule`, as upstream reports a failed wait). While DWM
composes nothing changes: the ticks come at its pace. While it is idle a
tick comes every two intervals, and a frame a timer asked for is drawn at
the next one; its present makes DWM compose again.

Idle cost: a tick with nothing dirty draws nothing (`on_request_frame` finds
no frame demand), as upstream's ticks while DWM is busy. The ticks were
already there whenever anything on the desktop moved; now they also come
while nothing does, at half the refresh rate. No frames while idle.

**Tests.** `src/vsync.rs`: `a_stalled_compositor_wait_still_ticks` (a wait
that never returns gives a tick within the timeout, each time) and
`a_composing_compositor_paces_the_ticks`. `vendor/` is outside the
workspace, so these run only by hand on Windows
(`cargo test --manifest-path` is not wired). The workspace's check on every
OS is `crates/chat/tests/throttled_animation.rs`: a real window with a
throttled animation and no input, which must draw at its capped rate; it
runs in CI's unit tests on Windows (`.github/workflows/native-v2.yml`).

## (h) The page texture

Marked `crundi patch (h)`, in `src/directx_atlas.rs`: the `PlatformAtlas`
page methods (`UpdateSubresource` for a rectangle; a staging texture for a
readback), `DirectXAtlasTextures::push_page_texture` and `page`, and the
fields `page_generations` and `next_page_generation` (cleared when the
device is lost). What it is: `vendor/gpui/PATCH.md` (h).

The slots of the GPU path (`docs/build/redesign-8-gpu.md` 3.3), also
`crundi patch (h)` in `src/directx_atlas.rs`: `page_gpu` (the adapter's
LUID and a driver line from `IDXGIAdapter::GetDesc`), `import_page_slot`
(`ID3D11Device1::OpenSharedResource1` on the NT handle the host duplicated
into this process; the format and size are checked against the slot's
description), `copy_page_slot` (`CopySubresourceRegion` into the page
texture, then an event query waited on for 100 ms at most before `done`
is called), `drop_page_slot`, `page_slot_live`, and the fields `slots`,
`next_slot` and `gpu` (cleared when the device is lost). A page texture can
now also be RGBA (`push_page_texture` takes the format); a readback swaps it
to BGRA. The test `a_slot_made_in_another_process_is_imported_and_copied`
starts this test binary again as a child (`page_slot_child`, on WARP), which
makes a shared texture and duplicates its handle into the parent; the parent
imports it, copies it whole and in part, and checks what it reads back. It
needs WARP and fails without it, so it is never skipped on Windows; CI runs
it in the step "Renderer tests".

## (k) Dashes as the web's

Marked `crundi patch (k)`, in `src/shaders.hlsl`: a dashed border's dash is 3 times its width and its gap 2 (was 2 and 1), as Chrome draws `border: 1px dashed` (3 on, 2 off). At 1 px the old pattern read as a fine dotted line beside the web's dashes: the rail's "+", an empty pane, the drop outlines. Nothing else in the shader moves.

## (i) The modifiers' report after an activation, and none for a window let go

Card `1d1c2d01c0435cac` (next-2.md G; `screens/redesign-8/windows/README.md`,
"Not mended"). Upstream, `handle_activate_msg` (`src/events.rs`) sends a
`ModifiersChanged` from inside the window's `WM_ACTIVATE`. A window is
activated while the app opens, closes or raises another one with the app
borrowed (a panel dragged out, × on a panel window, the lock): that report
found the app held and was lost, so a Ctrl or Shift let go in another
window stayed held for GPUI in this one. The report now goes from the task
that already reports the active state, after the message
(`crundi_report_modifiers`). And `WindowsWindow::drop` (`src/window.rs`)
lets go of the activation and input callbacks, as of the visibility one:
that task may run after the window is gone ("Window not found"). A window
is often let go inside one of those callbacks (a panel window's × is
pressed in its input callback; a window that closes itself as it is
deactivated, in its activation callback), when the callback is out of its
cell to run and the drop finds nothing to take: so the drop also sets
`Callbacks::closed`, and the handlers put a callback back only while it is
not set (`Callbacks::put_input`, `put_active`; F39), the others too
(`Callbacks::put`: the visibility's, whose task may run after the window
went, the move's, the size's, the close's, the hover's, the display's and
the title bar's hit test; F59).

Since 30 Dec (card `038561955345065e`) the drop lets go of every callback
(`Callbacks::let_go`), not only those three: the round 7 VM run logged
"handling hover status change for window ...: window not found" once after
a panel window's ×, from the `WM_MOUSELEAVE` after the close
(`hovered_status_change`, which the drop kept). The hover's, the
appearance's and the frame request's are put back with `Callbacks::put`
too, and the frame callback a minimized window keeps aside for its restore
(`restore_from_minimized`) goes with the drop and is never put back into a
window let go. Unit tests: `a_window_let_go_holds_no_callback` (every
callback set, only `let_go` clears them: it fails without its hover line)
and `a_call_running_as_its_window_is_let_go_does_not_get_it_back` (the
drop's `let_go` inside a running hover report: none put back).

Lines marked `crundi patch (i)`. Checked in the VM (`tools/win-check.mjs`,
"Ctrl held as a panel window comes and goes", by each window's
modifiers-changed listener, the driver's `heard`, not `window.modifiers()`
which GPUI sets on every activation, patched or not): Ctrl, then Shift,
held by Windows' own input in the main window, its pane out in a window
(its listener must hear the key held), let go there, that window closed by
the driver's × (the main window's listener must hear it let go). Run on a
build with only this report's hunk taken out (`.bin/windows-before`,
`WIN_G_ONLY=1`) it must fail (next-2-review/vm.md 7a). Unit tests in
`src/events.rs` (`crundi_tests`): the report and its callback kept, and a
window closed inside its callback not given it back (input, activation,
visibility), one still there given it back.

## (s) A debug build's shaders from its own source

Card `038561955345065e`. Upstream, a debug build compiles its shaders when
the renderer starts, with `D3DCompileFromFile` on
`env!("CARGO_MANIFEST_DIR")/src/shaders.hlsl`: the build machine's path. An
exe cross-built on the PC (`tools/build-windows.sh`) stopped in the VM with
"Creating DirectX render pipelines ... os error 3", and
`tools/win-check.mjs` put the two files at that path in the VM. Now the
source is in the exe (`include_str!` of `shaders.hlsl` and
`alpha_correction.hlsl`, the one `#include` put in place) and compiled with
`D3DCompile`, the same entry points, targets and flags. A release build is
unchanged (`build.rs` compiles the shaders with `fxc.exe`). Unit test:
`crundi_shader_tests::every_shader_compiles_from_the_source_in_the_exe`
(every module, vertex and fragment), run in the VM.

# gpui-pre-windows 0.3.12, patched for native-v2

This is the published `gpui-pre-windows` 0.3.12 (crates.io; Zed's
`gpui_windows` at d2a4fb6, the Windows window and renderer of `gpui-pre`)
with two changes: one marked `crundi patch (w)`, in `src/vsync.rs`, and
the page texture, marked `crundi patch (h)`, in `src/directx_atlas.rs`. Card
69a19e4d ("PC client on Windows: spinners don't turn").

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

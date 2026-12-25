# native-v2

Crundi's native PC client v2: the PC client's experience, built for speed
on GPUI the way Zed is. It replaced `native-gpui/`, the earlier GPUI client,
which was removed on 18 Dec 2026 (in git history before that; the scripts and
test fixtures this client used from it now live in `tools/` and `test/fixtures/`).

- `ARCHITECTURE.md`: the rules every crate follows (read first).
- `AREAS.md`: who owns which crate, how an area plugs in, the shared
  controls, building and testing.
- `PLAN.md`: every screen and where it stands, with its frame numbers.
- `vendor/gpui`: GPUI 0.3.12 with two cache fixes (`PATCH.md`: nested
  cached views, moved views replayed), wired by `[patch.crates-io]` in
  `Cargo.toml`; delete both to go back to the published crate.

```
tools/pc-build.sh                                       # the client (owner's PC only): $HOME/.cache/crundi-native-target/debug/crundi-v2
tools/pc-build.sh check -p crundi-theme                 # one crate's errors, no full build
tools/pc-build.sh test -p crundi-theme                  # one crate's unit tests (headless)
tools/check.sh                                          # no window refresh, no conflict markers, icons up to date (CI runs it)
node tools/gen-icons.mjs                                # Crundi's icons from ICON_PATHS (crates/theme/src/icons.rs)
node tools/frames.mjs <stderr log>                      # a ZED_MEASUREMENTS=1 log summed up
```

Builds, tests and the client itself run on the owner's PC only, never on
the Crundi server. End-to-end suites (`test/*.mjs`) run there under Xvfb,
each in a capped group (`tools/pc-run.sh`), against
`tools/stub-server.sh <port>`, never `test-server.sh --bare`: there the
bare server's `claude` is the owner's own CLI, and its chats would run real
turns on the owner's account (F142); see `test/lib.mjs`. The same for
`tools/measure-pc.mjs`.

## Web pages: their textures and the GPU path

Every web page (the drawer, chats' frames, panels, Cru's screen) draws from
a texture of its own (`vendor/gpui/PATCH.md` (h)), which the browser host
fills in one of two ways (`docs/build/redesign-8-gpu.md`):

- **The CPU path**, what everybody gets: Chromium composites in software
  into a view's two shared halves, and only the changed rectangles are
  written into the texture.
- **The GPU path**: Chromium draws on the GPU, the host copies each frame on
  the GPU into one of the view's three slots, and the app copies the slot
  into the page's texture; nothing goes through the processor. Linux by
  dma-bufs (Vulkan, X11 or Xwayland only), Windows by NT handles
  (Direct3D 11), macOS by IOSurfaces and a mach port (Metal). A check at the
  host's start (one picture made, shared, copied and read back) decides
  whether it works on this machine, and anything that fails later falls
  back without reloading a page.

`CRUNDI_BROWSER_GPU=1` asks for the GPU path, `0` for the CPU path; unset,
it is on on Windows and off on Linux and macOS. On Linux it was measured
(`perf/pages-2026-12-24.md`): at 1920x1080 it costs the processor far less
for a canvas, a video or a scrolled text, but at the drawer's size a video
costs more and a key shows about 6 ms later, so it stays off there until
that is decided. macOS stays off until somebody with a Mac has seen it draw
(O5). The mode and its reason are in the driver's `browserHost.gpu`.
Windows was seen in the owner's VM (24 Dec, CI's build, `tools/win-check.mjs`):
on its software graphics ("Microsoft Basic Render Driver") the check passed
and the drawer's page drew in the GPU mode.

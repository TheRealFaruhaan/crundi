# Build spec: GPU frames for the PC client's web pages

Card `32b245c331b9919f`, and todo `91ee1095` of card `6efdc2e4fc5215e9`. Base `3fcde135` (the run's branch). Owner of the build: **PC builder 1**, after his part of delivery 2 (D6). It lands with delivery 4b at the latest, or earlier when done. The rules of `redesign-8.md` hold here and are not repeated.

Everything is in `native-v2/`. **Host** is `crates/browser-host` (the process with CEF in it), **link** `crates/browser-link`, **app** the client itself (`crates/webview`, `crates/desktop`). **Slot**: a texture the host owns and shares with the app. **Page texture**: the texture the app owns and draws a page from.

In one paragraph: a page's picture is today copied about four times by the processor, then uploaded, and a new texture is made for every frame. After this, each page has **one lasting texture in the client**, changed in place. With a working GPU the change comes from a shared texture and no pixel passes through the processor. Without one it comes from shared memory, only the changed part, once in the host and once in the app. Both paths share the same texture and the same drawing, so the better CPU path (step 2) is worth building even if the GPU path turns out to be a no-go.

## 0. Questions

### 0.1 For the owner

| # | Question | Recommendation |
| --- | --- | --- |
| **O5** | On macOS nobody has a machine to try it on: the code would be built and unit-tested on GitHub and never seen drawing a real page. On or off by default there? | **Off by default**, on with `CRUNDI_BROWSER_GPU=1`. macOS still gets the better CPU path at once. It becomes the default when somebody with a Mac has tried it. The self-check (3.6) catches a texture that cannot be shared, not a picture that is wrong in some other way |

### 0.2 For the Director

**Director, 23 Dec: D11 to D14 as recommended** (156.0.35 is on CEF's list for all three systems). **O5**: the owner said macOS needs no test, only to build; so its GPU mode is off by default until somebody with a Mac has tried it, and the owner was told. PC builder 1 builds this after his part of delivery 2; the lines in other people's files are given out when it starts.

| # | Question | Recommendation, used below until you say otherwise |
| --- | --- | --- |
| **D11** | **Our CEF has a known fault that matters here.** We fetch 156.0.26 (`tools/fetch-cef.mjs`). CEF issue 4313: on NVIDIA a frame can be read before it is drawn. The fix (`57389f04a6`) is first in 156.0.28, two commits later | Raise CEF, in a step of its own (step 1), to `156.0.35+gee5e2fa+chromium-156.0.8078.149`, the newest stable of the same branch when I looked. If anything in it fails, `156.0.31+ge603d97+chromium-156.0.8078.100`, which is exactly what our Rust bindings were made from. One download per machine (262 MB Linux, 142 MB Windows, 105 MB macOS) and new cache keys in CI |
| **D12** | Three more GPUI crates must be patched: `gpui-pre-wgpu`, `gpui-pre-windows`, `gpui-pre-apple` (Apache-2.0, 0.5, 0.7 and 1.2 MB). GPUI's renderers are not in `vendor/gpui` | Accept. Copied into `native-v2/vendor/` like `gpui` and patched the same way, documented in `vendor/gpui/PATCH.md` as patch (h). There is no other way to draw from a texture of our own: every renderer is closed to it (section 1) |
| **D13** | Windows default. The VM shows that it works or that it falls back, probably only the second: it has no GPU that we know of | On by default behind the self-check, **if** the VM or CI shows the shared-texture test passing (7.2). It uses the plain, documented Direct3D 11 way, and the fallback is automatic. Say plainly in the release notes that Windows with a real graphics card is new. If no Windows run passes the texture test, off by default like macOS |
| **D14** | Video memory: at 1920x1080 a page takes 8 MB for its texture and 24 MB for three slots | Accept, for visible pages only. A hidden page's slots are freed after 10 s, its own texture when it is unloaded (today's rule for web pages' lifetimes, card 93a92872) |

## 1. What the code really does today

Read in the source. The card is wrong in two places.

| | Linux | Windows | macOS |
| --- | --- | --- | --- |
| GPUI draws with | **wgpu 30** on Vulkan, or GL when there is no Vulkan (`gpui-pre-wgpu 0.3.12`) | **Direct3D 11** (`gpui-pre-windows`, `directx_renderer.rs`). Not D3D12, not wgpu: the card's "wgpu-hal import" does not apply | **Metal** (`gpui-pre-apple`, `metal_renderer.rs`) |
| Its GPU | The compositor's first, then a discrete one. `ZED_DEVICE_ID` picks another | The first adapter that `EnumAdapters` lists and that can do D3D11 | Of all Metal devices, not removable first, then low power |
| Can it draw somebody else's texture | No: the `Surfaces` batch is empty on wgpu | No | Only `surface()` with an NV12 video buffer, not BGRA |
| CEF hands over (`on_accelerated_paint`) | dma-buf: up to 4 planes, each with fd, stride, offset, size; one `modifier`; BGRA **or** RGBA | `shared_texture_handle`: an NT handle, no keyed mutex, RGBA | `shared_texture_io_surface`, RGBA |
| When it is taken back | When the callback returns, on all three. CEF draws into a pool of about 11 and reuses them | same | same |
| Our code today | Off (`gpu::mode()`), CPU path | Off by default; `CRUNDI_BROWSER_GPU=1` reads the texture back into memory; `=texture` also passes a handle that the app opens and closes, undrawn | Off by default; `=1` reads back |

Two mistakes to fix on the way: `gpu.rs` and `Ev::Paint` take every texture for BGRA and ignore `info.format`; and the head of `gpu.rs` points to a README part "GPU textures" that is no longer there.

### 1.1 Where the time goes today

1. CEF draws in software (`--disable-gpu --disable-gpu-compositing`) and calls `on_paint`.
2. The host compares and copies the changed rows into the page's one segment, then is `busy` until the app says `Ack`. A frame that comes meanwhile is dropped and asked for again, whole.
3. The host's loop waits up to 4 ms for a command between two turns of CEF's work, all day, also with nothing to do (about 250 wakes a second).
4. The app's reader thread copies the whole frame (`image_from`, `to_vec`), whatever changed.
5. The app's pump runs, then sleeps `FRAME` (8 ms). A frame that comes right after a pump waits for it.
6. GPUI copies the whole frame again (`swizzle_upload_data`), makes a **new** texture, uploads it through a staging copy, and drops the old one.
7. On Windows and macOS a click or key inside a page is queued for the next pump (`engine::defer`), so it can wait those 8 ms too. On Linux it is sent at once.

### 1.2 What to expect, said honestly

GPU frames take away steps 2, 4 and 6. They also **add** one: with shared textures CEF captures each composited frame through Chromium's video capturer, where today's path draws straight into `on_paint`. CEF's own numbers for that capture (PR 4314) are a median of 3.4 ms for a light page and 8 ms for a heavy one on NVIDIA. So for a small, simple page the GPU path may be no quicker than a good CPU path; the gain is in large pages, scrolling, video, WebGL and CSS effects. That is why the CPU path is made good first, and why the measurement in step 7 decides the default on Linux.

### 1.3 Prior art, checked

| Project | Real | Licence | Use |
| --- | --- | --- | --- |
| **`zeronsh/zui` PR 18** (not in the card; the best match) | Yes, open | Apache-2.0 for its GPUI parts | **The model for Linux.** A wgpu 30 GPUI atlas tile updated in place from pixels or from a dma-buf made by *another process*, damage only, with a callback when the GPU is done. `gpui_wgpu/src/dmabuf.rs` (394 lines) may be adapted, with its notice |
| **`GrenAnHao/cef-rs-gpui`** (not in the card) | Yes | MIT | **The model for Windows.** The same GPUI 0.3.12 and CEF 156, `directx_atlas.rs` and `directx_renderer.rs` patched to draw a shared D3D11 texture. One process, so no hand-over |
| The `cef` crate's own `accelerated_osr` feature (`osr_texture_import/`) | Yes, already in our tree | Apache-2.0 or MIT | **The model for the host's import**: plane checks, barriers, copy and wait inside the callback. It needs wgpu in the host and its copy cannot be shared, so read it, do not switch it on |
| `bite-gpui/gpui_interop` | Yes | Apache-2.0 | Read only. Made for their fork of GPUI. Linux and Windows; macOS is not written |
| `water-rs/wgpu-external-frame` | Yes | Apache-2.0 or MIT | One lesson (PR 18): wgpu 30 does not allow raw Vulkan barriers and wgpu commands in one encoder; use separate encoders in one submit. No dependency needed: `wgpu-hal` 30 already imports a dma-buf |
| "The Daedalus PR" | Yes: `Prometheus-Dynamics/Daedalus` 113 | **GPL-2.0** | **Do not copy or adapt.** Not needed |
| `bokuweb/gpui-cef` | Yes | Apache-2.0 or MIT | No use: CEF only on macOS, inside the app's process |

Ours is MIT. Apache-2.0 code may be adapted into it, and `vendor/*` already is Apache-2.0: keep each file's header and name the source at its top.

## 2. The page texture (both paths)

One per view, made by the window's renderer, living in its atlas as an ordinary colour tile in a texture of its own. GPUI already draws such a tile (`PolychromeSprite`), so no new shader: clipping, round corners, opacity, layers and cached views keep working, and a cached view that is replayed shows the newest picture.

**Patch (h)** to GPUI, in one new file `vendor/gpui/src/page_texture.rs` and small additions:

| Piece | What |
| --- | --- |
| `PageTexture` | A handle: id, size in device pixels, format (BGRA or RGBA, as the frame came). Dropped when the last clone goes |
| `page_picture(texture)` | The element: paints the texture over its bounds, scaled if the sizes differ (as `img().size_full()` today) |
| `Window::page_gpu() -> Option<GpuIdentity>` | Which GPU this window draws with: Linux render node (`/dev/dri/renderD…`), driver name and version, and the dma-buf modifiers it can import; Windows adapter LUID; macOS registry id. `None` where it cannot import (GL, an old driver) |
| `Window::new_page_texture(size, format)` | |
| `Window::write_page_texture(&t, rect, stride, bytes)` | From pixels, one rectangle, no other copy than the renderer's own staging |
| `Window::import_slot(SharedSlot) -> Result<SlotId>`, `drop_slot` | Once per slot, not per frame |
| `Window::copy_slot(&t, slot, rect, done)` | On the GPU; `done` runs when the GPU has finished reading the slot |
| `Window::read_page_texture(&t)` | Back to bytes. Only for the self-check, `engine::screenshot` and tests |

They are new methods on the `PlatformAtlas` trait **with default answers** ("not supported"), so the headless and test atlases compile unchanged. The three renderers implement them:

- **wgpu**: in `wgpu_atlas.rs`, plus `page_slots.rs` for the import. Its device must be opened with `Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF` when the adapter has it (`create_device` asks only for dual-source blending today); when it has not, everything but the import works. On GL the pixel path works.
- **Direct3D 11**: `directx_atlas.rs`: `UpdateSubresource` for pixels, `OpenSharedResource1` and `CopySubresourceRegion` for a slot.
- **Metal**: `metal_atlas.rs`: pixels go through a shared buffer and a blit, **not** `replaceRegion`, which would change a texture the GPU may still be reading; a slot is `newTextureWithDescriptor:iosurface:plane:`.

Rules for the three: a page texture belongs to one window's renderer (a page drawn in another window gets a new one there and asks for a whole frame); a dropped texture is freed after the frame that used it; a sprite whose texture is gone is skipped, as today.

The page texture replaces `Panel::frame`, `frames::image`, `frame_image` (`operations/src/web.rs`) and the `img(ImageSource::Render(..))` in `view.rs`, `hosts.rs` and `cru_frame.rs`. `LiveFrame`, `PageView` and `CruFrame` stay as they are otherwise, with their loading, crash and marks layers. The other pictures of the app (inbox, chat media, Cru's cards) are ordinary images and are not touched. `shot.rs` keeps taking its picture from Chromium and falls back to `read_page_texture` where it used the frame.

## 3. The GPU path

### 3.1 The way of one frame

```
CEF calls on_accelerated_paint          host, inside the callback
  wait until CEF's drawing is done      (Linux only: the dma-buf's fence)
  GPU copy: CEF's texture -> free slot  only what this slot is behind by
  wait for that copy, return            CEF may now reuse its texture
Ev::Frame {id, epoch, slot, rect}   ->  app, UI thread
                                          GPU copy: slot -> page texture
                                          the page's view is notified, GPUI draws
Cmd::Release {id, epoch, slot}      <-  when the GPU has finished that copy
```

Two GPU copies, none by the processor. Drawing straight from the slot would save one, at the price of holding slots as long as GPUI may draw them. It is not in this build.

**Why the copy in the host cannot be left out:** CEF's texture is taken back when the callback returns. CEF has open requests to hold one longer (4357, 4358), not in 156.

### 3.2 Slots

- **Three per view**, of the view's size and the frame's format. The host writes only to a slot the app has released.
- Each slot remembers the area it is behind by (the union of the damage since it was last written), so a slot gets only that. CEF gives one rectangle per frame (`capture_update_rect`).
- **No slot free**: the frame is noted, not queued. On the next `Release` the host asks CEF for one repaint. The newest picture always wins, nothing piles up.
- Hidden view: no copy, no message (as `was_hidden` today). Its slots are freed after 10 s, from a timer that is set at the hide and runs once.
- A still page: CEF does not call, so nothing runs in either process.

### 3.3 Per system

| | Linux | Windows | macOS |
| --- | --- | --- | --- |
| Switches the host adds in GPU mode (and `disable-gpu*` left out) | `use-angle=gl-egl`, `ozone-platform=x11`. CEF's own sample adds both itself; a host must do it (CEF issue 3953). On X11 Chromium takes the X server's GPU (DRI3) and has no switch for another; only its Wayland side reads `render-node-override`, so that is added if the probe ends on Wayland. Needs a Wayland or X11 display (4356) | `use-adapter-luid=<app's LUID>` | none |
| The host's device | Vulkan by `ash` 0.38 (already in our lock file), on the physical device whose `VK_EXT_physical_device_drm` node is the app's | D3D11 on that LUID (today's `Reader::device`, given an adapter) | `MTLCreateSystemDefaultDevice`, or the one with the app's registry id |
| Waiting for CEF's drawing | `poll(fd, POLLIN)` on the dma-buf. Mesa (AMD, Intel) attaches the fence; NVIDIA does not, and relies on CEF 156.0.28 or newer (D11) | None: CEF finishes first | None |
| Taking CEF's texture | Import by the modifier CEF names. All planes must lie in one buffer (compare with `fstat`, as the `cef` crate does), else 3.6 applies. Here compressed layouts (AMD DCC, several planes) are allowed: same GPU, same driver | `OpenSharedResource1` on the duplicated or original handle, inside the callback | `newTextureWithDescriptor:iosurface:` |
| The slot | Image with `VK_EXT_image_drm_format_modifier`, exportable, one plane, **uncompressed**: the first of the app's list that the host can also write to, else linear. `uncompressed()` in zui's `dmabuf.rs` has the rule per vendor | Texture with `SHARED \| SHARED_NTHANDLE` | IOSurface made by the host |
| Crossing | One fd per slot, `SCM_RIGHTS` on the link that carries the segments' memfd today (`emit_fd`), with modifier, stride and offset in the message | The handle duplicated into the app (`gpu::duplicate_into`, exists). The app closes it after opening | A mach port (3.4) |
| In the app | `wgpu-hal`'s dma-buf import (`texture_from_dmabuf_fd`), or zui's version of it, which also checks sizes. Barriers from and to the foreign queue in encoders of their own, in one submit with the copy | `OpenSharedResource1` | `newTextureWithDescriptor:iosurface:plane:` |
| Host knows its copy is done | A Vulkan fence | An event query, after `Flush` | `waitUntilCompleted` |
| App knows its copy is done | wgpu's `on_submitted_work_done`. It runs only when the device is polled: poll after each present, and once more by a one-time wait on a background thread while a release is outstanding, so a page that stops does not leave a slot taken | An event query, asked the same way | The command buffer's completed handler |

The host copies every pixel as it is: slot and page texture take the frame's own format (`info.format`), and the shader reads red as red from either. So no conversion anywhere.

Each wait in the host has a limit of 100 ms. Past it the frame is given up and counted as an error (3.6). A hung driver must not hang every page.

### 3.4 macOS: how the port crosses

Surface ids that any process can look up are deprecated, so a mach port it is. The app registers a name of its own (`bootstrap_check_in`, `com.crundi.pages.<app pid>.<random>`, as Chromium does for its helpers), and gives it to the host in `Hello`. The host looks it up and sends, per slot, one mach message with `IOSurfaceCreateMachPort`'s port and `{view, epoch, slot, w, h}`. The app takes only messages whose sender (audit trailer) is the host's pid. `IOSurfaceLookupFromMachPort` gives the surface, and `Ev::Slot` on the ordinary link says that it is there. The bundle needs no new entitlement: both processes are ours and neither is sandboxed.

### 3.5 Which GPU

The app decides, the host follows. The app knows its window's GPU only once the window exists, so `Hello` carries it (`page_gpu()`); with no window yet, the last one known in this run, else CPU mode.

**On the owner's PC**: GNOME runs on the AMD (Renoir, RADV), GPUI draws there because it follows the compositor, and Chromium also looks for `amdgpu` before NVIDIA. Xwayland, which Chromium's X11 side asks, runs on the compositor's GPU too. So all three meet on the AMD without help. The NVIDIA is idle, as it should be on a laptop.

| Case | What happens |
| --- | --- |
| The same GPU everywhere | GPU path |
| The app on the NVIDIA (`ZED_DEVICE_ID`, or an external screen's compositor) | The host's own device follows, by node or LUID. Chromium follows on Windows (LUID); on Linux with X11 it stays on the compositor's GPU. The host compares: if Chromium's texture cannot be imported on the app's GPU, fallback. On Linux a compressed or tiled layout of another vendor is refused by its modifier, before any import; a linear one may work |
| Two GPUs that would need a linear copy between them | Not built. Fallback |
| No Vulkan, or a driver without modifiers (older NVIDIA) | `page_gpu()` is `None`: CPU mode from the start |
| Windows: another GPU chosen for `crundi-v2.exe` than for the host in Windows' own graphics settings | The LUID settles it |

### 3.6 The test that decides

The decision is made **per run of the host, before CEF starts**, and it is a real picture, not a list of features:

1. The app starts the host and sends `Hello` with its GPU, or none.
2. The host makes its device and one 64x64 slot, fills it on the GPU with a pattern (four colours, and a gradient so that a wrong stride or tiling shows), and sends it (`Ev::Probe`).
3. The app imports it, copies it to a small page texture, reads it back once and compares every byte. It answers `Cmd::Frames { shared: true or false }`.
4. The host starts CEF in that mode, with that mode's switches.

Everything else that can go wrong, and what follows. The rule: **a page a person has seen is never reloaded for this.**

| What fails | Then |
| --- | --- |
| Any part of 1 to 3, or no answer in 3 s | CPU mode for this run |
| The driver crashes the app or the host during the check | `browser-gpu.json` in the client's config folder is written "trying" before and "passed" after, with driver, driver version and CEF version. Found at "trying" on the next start: CPU mode until one of those changes |
| The host cannot open CEF's texture at a view's first frame | That view's browser is made again without shared textures, at its address: nothing was shown yet. Every later view too |
| It stops working later, or the app cannot import a slot | New slots once. If that fails too, the host reads the frames back into the segment (what `CRUNDI_BROWSER_GPU=1` does today on Windows and macOS; on Linux a copy into a host-visible buffer). The page lives on. The next host starts in CPU mode |
| CEF calls `on_paint` in GPU mode (Chromium gave up its GPU) | The CPU path takes the frame as usual. No special case |
| The host dies twice within 10 minutes in GPU mode | The next one starts in CPU mode. Today's crash screen and Reload are unchanged |

`CRUNDI_BROWSER_GPU`: `0` always CPU, `1` GPU mode also where it is off by default (the check still decides), unset the default of section 0. `texture` goes away with `Mode::Texture` and `Ev::Texture`. The driver's `browserHost.gpu` and the log say the mode and, in words, why. Nothing about it is shown to the person: it is not theirs to act on.

### 3.7 Resize

Slots are of one size, and each set has an `epoch`. When a frame of a new size comes, the host makes three new slots, sends them (`Ev::Slot`), then the frame. The app keeps drawing the old page texture, scaled into the new box as today, until the first new frame has been copied into a new page texture, then swaps and drops the old one. Messages of an old epoch are answered with `Release` and not drawn. While a panel is being dragged this happens per size CEF really draws, which is at most one per frame; slots are made at multiples of 64 pixels, with the used part in the message, so most steps of a drag reuse them.

### 3.8 A lost device

- **The app's** (sleep, driver update, a GPU reset): GPUI makes a new device and clears its atlas. The patch tells the owner of each page texture (`PageTexture` answers "lost"), who makes a new one and new imports from the handles it still holds, and asks for one whole frame (`Cmd::Repaint`). Linux and macOS keep the fd or surface; on Windows the host sends new handles. After a second loss within a minute: readback.
- **The host's**: the copy returns "device lost". New device and slots once, then readback.
- **Chromium's GPU process**: Chromium starts it again by itself.

### 3.9 Messages

In `ipc.rs`. App and host always come from one build, so no compatibility is needed; the new fields still get `serde(default)`, as the file does.

| | |
| --- | --- |
| `Cmd::Hello { gpu: Option<GpuIdentity>, port: String }` | `textures` goes |
| `Cmd::Frames { shared: bool, why: String }` | The check's answer |
| `Cmd::Release { id, epoch, slot }` | Takes `Ack`'s place. On the CPU path `slot` is the segment's half |
| `Cmd::Repaint { id }` | One whole frame, please |
| `Ev::Probe { slot }`, `Ev::Slot { id, epoch, slot, w, h, format, stride, offset, modifier, handle }` | Linux with one fd |
| `Ev::Frame { id, epoch, slot, w, h, rect }` | A GPU frame |
| `Ev::Paint { id, half, w, h, rects }` | A CPU frame |
| `Ev::Stats { … }` | Plus: slots, frames that found none free, longest wait in the callback, mode and reason |

Everything in a message from the host is checked by the app before it is used (sizes 1 to 16384, rectangle inside, stride and offset inside the buffer's real size): the host runs web pages' browser process, so it is trusted less than the app.

## 4. The CPU path, for everybody who falls back

| Today | After |
| --- | --- |
| One area in the segment, host `busy` until `Ack` | **Two halves.** The host writes one while the app reads the other. Each half knows what it is behind by, so only that is copied |
| A frame that comes while busy: dropped, asked again, whole | Dropped only when both halves are taken; the damage is added up and only that is copied later |
| `Paint` says the size only | It carries the changed rectangles (at most 8, else their union). Rows that hold the same pixels are still not sent: the compare stays |
| The app copies the whole frame, GPUI copies it again and makes a new texture | The changed rectangles go from the segment straight into the page texture (`write_page_texture`), then `Release` |

One copy in the host stays. The card asks for CEF to write into the segment itself; it cannot: `on_paint` hands over a buffer of its own.

**Shown on arrival, input at once** (both paths):

- The app's reader thread puts page frames in a list of their own and wakes a small task on the UI thread (`desktop/src/page_wake.rs`). It takes the newest frame of each page, updates the texture and notifies that page's view, and nothing else. It does not wait for the pump and does not sleep after itself. GPUI still draws at most once per display refresh.
- The pump keeps its 8 ms rest for everything else. Titles, cursors, dialogs and network events stay there.
- Windows and macOS: mouse, wheel, keys, text and focus leave the handler at once. `defer` was needed when CEF ran inside the app; now a call is a line on a pipe. It stays only for what opens or closes a view.
- Wheel deltas keep their fractions: `engine::wheel` and `frames::wheel` cut them to whole numbers today, so a slow touchpad stands still. The remainder is carried to the next event, per view.
- The host's loop: `external_message_pump: 1` and `on_schedule_message_pump_work` say when CEF wants to work; the loop sleeps until then or until a command comes. At most 1 s asleep as a safety net, 8 ms while a DevTools window is open (its window events come outside of that call on some systems). If any of the browser suites shows a page that stalls, the loop goes back to 4 ms while a page is visible and sleeps only when none is.

**Nothing drawn while still or hidden**, both paths: the only things that lead to a draw are a frame that changed pixels and a change of the page's state. No timer in this work redraws anything. Review checks it by reading; the suites by counters (7.1).

## 5. The probe, before anything else is written

**What:** `crates/browser-host/examples/gpu_probe.rs`, only behind a feature `gpu-probe`, so it is not in any build. About 400 lines, thrown away or turned into the tests after. It needs no change to GPUI, the app or the link.

It starts CEF off screen with the switches of 3.3 and shared textures on, opens a `data:` page made of four known colour fields and one square that moves by a script, and:

1. Prints for the first frame: GPU and driver of the host's Vulkan device, planes, modifier (and whether compressed), format, coded size, visible rectangle.
2. In the callback: waits on the fence, imports, copies into an exportable uncompressed slot, waits.
3. Passes the slot's fd **to a second process** (itself, started again), which opens a **wgpu** device on the same GPU with the dma-buf feature, imports, copies, reads back and compares the four fields and the square's place with the frame's number (drawn as a row of black and white blocks).
4. Does this for 300 frames, with three changes of size in between and one hide and show.
5. Prints pixels right or wrong per frame, median and worst time in the callback, and frames that were late.

Then once more with the NVIDIA as the device of 2 and 3 (an argument of the probe). That one is for information only.

**Go** when, on the AMD:

- all 300 frames are right, also after each change of size, and
- the second process imports the slot in a tiled layout or, failing that, linear, and
- the time in the callback is under 4 ms at the median and under 8 ms at the 95th percentile, at 1920x1080.

**No-go** when any of these fails and one day's look at it does not explain it. **Stop and tell the Director** with the probe's output. Then steps 1 to 3 are still built, for all three systems; 4 to 6 are not, and the card stays open with what was found.

The probe runs on CEF 156.0.26 as it is: Mesa attaches the fences, so the AMD is not touched by issue 4313. Only `-p crundi-browser-host` is built (0.7 GB, 30 s last time). It runs with the display free and nothing beside it.

### 5.1 The probe's result (24 Dec, Android developer 2): **GO**

Run on the owner's PC with CEF 156.0.26 as it is (`crates/browser-host/examples/gpu_probe.rs`, `--features gpu-probe`), off screen, X11 (`ozone-platform=x11`, `use-angle=gl-egl`), at 1920x1080, then 1280x720, 800x600 and 1920x1080 again, hidden and shown once in the last quarter.

| | AMD Renoir (RADV, Mesa 26.2.4), `/dev/dri/renderD128` |
| --- | --- |
| CEF's frame | one plane, stride 7680, offset 0, BGRA, coded size = visible size. **Modifier: none given** (`DRM_FORMAT_MOD_INVALID`): an implicit layout |
| The slot | exportable, one plane, the first uncompressed tiling of the device's list: AMD `0x0200000000401a01`. The second process (wgpu 30, `VULKAN_EXTERNAL_MEMORY_DMA_BUF`) imported it **tiled**; linear was never needed |
| Pixels | **300 of 300 right in each of five runs in a row**, after every change of size and the hide and show; never an older picture after a newer one. A run with the copy left out (`PROBE_BREAK=1`) finds 60 of 60 wrong, so the check does catch a broken path |
| Time in the callback at 1920x1080 | median **2.20 to 2.35 ms**, 95th **2.91 to 3.23 ms**, worst 3.41 to 4.75 ms (limits 4 and 8). Of it, the fence: median 0.8 ms. All sizes: median 1.6 ms |
| No slot free | 0 to 2 frames a run (noted, a repaint asked: 3.2) |
| The second process | import once per slot; its copy and readback (the readback only for the check) median 2.7 ms, not in the callback |

Found on the way, and what the build does with it:

1. **CEF names no modifier on this AMD** (`0x00ffffffffffffff`). Importing it with explicit-modifier tiling crashes RADV. It is imported as an **optimally tiled image with a dedicated allocation**, for which RADV reads the layout from the buffer's own metadata. So 3.3's "import by the modifier CEF names" has a second case, *none named*. That case is Mesa's behaviour; a driver that cannot do it fails the check of 3.6 and falls back. Our own slots always carry an explicit modifier.
2. **At a resize, Chromium's capturer sends one frame at the old size with the new page scaled into it**: `source_size` is the new size, and `content_rect` is letterboxed when the shape changed (1280x720 into the old 1920x1080; 800x600 at `[160,0,960,720]` of 1280x720). The next frame comes at the new size 6 to 30 ms later. This adds a rule to 3.7: **a frame whose `source_size` or `content_rect` is not its visible size is not shown** (dropped and counted, 0 to 3 a run); the old page texture stays until the first right frame. Without the rule, 2 or 3 frames a run were wrong.
3. `ozone-platform=wayland`: CEF gives no frame at all ("Unable to allocate frame for first frame capture"). X11 stays, as 9 says.

**The NVIDIA could not be tried**: on this PC it has no driver loaded (neither `nvidia` nor `nouveau`; only one render node, and Vulkan lists only RADV and llvmpipe). The probe says so (`--gpu nvidia`: "no Vulkan device of vendor 10de"). That run was for information only; a PC with the NVIDIA driver loaded meets the case of 3.5 (another GPU than the compositor's), which falls back.

The probe stays in the tree until step 4, where its parts become the tests of 7.1, then goes (8.9).

## 6. The steps

Each ends with a client that works and can be merged alone. One build at a time (`redesign-8.md` 12.1); `check -p` and `test -p` of the crates in the table, the whole client once per step.

| Step | What | Files | Leaves |
| --- | --- | --- | --- |
| **0** | The probe (5), and the **before** numbers (7.3) | `browser-host/examples/gpu_probe.rs`, `browser-host/Cargo.toml` | Nothing changed. Go or no-go |
| **1** | CEF raised (D11) | `tools/fetch-cef.mjs`; the cache keys in `.github/workflows/native-v2.yml:56` and `native-v2-package.yml:60,177` (the same change by the Director if he prefers to own workflows) | Today's client on a newer CEF. The browser suites once |
| **2** | Page texture, and the CPU path of section 4, on all three systems | New `vendor/gpui-pre-{wgpu,windows,apple}` (first an **unchanged** copy as a commit of its own, so the patch can be read), `vendor/gpui/src/{page_texture,platform,window,gpui}.rs`, `PATCH.md`, `Cargo.toml` `[patch.crates-io]`; `browser-link/{ipc,shm}.rs`; `browser-host/views.rs`; `webview/{client,engine,frames,view,shot}.rs`; `desktop/{hosts,cru_frame,browsers}.rs`; `operations/{web,extras}.rs` (the picture's type only) | Every page drawn from its own texture. GPU path still off |
| **3** | Shown on arrival, input at once, wheel fractions, the host's loop | New `desktop/page_wake.rs`; `desktop/lib.rs` (the pump's page part); `webview/engine.rs`, `frames.rs`; `browser-host/host.rs`, `main.rs` | The CPU path finished. **This is what everybody gets in any case** |
| **4** | Linux GPU: slots, the check, fallbacks, resize, lost device | New `browser-host/slots/{mod,linux}.rs`, `browser-link/gpu.rs` (rewritten: modes, `GpuIdentity`, checks), `vendor/gpui-pre-wgpu/src/{page_slots,wgpu_atlas,wgpu_context}.rs`; `browser-host/{main,host,views}.rs`; `webview/client.rs` | On by default on Linux once 7.3 says so |
| **5** | Windows GPU | `browser-host/slots/windows.rs`, `vendor/gpui-pre-windows/src/{directx_atlas,directx_renderer}.rs` | As D13 |
| **6** | macOS GPU | `browser-host/slots/macos.rs`, `browser-link/mach.rs`, `vendor/gpui-pre-apple/src/{metal_atlas,metal_renderer}.rs` | As O5 |
| **7** | The **after** numbers, the texts | `PATCH.md` (h), `README.md` ("GPU textures" written again), the heads of `gpu.rs` and `client.rs`, `perf/` one page, `ARCHITECTURE.md` "Paint layers" one paragraph | The card can close |

Steps 5 and 6 can be written while another holds the build lock, since neither can be compiled on the PC: they are compiled by CI. Ask the Director for one push of the run's branch with both, not one each.

**Changed on 24 Dec (Director):** Android developer 2 builds the GPU frames, not PC builder 1, who goes on with the shell. Read his name for PC builder 1's below. Step 0 (the probe) and step 1 first; the *before* numbers of 7.3 are taken when delivery 1's tree is built whole, with the script written now.

**Step 1, done (24 Dec, Android developer 2): CEF 156.0.31, not 156.0.35.** No Rust binding exists for 156.0.35: the newest `cef-dll-sys` of the 156 branch is `156.7.0+156.0.31`, and its build refuses a newer CEF folder (`download-cef`'s `check_archive_json` takes an archive only up to the binding's own version, else it downloads that version itself). So D11's fallback: `156.0.31+ge603d97+chromium-156.0.8078.100`, which is what the bindings were made from and holds the fix for CEF issue 4313 (first in 156.0.28). `cef` goes to `=156.7.0` (the same source as 156.4.0; only its `cef-dll-sys` requirement differs), `cef-dll-sys` stays at 156.7.0, the cache keys say 156.0.31. 156.0.35 comes when cef-rs publishes its binding. The browser suites on it are in the step's handoff.

**Steps 2 and 3, done (24 Dec, Android developer 2).** The renderers' copies are `vendor/gpui-wgpu` and `vendor/gpui-apple` (unchanged first, 9c79a3bc), named as `vendor/gpui-windows` already was. Patch (h) as section 2, with these differences: the format is given per write (`write_page_texture(&t, rect, stride, bytes, format)`), not fixed per texture; `page_gpu` answers `None` everywhere until step 4; `import_slot`, `drop_slot` and `copy_slot` are not written (step 4). A page's texture is per view and window (webview `page.rs`); a view drawn in another window drops it and sends `Repaint { id }` (a new command: the host marks both halves behind by everything and asks CEF for a frame). `Ack` is gone: `Release { id, epoch, slot }` gives a half back; `Paint` carries `epoch`, `half` and `rects`, `Shm` its `epoch` (all `serde(default)`; host and app ship together). Every frame is applied in order, since a half is behind the texture by exactly what its `Paint` lists; a view not drawn yet keeps only its newest frame. Step 3's task notifies the view that drew the page (`Window::current_view` when it drew), and a frame is no longer a change for the drawer's bars or the frames' generation (only the first frame is). The probe's finding (b), a scaled frame at a resize, was not looked for on the CPU path: its `on_paint` comes at the view's size, so nothing was added for it. Not reached: the new `hostproc.mjs` picture check of 7.1, which needs a driver action in `desktop/lib.rs` (the texture read back is `engine::screenshot`, now asynchronous).


**Step 4, done (24 Dec, Android developer 2): the Linux GPU path, off by default** (`CRUNDI_BROWSER_GPU=1` turns it on; the default waits for 7.3's release numbers). Where it is: `browser-link/gpu.rs` (modes, `GpuIdentity`, `SlotDesc`, the slot and frame checks, `uncompressed()`, the check's picture), `browser-link/halves.rs` (now N slots, three here), `browser-host/slots/{mod,linux}.rs` (the host's device, slots, the probe, CEF's texture imported and copied, the readback), `vendor/gpui-wgpu/src/page_slots.rs` with `wgpu_atlas.rs` and `wgpu_context.rs` (`page_gpu`, import and copy; PATCH.md (h)), `webview/{page,client}.rs` (the check, the imports per view and window, the fallbacks), and in `desktop/lib.rs` the driver's `page-colors <tab> x,y …` (the page texture read back at those points) and the window that tells its GPU. `Mode::Texture`, `Ev::Texture`, `AppTextures` and the probe example (`examples/gpu_probe.rs`, its feature and its optional `wgpu`) are gone; what the probe learnt is in `slots/linux.rs`. Beyond the spec, all `serde(default)`:
- `Hello` has `why` too (why the app named no GPU: the host says it in its mode). `Ev::Probe` carries CEF's version, for browser-gpu.json (the app does not link CEF). `Cmd::SlotFailed { id, epoch, slot, why }`: the app could not import or copy a slot, so the host makes new slots once, then reads back (row 4 needs the message back). `Ev::Unslot { id, epoch }`: a view's slots let go (hidden for 10 s, or the readback). `Ev::Mode { mode, why }`: the mode as it changes; `Stats` has `slots`, `noFree`, `scaled`, `longestMs`, `mode` and `why`.
- The slots' layout: the app's importable BGRA modifiers go in `Hello`; the host takes the first uncompressed one it can export too, else linear. The app refuses any modifier not in its own list before Vulkan sees it (an explicit modifier RADV does not take crashes it), and a stride or offset past the dma-buf's real size (`lseek`). CEF's texture comes with `MOD_INVALID`: imported OPTIMAL-tiled with a dedicated allocation (5.1).
- GPU mode on Linux starts Chromium with `use-angle=gl-egl` and `ozone-platform=x11` (CEF shares textures on X11 only), so on Wayland the host's Chromium is on Xwayland. Without an X display (`DISPLAY` unset) the host takes the CPU path before the check, and says so.
- A scaled frame at a resize (5.1 (b)) is dropped and counted (`scaled`); the next comes at the new size. Slots are made at multiples of 64, three per set, each set an epoch of the view.
- Imports are per view and window: a page drawn in another window imports the same slots there from the fds the app keeps, nothing assumes one window. The copy's end (`on_submitted_work_done`, waited for on a thread of its own that sleeps on a channel while nothing is copied) gives the slot back with `Release`.
- The measure read of 7.3 is where the slot is taken: the strip is read back from the page texture right after the copy (`read_page_texture_part`), only with `CRUNDI_MEASURE_PAGES=1`.
- `CRUNDI_TEST_GPU_FAIL` acts only with `CRUNDI_TEST_PORT` (the driver on), so it never acts in a person's client.

The table of 3.6, as each row was made to happen on the owner's PC (AMD Radeon, RADV RENOIR, Mesa 26.2.4; `hostproc.mjs`, on the headless GNOME Shell of 7.3, never his screen). Each row shows the four colours right after it.

| Row | Made by | Mode, and the reason the driver showed |
| --- | --- | --- |
| None (the check passes) | `CRUNDI_BROWSER_GPU=1` | gpu: "the check passed on AMD Radeon Graphics (RADV RENOIR) [1002:1636], radv Mesa 26.2.4-1ubuntu1~26.04.1, /dev/dri/renderD128"; the picture right after two resizes, a hide and show, a reload; nothing copied into a segment |
| 1: the check fails | `check` (a byte flipped in the app's comparison) | cpu: "the GPU check failed: the check's picture came back wrong at 33,0 …" |
| 2: a crash during the check | `crash` (the app aborts in the check) | the app ended, browser-gpu.json "trying"; the next start: cpu, "the last check did not finish (driver radv Mesa 26.2.4…, CEF 156.0.31…): the CPU path until one of them changes" |
| 3: CEF's texture not opened at a first frame | `open` | cpu: "CEF's texture could not be opened at a view's first frame (…): browsers are made without shared textures"; the browser made again at its address |
| 4: the app cannot import a slot | `import` | readback: "slots kept failing: the app could not take a slot: …", after one new set; the page not loaded again; the next host: cpu, "a host fell back to the readback earlier this run (…)" |
| 4: it stops working later | `late` (one copy refused at the tenth frame) | new slots, still gpu; the page not loaded again |
| 3.8: the app's device lost | `lost` (acted at the 10th and 20th frame) | re-imported from the kept fds with a Repaint, then readback: "the app's GPU device was lost twice within a minute"; the page not loaded again |
| 6: the host dies twice in GPU mode | `died` (the host aborts after 5 GPU frames) | two crash screens, Reload each time; the third host: cpu, "the browser host died twice within 10 minutes in GPU mode" |
| 5: `on_paint` in GPU mode | read in review | `on_paint` takes the CPU path unchanged in every mode |

Not tried: the NVIDIA (its driver is not loaded, only `i2c_nvidia_gpu`; nothing was loaded for it); a real device loss (sleep and wake, a GPU reset) and the host's own lost device (only acted for the app's); a Wayland session without Xwayland. The browser suites (`drawer,host,input,networks,browsers,cruscreen,unload,hostproc`) on the headless shell: GPU mode 292 passed, 12 failed, CPU mode 234 passed, 15 failed (the fallbacks run in GPU mode only). Every failure but one is one of the earlier rounds' (the drawer menu's press-through, the split drag and the width kept, the host page size and the real click, the Server tab's refused proxy, browsers' run-page, input's clipboard, which comes and goes, and Responsive's click, which passed alone). The one, hostproc's hidden page, was the test's (a tab let go after its unload grace); fixed, hostproc alone 120 and 65 passed. Found on the way, not of this step: the launcher's UI Mode button (`widgets/launch_button.rs`, `chat-drift` and `chat-blink`, while the window is active) redraws the workbench about 20 times a second on an idle screen, in both modes and with the drawer closed. Builds on the PC through `tools/pc-build.sh` at -j6, the 10G cap: the client twice, 106 s and 104 s, peaks 1977 and 2156 MB with 6.0 GB or more left; checks and tests 3 to 65 s, peaks up to 1784 MB; no out-of-memory kill. -j6 stays.
**Steps 5 and 6, written (24 Dec, Android developer 2): Windows on by default (D13), macOS off (O5); compiled by CI only.** The host's side is one module per system behind the same names (`slots/{linux,win,mac}.rs` as `sys` in `slots/mod.rs`: `Gpu`, `Slot`, `Imported`, `CefFrame`, `Fault`, `open`, `parse`, `send`), so `slots/mod.rs` and `views.rs` are one code for the three (each cfg read again on its own: Linux keeps its staging and its readback through the slots' device; Windows and macOS read back with gpu.rs's `Reader` as before). The files are `win.rs` and `mac.rs`, not the table's `windows.rs` and `macos.rs`; `directx_renderer.rs` and `metal_renderer.rs` needed nothing.
- **Windows**: the host's D3D11 device on the LUID the app names (`page_gpu`: `IDXGIDevice` → adapter → LUID), Chromium given `use-adapter-luid=<high>,<low>`; slots are `SHARED | SHARED_NTHANDLE` textures whose NT handles are duplicated into the app (`duplicate_into`; the app's pid is now in `Hello`, `serde(default)`) and travel in `SlotDesc::handle`; CEF's texture is opened (`OpenSharedResource1`) inside the callback and never kept (its handle is good for that callback only); every wait is an event query of 100 ms at most. The app opens a slot with `OpenSharedResource1` on the handle it was given (`PageSlotHandle` = `OwnedHandle`).
- **macOS**: slots are IOSurfaces the host makes, with a Metal texture on each. The app checks in `com.crundi.pages.<pid>.<random>` (`webview/mach.rs`, a thread of its own blocked in `mach_msg`), names it in `Hello` (`port`), and keeps only ports whose audit trailer says the running host's pid. The host sends `IOSurfaceCreateMachPort`'s right with the slot's key before `Ev::Slot` (`browser-link/mach.rs`). The app's import is `newTextureWithDescriptor:iosurface:plane:`, its copy a blit whose completed handler gives the slot back. The driver line has the system's version, so the check's crash guard starts again after a macOS update.
- **The default** (`gpu.rs` `DEFAULT_ON`): Windows on, behind the check of 3.6; macOS and Linux off. If CI's Windows sharing test fails, Windows goes off too (D13).
- **Checked on the PC**: `crundi-browser-link` and `gpui-pre-windows` (with its tests) for `x86_64-pc-windows-msvc`; `crundi-browser-link` and `gpui-pre-apple` (with their tests) for `aarch64-apple-darwin`; `crundi-browser-host` for both with `--features cef/dox` (cef-dll-sys's build script skipped: no CEF, no cmake), each shown to compile its system's file by an error put in and taken out. Not checkable here: `crundi-webview` for Windows or macOS (`ring` needs the target's C compiler). Nothing ran. The sharing tests of 7.1 are in CI's new step "Renderer tests" (`cargo test --workspace` does not reach `vendor/`): `gpui-pre-windows` on WARP, with a child process; `gpui-pre-apple` with a child process and the mach port, skipping only without a Metal device; `gpui-pre-wgpu`'s `page_texture` and `page_slots` on Linux.
- **What CI may show first**: on macOS, whether `bootstrap_check_in` of a made-up name works in CI's launchd session (both mach tests need it), and objc2's check of the `iosurface:` argument's encoding in debug builds.

**Director, 24 Dec.** 156.0.31 is accepted for D11. The runs of 7.3 need a display on the GPU and not the owner's screen: try `gnome-shell --headless --virtual-monitor 1920x1080@144` with its own `dbus-run-session`, `XDG_RUNTIME_DIR` and config folder (GNOME Shell 50 is on his PC), and the client on the Xwayland it starts. If that gives no DRI3, the owner is asked for a time when a window may stand on his screen. A page may move to another window while it runs (card 875a1d36bfcf117b, panels in their own window): the new window's renderer makes the texture again and asks for a whole frame, and nothing in steps 2 to 4 may take "the one window" for granted.

**Director, 24 Dec, on the numbers of 7.3.** Linux stays off by default: at the drawer's size it saves nothing and a key's frame comes 5.7 ms later. The owner is told that it saves about a third to a half of the processor at full size and may turn it on. Windows on, macOS off.

**Ownership.** `browser-host`, `browser-link`, `webview`, `desktop/{hosts,cru_frame,page_wake}.rs` and all of `vendor/gpui-pre-*` are PC builder 1's. `vendor/gpui/src/{platform,window}.rs`: he adds, in one block marked `(h)`, and tells the Native client developer before he starts step 2. `operations/{web,extras}.rs` and `desktop/{lib,browsers}.rs` belong to 4b's parts: if those are out, his few lines there are agreed first, or go in at the join. `cru_frame.rs` is touched by delivery 3 (Cru): step 2 comes after that part has joined, or leaves it for the join.

**The card's other todos.** Mini goes in delivery 1, and its todo with it. The idle check: 4 and 7.1. The Electron comparison and the budget test: dropped by the owner (23 Dec, O1).

## 7. Testing

### 7.1 What is tested where it runs

| Test | Where | Proves |
| --- | --- | --- |
| `browser-link`: messages both ways; bad sizes, strides and rectangles refused; the damage kept per slot and per half | unit, all systems | The bookkeeping |
| `gpui-pre-wgpu`: a rectangle written changes only that rectangle; a slot copied, read back; a dropped texture freed; unsupported layouts refused; `uncompressed()` | unit; those that need Vulkan skip without it, and the slot test skips when the driver has no dma-buf (CI's software Vulkan may not) | The texture, on the PC's AMD |
| `gpui-pre-windows`: the same, with a slot made in a **child process** | unit, on Direct3D's software device (WARP), so also in CI and the VM | Sharing between two processes on Windows |
| `gpui-pre-apple`: the same, with a child process and the mach port | unit; skips when the machine has no Metal device | The same on macOS, if CI's machines offer Metal |
| `test/desktop/{drawer,host,hostproc}.mjs`, `unload.mjs`, `browsers.mjs`, and `cru.mjs`'s live screen | PC, once in each mode (`CRUNDI_BROWSER_GPU=0` and `1`) | Every page as before, in both |
| New in `hostproc.mjs`: the picture is right (a page of known colours, read by `read_page_texture`), after a resize, a hide and show, a reload | PC, both modes | |
| New: **the fallback**. `CRUNDI_TEST_GPU_FAIL=check\|crash\|open\|import\|late\|lost\|died` makes the host or app fail at that point; the page must still show the right colours, unreloaded for `import`, `late` and `lost`, and the mode and reason are as in 3.6 | PC | The part nobody sees until it is needed |
| New: **still and hidden**. A still page for 3 s, then a page that moves but is hidden: `sent` does not move, `rendered("page")`, `("chat-frame")` and `("cru-frame")` do not move | PC, both modes | Rule 2 |

No test asks how fast anything is.

### 7.2 What can be proven, said plainly for the owner

- **Linux, your PC:** all of it, on the AMD graphics that draws your screen: pages, resizing, sleep and wake, the fallback. The NVIDIA is tried once; it works or it falls back, and we tell you which.
- **Windows:** GitHub builds it and tests that two processes can share a picture, with Windows' own software graphics. The virtual machine shows that the app runs and that pages appear, most likely by the fallback, because the machine has no graphics card we know of. **A Windows computer with a real graphics card is not tested by us.** If sharing fails there, the page still shows, the old way but quicker than today.
- **macOS:** GitHub builds it, and tests the sharing if its machines allow it. **Nobody has seen it draw a page**, so it is off until somebody tries it (O5).
- **Everybody**, also without a usable graphics card, gets the quicker ordinary path.

### 7.3 Before and after, on Linux only

One script, `tools/measure-pages.mjs`, not in any suite, run by PC builder 1 on the PC: before step 1, after step 3, after step 4. A release build is needed for it, so the Director is asked for each (`CRUNDI_JOINED=1`), or all three are taken from commits built in one go at the end.

- Pages, each at the drawer's size and at 1920x1080, from a local file: a long text page scrolled by the wheel, a canvas that repaints all of itself, a playing video, a small moving square on a still page, a page that shows a key as it is pressed.
- Numbers: from input to the frame that shows it (the page draws the event's number as blocks, the app reads them when it takes the frame), pages' frames shown per second, processor time of app, host and Chromium together per frame, bytes copied by the processor.
- Written to `perf/pages-<date>.md`. Not compared with Electron and not turned into limits.

**Written (24 Dec, Android developer 2):** `tools/measure-pages.mjs`, usage in its head. The key page's number is read by the client as it takes a frame (`crates/webview/src/measure.rs`, only with `CRUNDI_MEASURE_PAGES=1`, which the script sets); with the GPU path (step 4) the read moves to where the slot is taken. Tried on a debug client under Xvfb: every page at both sizes, every key seen. No numbers kept: there the app draws with lavapipe (software), most of the app's processor time, and the GPU mode needs a display on the GPU, so where the release runs happen is the Director's to say. It writes to `perf/` only with `MEASURE_PERF=1`, and only from a release client.

**Where the runs happen, tried (24 Dec, Android developer 2): it works.** `gnome-shell --headless --wayland --virtual-monitor 1920x1080@144` under its own `dbus-run-session`, with `XDG_RUNTIME_DIR`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME` and `XDG_CACHE_HOME` in a folder of its own, `GSETTINGS_BACKEND=memory`, and `env -i` around it so nothing of the owner's session leaks in. Its Xwayland (`:2` that time; the shell's log says which, "Using public X11 display") has DRI3 and Present, 1920x1080, and holds `/dev/dri/renderD128` only (never `card1`: no modeset, no DRM master). The client goes on it with `DISPLAY` and `XAUTHORITY=<its runtime dir>/.mutter-Xwaylandauth.*`. The owner's shell and his Xwayland `:0` were untouched; stopped by the shell's PID, everything it started went with it. One line to know: it says "Registering session with GDM", though GDM did not start it; nothing on the owner's session changed with it.

**What decides the default on Linux:** GPU mode is on if, against step 3, the canvas and the video cost clearly less processor time and the key page is not slower by more than one refresh of his 144 Hz screen (7 ms). If only the second fails, tell the Director: it is a choice between smoother pages and a slightly later key, and his to put to the owner.

**Measured (24 Dec, Android developer 2): the default stays off on Linux** (`native-v2/perf/pages-2026-12-24.md`). One release build of the joined tree f79b0d3a (client 565 s, peak 4214 MB, 5.9 GB left; host 39 s, peak 772 MB; -j6, no out-of-memory kill), GPU and CPU mode of the same binary, three runs each way alternating, the middle counts, on the headless GNOME Shell at 1920x1080@144. At 1920x1080 the rule is met (canvas 14.9 against 35.2 ms of processor a frame, video 24.5 against 36.6, nothing copied by the processor against 16.5 MB a frame). At the drawer's size it is not: canvas 14.9 against 15.9 (about equal), video 24.3 against 20.1 (21 % more on the GPU path). The key page: 10.6 against 4.9 ms at the median (5.7 ms later, inside 7 ms), 16.5 against 7.7 at the 95th (over it). So the first condition fails at the drawer's size, the default stays off, and the numbers go to the Director.

**Frames counted in both modes (25 Dec, Android developer 2, round 12).** In the Windows VM (round 11) a drawer tab's page was on screen in the GPU mode and its count of frames stayed 0. Read again: either path ends in `page::take`, then `client::painted`, then the owner's count (`engine::on_frame`, `frames::on_frame`), and the first-frame spinner, the idle stop, the browser tools and the suites all read that count. No path was found that draws without counting. What was added to tell next time: a frame that reaches no owner is logged once per view with why (`page::stray`: the host does not hold the view for the app, no owner, or its panel shows another view now); the drawer's tab state has `view` and `drawn` (the frames its page texture took) beside `frames`; `host.mjs` checks `frames >= drawn > 0` and names the path in use; `tools/win-check.mjs` prints both. On Linux with `CRUNDI_BROWSER_GPU=1` (Radeon, Xvfb): drawer and host 107 of 107, frames 6, drawn 6. "A page slot's copy did not end in 100 ms" (WARP): the slot is given back after the warning, at worst one torn frame and never a stall; the check's byte comparison passed in that run. The Windows answer waits for the next VM start.

**The Windows VM again (25 Dec, Android developer 2, round 13): not a count fault.** One start with CI's build of 2fbe0ad9 (`screens/redesign-8/windows/`): every step works but the drawer's page. It is drawn, its title in the tab, yet the client's own state for the tab stays as at its start for the 90 s: no title, still loading, 0 frames counted, 0 taken by the page texture, 0 imports, nothing lost or refused, the host up. The log has "[browser] view 1 hidden (no frames until shown)" and never "shown", and no line for a frame with no owner. In the GPU mode the host writes the page into the shared texture itself, so the window shows it whenever it draws; the title, the load's end, the frames and the view's "shown" all come through the client's pump, which did not run for them. So on Windows the host's messages for the drawer tab are not taken in: their wake (`webview::wake`, the desktop area's pump task in desktop `lib.rs`, GPUI's Windows dispatcher) is where to look, the native client developer's files this round. Not mended here: nothing points at a line, and those files are not mine this round.

**The Windows drawer fault traced (25 Dec, Android developer 2, round 14): no single line proven. Every weak hop is closed and counted, and the next start says which hop it is.** One host message, followed to the tab:

1. **The host.** CEF's callbacks (`views.rs`) put each message on a channel; one writer thread writes the link (`host.rs`). On Windows the link is two anonymous pipes (browser-link `proc.rs`): the host's stdin carries the commands, its stdout the events. Each side reads one pipe and writes the other, on separate handles, and the host writes nothing else to its stdout. So a pending read cannot hold up a write, either way. The slot copies wait 100 ms at most (`slots/win.rs` `finish`), and nothing in the host waits for the app.
2. **The reader thread** (webview `client.rs` `reader`). It handles the frames' messages itself, with short locks only, so it never blocks. The rest go to the inbox, then to `webview::wake`. `client::pump` used to drop, silently, a message for a view with no owner. Owners are set before the Open is sent, so that happens only for a view the app has closed.
3. **The wake.** `set_waker` was a `OnceLock`, and a wake made before it was set was lost. The desktop area sets it at init, before any host starts, and its channel keeps the wakes, so that was not this fault.
4. **The pump task** (desktop `lib.rs`). It waits for the channel or the next deadline, then a frame's rest (a background timer: a thread-pool timer on Windows). When `update_window` failed (the window borrowed at that moment, or the handle of a window that is gone), the task ran `windowless`, which never calls `webview::pump`. Then every host message waits, including the panel's "shown".
5. **GPUI's Windows dispatcher** (`vendor/gpui-windows` `dispatcher.rs`, `platform.rs`). One posted message wakes each batch of main-thread tasks (`wake_posted`). `run_foreground_task` drains them with a 10 ms budget and posts again. The queue picks by weighted chance, so no priority starves. None of this is tied to the window drawing, and it reads sound. One weakness, not changed (vendored GPUI): a `PostMessageW` that fails leaves `wake_posted` set, and the tasks then wait for the next message that runs them. It would show here as no pumps.
6. **The pages' own waker** (desktop `page_wake.rs`). It has its own channel, which keeps its wakes.

**Compared with the widget pages.** A widget page (`frame: true`) is made at once, in CEF's own profile. A drawer page waits for its network's profile (`ready`), but "client", this tab's network, is always ready. From there on both take the same path: reader, inbox, pump, owner.

**What does not fit: the picture and the log.** When the drawer's page view takes the panel, `set_shown` logs "shown" at once, and the tab strip is copied in the same `DrawerView::pump`. So a drawer drawn with the page's title while the log never says "shown" is not this process's drawer state as the driver read it. Two more facts point the same way:
- Round 13's taskbar shows two running Crundi buttons from the sign-in onwards, one of them before the check's console.
- The Quit step looked only for `crundi-v2` and `crundi-browser-host` processes.

The picture may be another program's window, or another window of this one.

**Changed (all small):**
- `hops.rs` (new): a waker that keeps a wake made before it is set and gives it when it is set, now used by both wakers.
- The pump task takes the host's messages even when its window cannot be reached. It counts that and logs the first time.
- A message for a view no one owns is counted, and logged once per view when the app never closed that view. A closed view's late messages are counted apart, as `late`.
- A count at each hop, in the driver's `browserHost.link`:
  - the host's messages made and written, and its longest single write (`Stats`: `events`, `written`, `writeMs`, defaulted fields);
  - the messages read and queued;
  - the wakes, and those made before the waker was set;
  - the pump task's runs: in its window, with no window, or with its window unreached;
  - the pumps, the messages taken, and those dropped;
  - per view: what was read and taken, the last of each, and when the first came.
- Log lines, one per view, for the host's first page message sent, the first message read, and the first taken.

**What the next start tells.** `tools/win-check.mjs` now records a timeline of every hop, every 5 s for the 90 s, then reads the tab again after the picture. Through the eye, in the desktop session, it also lists every visible window with its process, at the sign-in and at the drawer, and every Crundi-like process in any session. So one start shows where the tab's messages stop, if they stop:
- `host.events` above `host.written`: the host's pipe;
- `host.written` above `read`: the link;
- `queued` above `link.pumps`/`taken`: the wake or the pump;
- `task.unreached`: the window.

It also shows whose window the picture is.

On Linux, on this tree:
- `test -p crundi-webview`: 20 passed, the three new ones among them.
- `desktop.mjs ONLY=drawer,browsers,host` (CPU mode, the default): 134 passed, 1 failed. The failure is host's "the pin redraws the page, no bar" (the address bar redrew once). Round 13's whole desktop run failed it the same way before this change.
- `host` alone: 50 of 50.
- `drawer,host` with `CRUNDI_BROWSER_GPU=1` on lavapipe: 111 passed, the same one failed. In that run the pages fell back to the CPU path, so no shared textures were tried.

The hop log lines came in order for every view (host sent, read, taken), with nothing dropped.

**The Windows drawer fault found (25 Dec, Android developer 2, round 15): a slow first start, not a lost message.** One VM start with CI's build of 15d17299 (run 51733035198), the counters of round 14 in it:

- **Whose window.** An installed Crundi of the owner's runs in the VM (`C:\Users\agent\AppData\Local\Programs\crundi\crundi.exe`, its own window and its own server); that is the second Crundi button on round 13's taskbar. The check now tells our client apart by process id and path, takes every picture of our window by its handle (PrintWindow), and leaves the other alone. Our own window (pid 6360) showed our drawer: the page drawn, its title in the tab (`screens/redesign-8/windows/8-drawer.png`).
- **Where the messages were.** The 5 s timeline: nothing from the host for the first 70 s (read 0, the host still "starting"), then Mode and Ready at about 73 s, the page's Loading taken at 83 s, its console and DevTools answers at 89 s. Every hop carried what came: what the host wrote, the app read; what was read was queued, woken and taken; nothing dropped, the pump task always in its window. The 90 s ran out while the page was still loading. 25 s later (after the picture) the tab had its title, the load ended and 3 frames sent, 2 counted, 3 drawn.
- **So:** the browser host's first start in the VM takes about 75 s (WARP, no GPU, a build just copied there; Windows' first look at a new `libcef.dll` is the likely part, not proven, and the VM's settings are not ours to change). Rounds 11 and 13 read the same: the client's state "as at its start" was the host not up yet, and the picture came later. No fault in the hops, and nothing to mend in the pump task or the wake.
- **The check.** `win-check.mjs` now waits up to 240 s for the host to be up and times that apart from the page's load (90 s after it).

**The pin check (round 14's one failure).** It is the suite's order, not a second cause in the client. The pin draws no bar: the address follows only a new address, and a copy notifies only when it moved. A traced run (an `eprintln` at each address copy and follow, not kept) showed that after the drawer suite, the address first follows the host tab's page when the drawer opens, 8 s after the drawer suite's last follow and 0.7 s before the pin. The settle loop took one quiet 400 ms as settled, and on a busy machine the open's first draw can come after that, inside the pin's 600 ms. `host.mjs` now waits for that first draw since the tab was shown (or 3 s), then a quiet window. `drawer,host` on the client without the trace: 112 of 112.

**Panels in their own windows on Windows (redesign-8-windows.md 4.2).** In the same start, with real mouse input from the desktop session: out by the "…" row, its window titled "Test chat, Demo", pictured by its handle; moved by a real drag of its header (+160, +90: the driver's bounds moved the same); back by a real press on ×; out by a drag let go outside (the driver's pointer: our main window fills the screen); with one out, the PIN lock closed it at once and it came back after the PIN typed with real keys. Three misses were the script's: its press for typing fell on the model picker under the text line, the 90 s above, and the icon's drag had no free leaf to land on (the drag out had opened the window over the whole screen, -8,-4 1296x808, which the windows' owner may want to look at). All three are mended in the script. A second start for them was tried twice; both times the PC stayed under the 9 GB free that `pc-win.sh` waits for (other builders' servers), so the VM never started. The next start checks them.

**Idle: a blocking finding, not in this work's files.** The idle panel window was read after the lock, given 30 s to settle, and still drew about once in 1.5 s, the main window about twice a second, while the pump's last reasons stayed the same (so not the pump). On Linux, four probes with the check's steps one at a time:
- a terminal, a chat with a reply, the chat out in its window, the lock and the PIN, but no widget: nothing drawn for 7 to 9 s after each step;
- the same with the Task progress dock widget that `scripts/seed-widgets.mjs` puts in (as the check does): the main window draws every 1.5 to 2 s from sign-in on, with no pump and the browser host off. Each time, `workbench`, every `panel-frame`, `head`, `pane-body`, `panel-pane`, `nw:view` and `nw:body` render. With the chat out, its `panel-window`, its frame and `cru-spot` render too.

So a dock widget with a session source (`task-progress`: a badge, a text `{{task.now}}`, a bar and a live steps list) re-renders on its own about every 2 s, through the native widget runtime's timer (`native-widgets` `runtime.rs`: `schedule`, then `catch_up`, then `replan`), and that draws the whole workbench and every panel window. Not mended here: those files are the widget runtime's and the workbench's.

**The idle redraw found and mended (25 Dec, Android developer 2, round 16): not the timer, and not Task progress.** A traced build (an `eprintln` at every `bump` of the panels' state with its caller, at every widget event, and at every native view whose plan changed; not kept) with the seeded widgets, the probe's steps:

- **The runtime is quiet.** Task progress's view was worked out once after its load and never again: its session source has no chat (ended), so nothing in it has a next moment, and `schedule` set no timer. No plan of any native view changed after the start.
- **What fired every 2 s** was a widget event, "server data stats": the seeded Server dashboard (slot tab, in the Panels tab, not on the screen) is on the crundi stats source, which moves every 2 s. Its meta reads that data (`{{stats.cpu.pct|pct}}`), so each event read the widget's data again (`load_native_meta`) and, the data being new, called `bump`. That notifies the panels' state, which every widget pane's view and every widget head observe, so every pane, frame and head rendered, in the main window and in every panel window.
- **Mended** (`operations/src/panels.rs`, `load_native_meta`): the data is kept (and given to the widget's light copies, whose data the heads read first, so a shown meta follows), and the state is bumped only when the meta's words changed and a head may show them (`meta_shown`: the tab's own while the Panels tab shows, its chip's popover, a pane that picked it in the workbench or a window of its own, a dock in a live chat, an inline card). New values for a meta nobody shows, or one that reads the same, draw nothing.
- **Only its own pane, when a widget changes (1(b)).** A second probe put the Server dashboard in a pane beside Task progress, its stats and meta moving every 2 s. Before: each change drew both panes (`panel-frame`, `head`, `panel-pane`, `nw:view` and `nw:body` twice a change), because the changed meta still bumped the state every pane observes. Now the meta of a widget shown only by panes is told to those panes' heads alone (`Metas`, a `MetaMoved(id)` event that each `CellTitle` hears for its own widget), and the widget's change notifies only its own parts. GPUI still draws the views on the way from the window's root to what changed (`mark_view_dirty` marks every ancestor; patch (a) replays their clean cached children), so the workbench renders once a change with that pane's frame and head, while the other pane, its head and body, and every other window are replayed. Not drawing the ancestors at all would be a change in `vendor/gpui` (`Window::mark_view_dirty` and the replay), which is PC builder 1's; not changed. A meta shown in the Panels tab, a chip's popover, a dock or an inline card still bumps the state (those are drawn by the tab and the chats, which watch it).
- **The kinds that tick:** a countdown's leaf ticks at its own next second only while it runs and is seen (`Leaf::ticks`); words like "3 minutes ago" wake at their next change (`schedule`); a chart on a live source draws when its data comes. A live steps list's spinner turns while a step is current (24 frames a second, `T::ANIM_FPS`), on the web too (`crundi-native-widgets.js` 1896).
- **The idle check that holds it:** `test/operations/widgets-idle.mjs`, a suite of its own: the server's seeded widgets in the app's own frames, the Server dashboard's stats moving behind them, still for 3 s each: the main window; the Panels tab with a still widget; Task progress as a pane in a window of its own; docked in a chat; that chat in its own window. Each: no window draws and no view renders. And the Server dashboard as a pane, moving: at most one frame, one head, one pane and one view a change.

## 8. Done when

1. The probe's result is in this file, with go or no-go.
2. Pages in the drawer, chats, panels and Cru's screen draw from their page texture in both modes, on Linux; every browser suite passes in both.
3. Every row of the table in 3.6 but one has been seen to happen, on the PC, by the fallback test. The one: Chromium giving up its GPU by itself, which is read in review.
4. A still page and a hidden page: no frames sent, nothing drawn, read in review and held by the counters.
5. CI builds and passes on Linux, Windows and macOS, with the Windows sharing test **run**, not skipped.
6. The Windows VM: the app starts, a page shows, its mode and reason are in the handoff.
7. The before and after numbers are in `perf/`, with the default they led to.
8. No feature of the browser lost: marks, screenshots, DevTools, downloads, passwords, touch and device sizes, crash and reload, live widgets. `docs/build/features-that-stay.md` is the list.
9. The probe is gone or a test; `Mode::Texture`, `Ev::Texture` and `AppTextures` are gone.

## 9. Risks, and what to do

| Risk | Then |
| --- | --- |
| Chromium on X11 under GNOME's Wayland (`ozone-platform=x11`) draws on another GPU, or its DevTools window looks different | The probe tries `wayland` too and keeps the one that works. CEF 3953 reports trouble with GDK there, so X11 comes first |
| AMD hands over compressed frames with several planes | The host imports them with all their planes; the slot is uncompressed. If RADV refuses, the check in 3.6 falls back. The probe tells |
| wgpu treats an imported texture's content as empty at its first use | The barriers of 3.3; uncompressed slots only, for which drivers move nothing (zui's note) |
| `external_message_pump` makes a page stall | The way back in section 4 |
| Upstream GPUI gets something of the kind | Nothing there now (Zed PR 60573 was closed unmerged). Patch (h) is one new file and marked blocks, so it can be taken out |
| CEF later lets a texture be held (4357, 4358) | The host's copy goes, and the slots with it. Nothing else changes |

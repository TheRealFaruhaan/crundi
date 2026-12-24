# gpui-pre-apple 0.3.12, patched for native-v2

This is the published `gpui-pre-apple` 0.3.12 (crates.io; Zed's `gpui_apple` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h), and (k) below.

## (h) The page texture

Marked `crundi patch (h)`, in `src/metal_atlas.rs`: the `PlatformAtlas` page methods, `MetalAtlas::encode_page_writes`, `PageWrite`, the `MetalAtlasTextures` fields `page_writes`, `page_generations`, `next_page_generation` and `readback_queue`, `push_page_texture` and `page`; in `src/metal_renderer.rs` the call to `encode_page_writes` before a frame's render pass. What it is: `vendor/gpui/PATCH.md` (h).

The GPU path (step 6, macOS), also in `src/metal_atlas.rs` and marked the same way: `page_gpu` (the device's registry id, its name and the system's version, so the check's crash guard starts again after a macOS update), `import_page_slot` (a Metal texture on the slot's IOSurface, `newTextureWithDescriptor:iosurface:plane:` through `msg_send!` with an `IOSurface` type of its own encoded as the runtime names it, since `objc2-metal`'s typed method needs its `objc2-io-surface` feature; a surface smaller than the slot said, or of another pixel format, is refused), `drop_page_slot`, `page_slot_live`, `copy_page_slot` (a blit on the atlas's own queue, after the page texture's waiting writes, its completed handler calling `done`, and waited for up to 100 ms so the next frame's draw sees it), `new_page_texture_as` (an RGBA page texture for an RGBA slot; `write_page_texture` writes in the texture's own order and `read_page_texture` always hands back BGRA), the `slots` and `next_slot` fields, `PageSlotTexture`, and the IOSurface functions it asks. All of it on macOS only (iOS keeps the defaults). The Metal renderer never clears its atlas for a lost device, so nothing clears the slots either. The test `page_slots::a_slot_made_in_another_process_is_imported_and_copied` runs the test binary again as a child (`page_slot_child`, ignored, picked by name with `CRUNDI_SLOT_SERVICE`) that makes a BGRA IOSurface with a known pattern and sends its mach port to a bootstrap service the parent checked in; the parent checks the sender's pid (the audit trailer), imports it, copies all of it and a rectangle, reads back and compares, and checks the refusals (a bigger size, another byte order, a rectangle past the slot, a BGRA slot into an RGBA texture). `an_rgba_page_texture_takes_and_gives_bgra` checks the byte orders. Both skip, with a line, only on a machine with no Metal device.

## (k) Dashes as the web's

Marked `crundi patch (k)`, in `src/shaders.metal`: a dashed border's dash is 3 times its width and its gap 2 (was 2 and 1), as Chrome draws `border: 1px dashed` (3 on, 2 off). At 1 px the old pattern read as a fine dotted line beside the web's dashes: the rail's "+", an empty pane, the drop outlines. Nothing else in the shader moves.

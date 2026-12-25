# gpui-pre-wgpu 0.3.12, patched for native-v2

This is the published `gpui-pre-wgpu` 0.3.12 (crates.io; Zed's `gpui_wgpu` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`, and `benches/` with its `[[bench]]` table. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h), and (k) and (l) below.

## (h) The page texture

Marked `crundi patch (h)`, in `src/wgpu_atlas.rs`: the `PlatformAtlas` page methods, `WgpuAtlasTextures::push_page_texture` and `page`, `with_gpu_of`, the `slots` and `gpu` fields (set in `from_context`, cleared and asked again in `handle_device_lost`), and `is_rgba`. What it is: `vendor/gpui/PATCH.md` (h).

The GPU path (step 4, Linux): the new file `src/page_slots.rs` (the imported slots, the copy into a page texture with the queue-family transfers, a thread that waits for each copy's submission and calls its `done`, and `identity`: the render node, driver and importable BGRA modifiers of the device), its `mod` in `src/gpui_wgpu.rs`; in `src/wgpu_context.rs` `create_device` asks for `VULKAN_EXTERNAL_MEMORY_DMA_BUF` when the adapter has it; in `Cargo.toml` `ash` and `libc` on Linux and the `[[test]] page_slots`. `tests/page_slots.rs` makes a slot as the host does (its own Vulkan device on the atlas's render node, exported as a dma-buf), imports it tiled and linear, copies all of it and a rectangle, reads it back, and checks that a layout the device cannot take and a stride past the buffer are refused; it skips without Vulkan or dma-buf.

## (k) Dashes as the web's

Marked `crundi patch (k)`, in `src/shaders.wgsl`: a dashed border's dash is 3 times its width and its gap 2 (was 2 and 1), as Chrome draws `border: 1px dashed` (3 on, 2 off). At 1 px the old pattern read as a fine dotted line beside the web's dashes: the rail's "+", an empty pane, the drop outlines. Nothing else in the shader moves.

## (l) Icons as heavy as the text

Marked `crundi patch (l)`, in `src/wgpu_renderer.rs` `RenderingParams::new`: the grayscale enhanced contrast defaults to 0.25 (was 1.0). In an opaque window text is drawn subpixel, so the mono sprites that take the grayscale value are the icons (`Window::paint_svg`): at 1.0 a light icon on a dark ground carried about a third more ink than the web's of the same stroke and colour (measured on the Kanban bar's and the tabs' icons at 1440). At 0.25 the "+" has the web's weight and the other icons 14 to 25% more; 0 would bring those closer but makes the "+" 15% thinner than the web's, and an icon is never thinner than the web's (the Director's ruling, round 11). `ZED_FONTS_GRAYSCALE_ENHANCED_CONTRAST` still sets it. Windows takes its values from DirectWrite and macOS has no such boost: not changed there.

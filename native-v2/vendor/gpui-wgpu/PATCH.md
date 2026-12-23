# gpui-pre-wgpu 0.3.12, patched for native-v2

This is the published `gpui-pre-wgpu` 0.3.12 (crates.io; Zed's `gpui_wgpu` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`, and `benches/` with its `[[bench]]` table. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h).

## (h) The page texture

Marked `crundi patch (h)`, in `src/wgpu_atlas.rs`: the `PlatformAtlas` page methods, `WgpuAtlasTextures::push_page_texture` and `page`, `with_gpu_of`, the `slots` and `gpu` fields (set in `from_context`, cleared and asked again in `handle_device_lost`), and `is_rgba`. What it is: `vendor/gpui/PATCH.md` (h).

The GPU path (step 4, Linux): the new file `src/page_slots.rs` (the imported slots, the copy into a page texture with the queue-family transfers, a thread that waits for each copy's submission and calls its `done`, and `identity`: the render node, driver and importable BGRA modifiers of the device), its `mod` in `src/gpui_wgpu.rs`; in `src/wgpu_context.rs` `create_device` asks for `VULKAN_EXTERNAL_MEMORY_DMA_BUF` when the adapter has it; in `Cargo.toml` `ash` and `libc` on Linux and the `[[test]] page_slots`. `tests/page_slots.rs` makes a slot as the host does (its own Vulkan device on the atlas's render node, exported as a dma-buf), imports it tiled and linear, copies all of it and a rectangle, reads it back, and checks that a layout the device cannot take and a stride past the buffer are refused; it skips without Vulkan or dma-buf.

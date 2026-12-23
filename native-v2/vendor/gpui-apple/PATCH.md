# gpui-pre-apple 0.3.12, patched for native-v2

This is the published `gpui-pre-apple` 0.3.12 (crates.io; Zed's `gpui_apple` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h).

## (h) The page texture

Marked `crundi patch (h)`, in `src/metal_atlas.rs`: the `PlatformAtlas` page methods, `MetalAtlas::encode_page_writes`, `PageWrite`, the `MetalAtlasTextures` fields `page_writes`, `page_generations`, `next_page_generation` and `readback_queue`, `push_page_texture` and `page`; in `src/metal_renderer.rs` the call to `encode_page_writes` before a frame's render pass. What it is: `vendor/gpui/PATCH.md` (h).

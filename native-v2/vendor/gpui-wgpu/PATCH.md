# gpui-pre-wgpu 0.3.12, patched for native-v2

This is the published `gpui-pre-wgpu` 0.3.12 (crates.io; Zed's `gpui_wgpu` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`, and `benches/` with its `[[bench]]` table. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h).

## (h) The page texture

Marked `crundi patch (h)`, in `src/wgpu_atlas.rs`: the `PlatformAtlas` page methods, `WgpuAtlasTextures::push_page_texture` and `page`, and `is_rgba`. What it is: `vendor/gpui/PATCH.md` (h).

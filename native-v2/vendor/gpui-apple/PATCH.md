# gpui-pre-apple 0.3.12, patched for native-v2

This is the published `gpui-pre-apple` 0.3.12 (crates.io; Zed's `gpui_apple` at
d2a4fb6). It is wired in by `[patch.crates-io]` in `native-v2/Cargo.toml`.
To go back to the published crate, delete that line and this folder.
Cargo.lock then gets the registry source and checksum back.

Trimmed from the published crate: `Cargo.lock`, `Cargo.toml.orig` and
`.cargo-ok`. Everything else is byte for byte the published crate,
except what `vendor/gpui/PATCH.md` lists under (h).

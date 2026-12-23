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

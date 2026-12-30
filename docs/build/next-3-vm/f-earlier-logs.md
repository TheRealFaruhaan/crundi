# F: the faults the earlier VM logs show (29 Dec)

There is no old build for these two: the lines below are from the Reviewer's round 7 in the Windows VM,
29 Dec, on `f67be555` (`docs/build/next-2-review/vm.md`, "The run, 29 Dec", rows 8 and the note under the
table; the logs were `/tmp/next-2-vm/app.log` on the PC, not kept). F's before run (`f-wincheck-before.md`)
died at its start on the stack and the shaders, so it proves only those: it never reached a panel window or
the rail.

## Hover: a report to a window that is gone

Row 8, the final build of that round:

    window not found 1 (handling hover status change for window WindowId(2v5): window not found,
    right after the panel window was closed by a real × press, then Invalid window handle. (0x80070578) twice)

The cause, as the Reviewer found it: `WindowsWindow::drop` took the visibility, activation and input
callbacks but not `hovered_status_change`, and the `WM_MOUSELEAVE` after the close called it
(`vendor/gpui-windows/src/events.rs`, the hover handler). After F (`f-wincheck-after.md`): 0 "window not found".
Unit test: `a_window_let_go_holds_no_callback` (every callback set, only `let_go` clears them).

## Icons: the rail's » blank in a debug exe

The note under that table:

    in the VM the rail's "Show project names" button (narrow rail) has no icon, and every frame logs
    could not find asset at path "icons/chevrons-right.svg" (185 lines)

It is the one icon the client takes from `gpui-kit-assets`, whose `RustEmbed` reads its files from the build
machine's cargo registry in a debug build. Picture: `docs/build/next-2-review/vm-29dec/rail-foot-blank.jpg`.
After F (`crates/app/Cargo.toml`: `rust-embed` with `debug-embed` for Windows): 0 "could not find asset"
(`f-wincheck-after.md`).

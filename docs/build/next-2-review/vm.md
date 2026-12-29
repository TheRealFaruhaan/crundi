# Phase 2: the one VM run (E, F, G)

Run this **once, on the final build**, not before. Rules (`docs/build/next-runs.md`): only at a free moment (no build
or heavy test running, nobody waiting for `/tmp/crundi-build.lock`, at least 8 GB available); the VM holds the build
lock while it is up (`tools/pc-win.sh` takes it); `docker stop win11` straight after, also on a failure. The VM is a
limited machine: nothing here is timed or judged for speed.

What exists and is used here: `native-v2/tools/build-windows.sh` (the cross-build), `native-v2/tools/pc-win.sh` (boots
the VM, holds the lock, runs one command, always stops the VM), `native-v2/tools/win-check.mjs` (the scripted check:
copy, start, sign in, chat, terminal, panel windows, Ctrl and Shift held, PIN lock, quit), `native-v2/tools/stub-server.sh` (the
server: a fresh bare test server on this PC, never the owner's). The VM reaches the PC's server through `ssh -R` on
`127.0.0.1:2222` (user `agent`, key `~/.ssh/id_ed25519`), as `win-check.mjs` does. Ports: 4750-4759 only.

All commands are on the PC, from the final tree's `native-v2/` unless marked "in the VM".

## A. Before the VM (on the PC)

1. The tree is the final one.
   ```
   cd <the final tree>/native-v2
   git log -1 --format='%H %s'
   ```
   Pass: the commit the Director named. Else stop and say so.

2. The shared build folder and the disk (next-runs.md).
   ```
   du -sh ~/.cache/crundi-native-target; df -h ~; free -g
   ```
   Pass: folder under 120 GB, over 60 GB free, at least 8 GB available. Else trim as next-runs.md says, under the lock.

3. The two Windows clients: the final one in `.bin/windows/` and the one **before G** in `.bin/windows-before/` (the
   same tree with only G's hunk taken out of `vendor/gpui-windows/src/events.rs`: the modifiers' report sent from
   inside `WM_ACTIVATE`, as upstream; F38). The Apps builder left both in its own tree,
   `/home/farhan/crundi-work/crundi@9ab3b24fa95bf5ef/native-v2/.bin/` (both `FROM`s say commit `2997e69b`, 29 Dec
   10:32 and 10:38). If the final tree is another one, copy the one before G into it first (`.bin/` is not in git):
   ```
   [ -d .bin/windows-before ] || cp -r /home/farhan/crundi-work/crundi@9ab3b24fa95bf5ef/native-v2/.bin/windows-before .bin/
   ```
   Then check them:
   ```
   cat .bin/windows/FROM .bin/windows-before/FROM; file .bin/windows/crundi-v2.exe .bin/windows-before/crundi-v2.exe
   grep -c 'heard.rs' .bin/windows-before/crundi-v2.exe
   git diff --stat -- vendor/gpui-windows
   ```
   Pass: `.bin/windows-before/FROM` has a second line starting `before G:`; `file` says PE32+ executable, x86-64 for
   both; `grep -c` prints a number above 0 (the build before G has the driver's `heard` listener, so step 7a reads the
   same thing as step 7); `git diff` prints nothing (the hunk is back). The final client must come from this tree at
   its commit: if `.bin/windows/FROM` does not name this tree and the commit of step 1 (the Apps builder's says
   `2997e69b`, so it will not), build it again (through `pc-build.sh`: the lock, the cap, the shared
   `CARGO_TARGET_DIR`; the exe is copied out while the lock is held):
   ```
   CRUNDI_BUILD_JOBS=4 tools/build-windows.sh; echo "exit $?"
   cat .bin/windows/FROM
   ```
   Pass: `exit 0`; the line before it `the Windows client: <tree>/native-v2/.bin/windows/crundi-v2.exe`; `FROM` names
   this tree and step 1's commit. A line in `~/.cache/crundi-native-logs/builds.tsv`. (The one before G is kept as it is: only G's hunk differs, and the
   Director decides whether it must be made again; how: take the hunk out by hand, then
   `WIN_OUT=.bin/windows-before WIN_NOTE="before G: ..." tools/build-windows.sh`, put the hunk back, and check
   `git diff` is clean.)

4. Build the test exe of `gpui-pre-windows` (the vendored crate, `vendor/gpui-windows`, lib name `gpui_windows`;
   G's unit tests are `crundi_tests` in `src/events.rs`). Built, not run: it runs only on Windows (step 15). It is
   copied out of the shared folder while the build still holds the lock (`CRUNDI_AFTER`: another tree's build cannot
   replace it in between, F45):
   ```
   CRUNDI_AFTER='cp -f "$(ls -t $HOME/.cache/crundi-native-target/x86_64-pc-windows-msvc/debug/build/gpui-pre-windows/*/out/gpui_windows-*.exe | head -1)" .bin/windows/gpui_windows-test.exe' \
     CRUNDI_BUILD_JOBS=4 tools/build-windows.sh test -p gpui-pre-windows --no-run > /tmp/next-2-gtest-build.txt 2>&1; echo "exit $?"
   grep 'Executable unittests' /tmp/next-2-gtest-build.txt; ls -la .bin/windows/gpui_windows-test.exe
   ```
   Pass: `exit 0`, cargo's line `Executable unittests src/gpui_windows.rs (.../build/gpui-pre-windows/<hash>/out/
   gpui_windows-<hash>.exe)` in the output (the tree's build.sh puts it there, not in `deps/`), and the copy there.
   (The Apps builder left one built from this tree, round 3; this step makes it again from the final tree.)

5. The PC's ports are free.
   ```
   ss -ltn | grep -E ':475[0-9]\b'
   ```
   Pass: no output.

## B. The VM up (one start)

6. Start the VM and keep it up while the steps below run; it stops by itself after at most 90 minutes (steps 7a and 7
   may take 20 minutes each, D is by hand), or when the file `/tmp/next-2-vm.done` appears. Run in its own terminal:
   ```
   rm -f /tmp/next-2-vm.up /tmp/next-2-vm.done
   tools/pc-win.sh bash -c 'touch /tmp/next-2-vm.up; for i in $(seq 1080); do [ -e /tmp/next-2-vm.done ] && break; sleep 5; done'
   ```
   Pass: `/tmp/next-2-vm.up` appears (pc-win.sh has the lock, at least 9000 MB, and ssh answered). Fail: it prints
   `not enough memory: the VM was not started` (exit 4), `the VM is already running: someone else's, left alone`
   (exit 5: stop here, do not touch it, and skip step 17's `docker stop`: that VM is not ours), or `no ssh from the VM
   after 10 minutes` (exit 7). On exit 4 or 7 go to step 17 (pc-win.sh has already stopped what it started).

   In the other terminal, the ssh helper for the steps below (the options `win-check.mjs` uses):
   ```
   SSHO="-i $HOME/.ssh/id_ed25519 -o BatchMode=yes -o UserKnownHostsFile=/tmp/next-2-vm-known_hosts -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
   vm() { ssh -p 2222 $SSHO agent@127.0.0.1 "$1"; }
   vm '$env:USERPROFILE'
   ```
   Pass: `C:\Users\agent` (as in `screens/redesign-8/windows/README.md`).

## C. The scripted check: copy, start, sign in, chat, panel windows, Ctrl and Shift held, quit

7a. First G's step alone on the build **before G** (F38: the check that fails before the fix). Same ports; only the
   steps G needs run (start, sign in, a chat, G, quit; the others say `skipped (WIN_G_ONLY)`):
   ```
   WIN_G_ONLY=1 WIN_SERVER_PORT=4750 WIN_DRIVER_PORT=4751 WIN_PAGE_PORT=4752 dbus-run-session -- node tools/win-check.mjs .bin/windows-before /tmp/next-2-vm-before
   ```
   Pass (it must FAIL there): it exits 1; `/tmp/next-2-vm-before/report.md` says `Build: .bin/windows-before (FROM:
   ...; before G: ...) (WIN_G_ONLY)`, and the G line is **FAILS** with `NOT held (the bug: the report was lost)` for
   the panel window or `STILL HELD (the bug)` for the main window, for Ctrl or Shift. The skipped steps show as
   **works** with `skipped (WIN_G_ONLY)`: that is how they are written, not a pass. The start, sign-in and chat lines
   must say works, and the G line must not fail for another reason (`held by Windows' input, not heard in the main
   window`: the eye's key did not reach the client; `the panel window did not open`): else the G line proves nothing,
   say so. If it says **works** on this build, the check does not tell the fix apart: say so, it is a finding.
   Then the ports are free again for step 7: `ss -ltn | grep -E ':475[0-9]\b'` prints nothing.

7. Run `win-check.mjs` against the cross-built folder, on ports 4750 (stub server), 4751 (driver), 4752 (page):
   ```
   WIN_SERVER_PORT=4750 WIN_DRIVER_PORT=4751 WIN_PAGE_PORT=4752 dbus-run-session -- node tools/win-check.mjs .bin/windows /tmp/next-2-vm
   ```
   It starts `tools/stub-server.sh 4750` on the PC (a fresh bare server, invented data, a password and TOTP it sets up
   itself), the ssh link (`-R` 4750 and 4752 into the VM, `-L` 4751 back), copies the folder to
   `%USERPROFILE%\crundi-wincheck\app`, starts the client in the desktop session (scheduled task `crundi-wincheck`),
   and at the end removes the folder and both tasks, stops the stub server by its PID. It stops itself after 20 minutes.

   Read `/tmp/next-2-vm/report.md`. Pass, step by step (each line must say **works**):
   - `the app starts and shows the sign-in page` (copy and start).
   - `it signs in to the stub server`: `signed in, the project open, online`.
   - `a chat with text, typed with real keys`: `sent by real keys`, and an `assistant` row.
   - `a panel in its own window`: no `FAILS:` in it; `its window <hwnd> "<pane>, Demo" <x>,<y> <w>x<h>`: the rect wholly
     on the screen and smaller than it (round 15's fault was `-8,-4 1296x808`, the whole screen). Also look at the
     panel window after the drag let go at -30:
     ```
     grep ', Demo"' /tmp/next-2-vm/windows-panel-drag.txt /tmp/next-2-vm/windows-panel-out.txt
     ```
     Pass: each rect `l,t,r,b` inside the screen and not the screen's size (E/F/round 16's `panel_windows::fit`).
   - `Ctrl held as a panel window comes and goes is let go after (next-2.md G)`: read by each window's
     modifiers-changed listener (the driver's `heard`: a count and the last report), not `held`. For `ctrl` and then
     `shift`: `the panel window in front with <key> held: its listener heard <n> report(s), the last <key> held`;
     `<key> let go there (eye: done...): it heard <n>, let go`; `the panel window closed: the main window (active true)
     heard <n> more, the last <key> let go`. Fail: `NOT held (the bug: the report was lost)` or `STILL HELD (the bug)`;
     also `held by Windows' input, not heard in the main window` (the eye, not G: say so). It must be the opposite of
     step 7a's (works here, FAILS there). Both keys are let go at the end of the step whatever happened inside it
     (`letgo all`, F45), and again in the check's clean-up if the whole check is stopped meanwhile by its 20-minute
     limit or a signal (Ctrl+C): its output then says `Ctrl and Shift let go: ...` (F59).
   - `the PIN lock on and off`: `off by real keys` (also shows Ctrl was let go after the G step).
   - `quitting ends every process`: `none left`.
   - `the VM left as it was`: `folder gone: true; tasks: gone`.

   Expected fail, not a finding: `a page in the browser drawer` (this build has no `crundi-browser-host.exe`,
   next-2.md G; it waits 240 s for it). If the report ends with `the check took over 20 minutes: stopped` before the G
   step, the G step was not run: say so, it is not a pass.

8. The log, for G's two parts.
   ```
   grep -ci 'window not found' /tmp/next-2-vm/app.log
   grep -c 'RefCell already borrowed' /tmp/next-2-vm/app.log
   tail -1 /tmp/next-2-vm/app.log
   ```
   Pass: `0` "window not found" (round 15 had two for a closed panel window; F39: a window closed inside its own
   callback no longer gets the callback back, so a close by × counts too); the last line `exit 0`. The
   "already borrowed" count is reported, not failed on (input during the driver's commands is still lost: README
   "Not mended").

## D. By hand: held Ctrl and held Shift with a panel window coming to the front

The scripted check reads what each window's listener heard, for Ctrl and Shift, but presses no shortcut and makes no
Shift-click. These steps do, with real keys and mouse in the VM's desktop,
through the VM's web viewer on the PC (`pc-win.sh`: port 8006; open `http://127.0.0.1:8006` in a browser on the PC
(the exact URL is not found in repo: check)). A browser may keep some Ctrl keys for itself (Ctrl+W, Ctrl+T): use only
the keys below. Another Crundi runs in the VM (the owner's, `C:\Users\agent\AppData\Local\Programs\crundi\crundi.exe`):
never touch it.

9. A second fresh stub server and its sign-in, on 4753 (step 7's is gone). If step 7a or 7 was stopped before its
   end (`the check took over 20 minutes: stopped`, or Ctrl+C), its clean-up let go of Ctrl and Shift (F59); only if
   its output has no `Ctrl and Shift let go: ...` line, press and release Ctrl, then Shift, once each in the viewer first.
   ```
   tools/stub-server.sh 4753 > /tmp/next-2-stub.log 2>&1 &
   until curl -sf http://127.0.0.1:4753/api/auth/methods; do sleep 1; done; echo
   curl -s -X POST -H 'Content-Type: application/json' -d '{"method":"password","password":"g-by-hand-29dec"}' http://127.0.0.1:4753/api/auth/setup
   ```
   Pass: the first answer has `"setupRequired":true`; the second gives `token` and `totpSecret`. Then the project:
   ```
   curl -s -X POST -H 'Content-Type: application/json' -H 'Authorization: Bearer <token>' -d '{"alias":"demo","name":"Demo","path":"/tmp/crundi-devtest-4753/proj","create":true}' http://127.0.0.1:4753/api/projects
   ```

10. The link and the client in the VM (the same folder layout and task as `win-check.mjs`, its own names).
    ```
    ssh -p 2222 $SSHO -N -o ExitOnForwardFailure=yes -R 127.0.0.1:4753:127.0.0.1:4753 agent@127.0.0.1 & echo $! > /tmp/next-2-link.pid
    vm "New-Item -ItemType Directory -Force 'C:\Users\agent\crundi-gcheck\app','C:\Users\agent\crundi-gcheck\config','C:\Users\agent\crundi-gcheck\appdata','C:\Users\agent\crundi-gcheck\localappdata','C:\Users\agent\crundi-gcheck\cef' | Out-Null"
    printf '@echo off\r\nset CRUNDI_CONFIG_DIR=C:\\Users\\agent\\crundi-gcheck\\config\r\nset CRUNDI_CEF_CACHE=C:\\Users\\agent\\crundi-gcheck\\cef\r\nset APPDATA=C:\\Users\\agent\\crundi-gcheck\\appdata\r\nset LOCALAPPDATA=C:\\Users\\agent\\crundi-gcheck\\localappdata\r\ncd /d C:\\Users\\agent\\crundi-gcheck\\app\r\ncrundi-v2.exe > C:\\Users\\agent\\crundi-gcheck\\app.log 2>&1\r\necho exit %%ERRORLEVEL%% >> C:\\Users\\agent\\crundi-gcheck\\app.log\r\n' > /tmp/next-2-run.cmd
    scp -P 2222 $SSHO -q .bin/windows/crundi-v2.exe agent@127.0.0.1:crundi-gcheck/app/
    scp -P 2222 $SSHO -q /tmp/next-2-run.cmd agent@127.0.0.1:crundi-gcheck/run.cmd
    vm "schtasks /create /tn crundi-gcheck /tr 'C:\Users\agent\crundi-gcheck\run.cmd' /sc once /st 23:59 /it /f"
    vm "schtasks /run /tn crundi-gcheck"
    ```
    Pass: our client's window shows the sign-in page in the viewer.

11. Sign in, in the VM: server `http://127.0.0.1:4753`, the password `g-by-hand-29dec`, and the code from
    ```
    cd .. && node -e "import('./src/auth-password.js').then((m) => console.log(m.totpNow('<totpSecret>')))"; cd native-v2
    ```
    Pass: signed in, the project Demo open. Type `alpha beta gamma` in a chat's composer with the keyboard: Pass: the
    words appear as typed.

12. Held Ctrl while a panel window comes to the front, then a shortcut.
    1. In the Workbench, open a chat pane's "…" menu. Press and hold Ctrl. Still holding it, click "Open in its own
       window". Pass: the panel window opens in front, the size of the pane, wholly on the screen (not the whole
       screen).
    2. Still holding Ctrl, click into the panel window's composer (type a few words first if it is empty: release
       Ctrl, type `one two three`, hold Ctrl again) and press A. Pass: all its text is selected (Ctrl+A acts).
    3. Release Ctrl. Type `x`. Pass: the selection is replaced by a lowercase `x` (Ctrl is not stuck: no second
       select-all, no shortcut).
    4. Hold Ctrl, close the panel window by its × (the main window comes to the front with Ctrl held). Release Ctrl.
       Click into the main composer, type `y`. Pass: `y` is typed. Then Ctrl+A: Pass: all selected. Release, type `z`:
       Pass: replaced by `z`.

13. Held Shift while a panel window comes to the front, then click-extend.
    1. Put the pane out again ("…", "Open in its own window"); type `one two three four` in its composer. Click the
       main window so it is in front.
    2. Press and hold Shift. Still holding it, click the panel window's header (it comes to the front). Still holding
       Shift: click before `one`, then Shift is still down, click after `three`. Pass: `one two three` is selected
       (the selection extends from the caret to the click).
    3. Release Shift. Click after `four`. Pass: a caret only, no selection (Shift is not stuck). Type `a`. Pass: a
       lowercase `a`.
    4. Hold Shift, close the panel window by its ×, release Shift. In the main composer click once at its start and
       once at its end, then type `b`. Pass: no selection after the second click, a lowercase `b`.

14. Quit cleanly, and leave the VM as it was.
    Quit the client from its tray icon's menu in the VM: the last item, `Quit` (`crates/desktop/src/tray.rs:69`).
    Then:
    ```
    vm "Get-Process crundi-v2 -ErrorAction SilentlyContinue | Where-Object { \$_.Path -like 'C:\Users\agent\crundi-gcheck\*' } | ForEach-Object { \$_.Id }; exit 0"
    vm "Get-Content 'C:\Users\agent\crundi-gcheck\app.log' -Tail 3"
    ```
    Pass: no process id printed within 30 s; the log ends `exit 0`. Copy the log back and look for G's line:
    ```
    scp -P 2222 $SSHO -q agent@127.0.0.1:crundi-gcheck/app.log /tmp/next-2-vm/app-by-hand.log
    grep -ci 'window not found' /tmp/next-2-vm/app-by-hand.log
    ```
    Pass: `0`. If a process was left: stop it by that id only (`vm "Stop-Process -Id <id> -Force"`), and say so.

## E. The test exe of gpui-pre-windows, in the VM

15. Copy and run it (sshd's own session is enough: CI runs these tests on a runner without a desktop; WARP is
    Direct3D's software device).
    ```
    scp -P 2222 $SSHO -q .bin/windows/gpui_windows-test.exe agent@127.0.0.1:crundi-gcheck/
    vm "& 'C:\Users\agent\crundi-gcheck\gpui_windows-test.exe' crundi_tests; exit \$LASTEXITCODE"
    vm "& 'C:\Users\agent\crundi-gcheck\gpui_windows-test.exe'; exit \$LASTEXITCODE"
    ```
    Pass, first run: `test crundi_tests::the_modifiers_report_goes_to_the_input_callback_and_keeps_it ... ok`,
    `test crundi_tests::a_window_closed_inside_its_callback_does_not_get_it_back ... ok` (F39; its visibility and
    other callbacks too, F59) and
    `test result: ok. 2 passed; 0 failed`, exit 0. Second run (the crate's every test, as CI's "Renderer tests", which
    runs them in release): `test result: ok. <n> passed; 0 failed`, exit 0 (the number is not found in repo: check;
    `a_slot_made_in_another_process_is_imported_and_copied` must be among the passed, not skipped). The VC runtime
    (`vcruntime140.dll`) the debug exes need is in the VM: not found in repo: check (CI's builds ran there before). If
    either exe does not start for a missing DLL, say so; it is not G's fail.

## F. Down again

16. Clean up on both sides.
    ```
    vm "schtasks /delete /tn crundi-gcheck /f; Remove-Item -Recurse -Force 'C:\Users\agent\crundi-gcheck'; Test-Path 'C:\Users\agent\crundi-gcheck'"
    kill "$(cat /tmp/next-2-link.pid)"; kill "$(cat /tmp/crundi-devtest-4753/server.pid)"
    rm -rf /tmp/crundi-devtest-4753 /tmp/crundi-devtest-4753-home /tmp/next-2-run.cmd /tmp/next-2-link.pid
    ```
    Pass: `False` (the folder is gone); both kills by PID succeed (never `pkill`).

17. Stop the VM and confirm it is down.
    ```
    touch /tmp/next-2-vm.done
    ```
    Pass: step 6's terminal prints `VM: exited` (pc-win.sh's trap runs `docker stop -t 120 win11`) and returns. Then:
    ```
    docker inspect -f '{{.State.Running}}' win11; docker ps --format '{{.Names}}' | grep -c '^win11$'
    ss -ltn | grep -E ':475[0-9]\b'
    ```
    Pass: `false`, `0`, and no port 4750-4759 left listening. If the VM is still running (and step 6 did not end with
    exit 5, someone else's VM): `docker stop -t 120 win11` and say so. Say in the handoff that the VM is down, and where the report and pictures are (`/tmp/next-2-vm/`;
    copy the ones that matter into `docs/build/next-2-review/`).

## G. What this run cannot prove yet (Reviewer, 29 Dec; brought up to date after the Apps builder's round 3)

Answered in round 3, no longer open:
- Step 7's G line used to read the driver's `held` (`window.modifiers()`), which GPUI sets on every activation,
  patched or not (`vendor/gpui/src/window.rs:2261`). It now reads what each window's modifiers-changed listener heard
  (`crates/widgets/src/heard.rs`, on the main window's root in `crates/shell/src/views.rs:266` and a panel window's in
  `crates/workbench/src/window.rs:515`; the driver's `heard`), and step 7a runs it on the build before G, where it
  must fail (F38).
- A window let go inside its own input or activation callback no longer gets the callback back
  (`Callbacks::closed`, `put_input`, `put_active` in `vendor/gpui-windows/src/window.rs:410-433`; F39). So step 8's
  `window not found` count must be 0 now; above 0 is a finding again.

Still not proven by this run:
- Whether step 7a fails depends on the VM: the build before G loses a report only when the window is activated with
  the app borrowed (opening the panel window from the driver's command should be such a time). If 7a says **works**,
  the scripted check does not tell the two builds apart, and steps 12 and 13 are the only proof; run them on
  `.bin/windows-before` too then (copy it as in step 10): they should fail there.
- The build before G is the Apps builder's (`2997e69b` and its round 3 work), not made from the final tree; only G's
  hunk is meant to differ. Whether it must be made again from the final tree is the Director's call (step 3).
- The visibility callback is still put back without the `closed` check (`vendor/gpui-windows/src/events.rs:1301`): a
  window closed inside its own visibility report would get it back. Nothing here closes a window that way; not
  checked.
- Steps 12 and 13 are by hand: they show a real shortcut and a real Shift-click work after a switch, once, on this VM.

## The run, 29 Dec (Reviewer, round 7, on f67be555)

The builds: `.bin/windows` (FROM 438a30a5 14:24:01), `.bin/windows-before` (14:24:46, only G's hunk out),
`gpui_windows-test.exe`, all from the Apps builder's folder at 438a30a5 plus round 5. Its 11 changed crates and
vendor files are byte-identical to f67be555's. Not built again. Before the VM: the lock was free; ports
4750-4759 were free; MemAvailable was just over pc-win.sh's 9000 MB once I had freed my own tmpfs scratch. The VM was
up once, from 15:23 to 15:57 (PKT), one session. Reports and pictures are in `vm-29dec/`; the full output folders
are in `~/crundi-work/vm-29dec-keep/` (outside the repository).

**The script changes this run needed** (`tools/win-check.mjs`; the build itself is unchanged):
- A debug build of gpui-windows compiles its shaders when it starts, from
  `env!("CARGO_MANIFEST_DIR")/src/shaders.hlsl` (`vendor/gpui-windows/src/directx_renderer.rs` ~1797-1822,
  `#[cfg(debug_assertions)]`). That is the build machine's path. The first 7a stopped there: `Creating DirectX
  render pipelines … The system cannot find the path specified. (os error 3)`. The check now puts this tree's
  `shaders.hlsl` and `alpha_correction.hlsl` at that path on the app's drive
  (`C:\home\farhan\crundi-work\crundi@9ab3b24fa95bf5ef\native-v2\vendor\gpui-windows\src`), only if `C:\home` is
  not there, and removes the folder at the end (`C:\home gone: true` in each report).
- Next it stopped with `thread 'main' has overflowed its stack` (exit -1073741571). Windows gives the main thread
  1 MB by default (the PE header's SizeOfStackReserve), and Linux gives this same build 8 MB. The check now sets
  8 MB in the copy in the VM only (`SizeOfStackReserve 1048576 -> 8388608` in each report); the files in
  `.bin/` are not touched. Both builds get the same change, so 7a and 7 still differ only in G's hunk.
- New: `WIN_STEPS=<regex>`, to run some steps again (with the start, the sign-in and the quit). And on a
  typing fail in the panel window, the check now says which window was in front and what each composer holds.

| Step | Result |
|---|---|
| 7a, `.bin/windows-before`, `WIN_G_ONLY=1` | **FAILS, as it must**: `ctrl: the panel window in front with ctrl held: its listener heard 0 report(s), the last ctrl NOT held (the bug: the report was lost)`; shift the same. Start, sign-in, chat by real keys, quit (`none left`), the VM left as it was: works |
| 7, `.bin/windows`, every step | **G works**: `ctrl: the panel window in front with ctrl held: its listener heard 1 report(s), the last ctrl held; ctrl let go there: it heard 2, let go; the panel window closed: the main window (active true) heard 1 more, the last ctrl let go`; shift the same. Works: sign-in, the top bar, chat and terminal by real keys, Cru, a widget, the PIN lock on and off by real keys, quit (`30 s after Quit: none left`), the VM left as it was |
| 7, the panel window | its own size, not the whole screen: `"Test chat, Demo" 460,82 415x664` (619x664 in the two runs after). Moved by its header, back by its icon dragged, gone while locked and back after, idle 3 → 3 draws. **FAILS: typing in the panel window** (below) |
| 7, the browser drawer | FAILS, expected: this build has no `crundi-browser-host.exe` |
| 7, panel only again (`WIN_STEPS`), final and before | the same fail on both builds: `in front after the press: none … the main window's composer: ""; the panel window's: ""`. The × press acted in the first run only (`back by × only by the driver (the real press did not act)` in these two) |
| 8, the logs | final: `window not found` **1** (`handling hover status change for window WindowId(2v5): window not found`, right after the panel window was closed by a real × press, then `Invalid window handle. (0x80070578)` twice). The cause is in the code: `WindowsWindow::drop` (`vendor/gpui-windows/src/window.rs` 645-655) takes the visibility, activation and input callbacks but not `hovered_status_change`, and the `WM_MOUSELEAVE` after the close calls it (`events.rs:400`). F39's `closed` check does not cover that one. `RefCell already borrowed` 0; last line `exit 0`. Before, panel run: 1 `already borrowed` (reported, not failed on). Every run: 185 times `could not find asset at path "icons/chevrons-right.svg"` (below) |
| 9-14, by hand in the viewer | **not done**: nobody was at the viewer this run. The scripted G line is the proof here: it fails on the build before G and passes on the final build |
| 15, the test exe | `crundi_tests`: `the_modifiers_report_goes_to_the_input_callback_and_keeps_it ... ok`, `a_window_closed_inside_its_callback_does_not_get_it_back ... ok`, `2 passed; 0 failed`, exit 0. The whole crate (the test exe needs no shader path): 23 passed, 2 failed, 1 ignored (`page_slot_child`, ignored in the code), exit 101, `a_slot_made_in_another_process_is_imported_and_copied ... ok`. The 2 fails are `test_read_credential_with/without_username`, `HRESULT(0x80070520) A specified logon session does not exist`. That is the ssh key logon, which has no credential store. The same two run in the desktop session (a scheduled task): `2 passed; 0 failed`, exit 0 |
| 16-17, down | VM: `C:\Users\agent\crundi-wincheck` False, `crundi-gcheck` False, `C:\home` False, 0 scheduled tasks of ours, 0 crundi-v2 or test processes; the owner's Crundi (pid 8012) never touched. PC: `VM: exited`, `pc-win exit 0`; `docker inspect -f '{{.State.Running}}' win11` → `false`; `docker ps` win11 count → `0`; nothing listening on 4750-4759, 2222 or 8006 |

**What the panel window's typing fail is, and is not.** It is not G: the build without G's hunk fails the same
way. In every list the eye took this run, the front window reads "none", including right after the press on the
panel window's message box. SendKeys sends to the front window, so the keys went nowhere: neither composer has
them. The chat and the terminal steps pass because they first bring our process to the front
(`AppActivate`, the eye's `keys`); the panel step relies on the press alone (`type`). The picture after the press
shows the box with its focus ring, so GPUI took the press. Whether Windows made the panel window the active one is
not known. Not proven either way: the app or the eye.

**Settled in round 8 (below): the eye.** Its own console window took the front; the client is not at fault.

![The panel window in the VM, final build](vm-29dec/panel-window.jpg)

**Seen in passing, and not a fault of the app:** in the VM the rail's "Show project names" button (narrow rail) has
no icon, and every frame logs `could not find asset at path "icons/chevrons-right.svg"` (185 lines). It is the only
icon the client takes from `gpui-kit-assets` (`IconName::ChevronsRight`, `crates/shell/src/rail.rs:196`; the rest
come from `crates/theme/src/icons.rs`). That crate's `RustEmbed` (`folder = "assets"`, no `debug-embed`) reads the
files from the build machine's cargo registry when the build is a debug one, so the VM finds none. A release build
embeds them, and the Linux debug client on the build machine draws the » (`pairs-next-2-r7/later-menu-native.png`).
The same cause as the shaders: these exes are debug builds made for this check, not packages.

![The rail's foot in the VM: settings, a blank button, the inbox](vm-29dec/rail-foot-blank.jpg)

**F38**: verified. The listener check fails on the build without G's hunk and passes on the final build, in the
same VM session (`report-7a-before.md`, `report-7-final.md`).

## Round 8, 29 Dec (Reviewer, on 419eb160): typing in a panel window, and the held keys with real input

The same exes as round 7 (`.bin/windows` and `.bin/windows-before`, md5 unchanged); nothing built. The VM was up
once, 18:34 to 18:53 (PKT): about 20 minutes, ports 4493-4495. Before the start: MemAvailable 10.3 GB, the lock free,
no process from `~/crundi-work/build/try-next2/pc-client`. A watcher was ready to stop the run if one started; none did.
Reports are in `vm-29dec/report-r8-*.md`; the output folders are in `~/crundi-work/vm-29dec-keep/r8-*`.

**Why "in front: none" (F69): the eye, not the client.** Each eye action was a new `powershell -WindowStyle Hidden`,
started by a scheduled task in the desktop session. PowerShell starts with a console window, which comes to the
front, and only then hides it. From that moment the front window is the eye's own hidden console. It is not in the
list of visible windows, so it read as "none". SendKeys sends to the front window, so the words typed into the panel
window went to that console. The chat, terminal and PIN steps passed because their action (`keys`) first brought our
process back with AppActivate. The panel step's `type` relied on the earlier press, which the next eye's start had
undone. Nothing in the client is involved: `WM_MOUSEACTIVATE` answers `MA_ACTIVATE` (`vendor/gpui-windows/src/events.rs:95`),
and the panel window has the main window's style, `ex=240100` (APPWINDOW, WINDOWEDGE, NOREDIRECTIONBITMAP, no
NOACTIVATE).

Shown in the VM (`report-r8-final-eye-panel-item.md`, step "the eye"):
- our main window brought to the front by its handle: `4006a … crundi-v2 class Zed::Window visible`;
- seen by an eye started hidden: `4006a … crundi-v2` (ours);
- seen by an eye started the old way: `110068 pid 4072 powershell class ConsoleWindowClass hidden [Administrator: …powershell.EXE]`;
- seen by a hidden eye again: ours.

**The script, mended** (`tools/win-check.mjs`):
- The eye now starts through `wscript.exe eye.vbs`, which runs PowerShell with window style 0, so it never takes
  the front. `WIN_EYE=console` starts it the old way.
- Every eye action now says which window is in front after it: handle, process, class, visible.
- New eye actions: `front <hwnd>` (`SetForegroundWindow` with `AttachThreadInput`), `client <hwnd>`, `down` and `up`
  for Ctrl or Shift, and `press <vk>`. `hold` and `keys` bring our main window to the front by its handle
  (AppActivate only as a fallback).
- The panel step presses as a person does: a real press only, then real keys, and says which window is in front
  after each. Only if the words do not arrive does it bring the window to the front by its handle and try again.
- The move by its header now drags left when 160 px to the right would push the window past the 1280-px screen.
  "Back by × only by the driver (the real press did not act)" was this: the 619-wide window moved to 826..1445, its ×
  off the screen. In round 7's first run the window was 415 wide, and the real press on × worked. This change is not
  run in the VM.
- On Linux (`WIN_LOCAL=.bin/final/crundi-v2`, ports 4490-4492): the new steps run. The item's driver part works
  (the chat out, the words in its composer, back); real keys and the window list are Windows-only.

| Run | Result |
|---|---|
| final, the panel step | `in front before: 800fe … [Test chat, Demo]`; `after a real press in its box: 800fe … (the panel window)`; `after the keys: 800fe`; **`a real press in its box and real keys: the words are there`**. A person can type in a panel window on Windows |
| before G, the panel step | the same: the words are there |
| final, the item (c56be91ff29b6d95), a panel window coming to the front | Ctrl held, the panel window to the front by its handle (`e0180 … [Test chat, Demo]`), A, let go, x: **the text `"x"`** (all was selected). Shift: a real press at the start; main to the front; Shift held, the panel window to the front; a real press past the end; let go; z: **`"z"`** (the selection had grown to the end). A real press at the start, a: **`"az"`** (a caret only, lowercase: Shift not stuck) |
| final, the item, the main window coming to the front as a panel window (Task progress) closes | the main window in front after the close (`30164 … (the main window)`); Ctrl: A, let go, x: **`"x"`**; Shift: a press past the end, let go, z: **`"z"`**, then a: **`"az"`** |
| before G, the item | **the same on every line: `"x"`, `"z"`, `"az"`, both ways**. With real input, Windows hands each key and each press its own modifier state at that moment (GetKeyState), so a lost modifiers report does not change what a shortcut or a Shift-press does. The red side does not show here. Only the listener check (F38, round 7) tells the two builds apart |
| logs | `window not found` 0 in all three; `RefCell already borrowed` 0 on the final build, 1 before G; each ends `exit 0` |
| down | VM: `crundi-wincheck` False, `C:\home` False, 0 tasks and 0 crundi-v2 processes of ours; the owner's Crundi (pid 7400) still running and never touched. PC: `VM: exited`, `pc-win exit 0`; `docker inspect -f '{{.State.Running}}' win11` → `false`; `docker ps` win11 count → `0`; nothing listening on 4490-4499, 2222 or 8006; the watcher stopped |

![After the item on the final build: the main window, its composer holding the last result](vm-29dec/r8-item-after-final.jpg)

**What this run cannot show:** a key held while a window comes to the front acts on that window, the same with or
without G's hunk. What G changes is the modifiers state a view's listener keeps (`heard`), which the round-7 listener
check reads. Which of the client's views act on that kept state (rather than on the key event's own modifiers) was not
traced in this round, and none was seen to misbehave here.

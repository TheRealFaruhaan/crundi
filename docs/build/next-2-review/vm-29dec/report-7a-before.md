# The Windows check

Build: .bin/windows-before (FROM: /home/farhan/crundi-work/crundi@9ab3b24fa95bf5ef/native-v2 438a30a5 2026-12-29T14:24:46+05:00; before G: vendor/gpui-windows/src/events.rs with only G's hunk taken out (the modifiers' report sent from inside WM_ACTIVATE, as upstream); everything else as .bin/windows (round 5, the final tree)) (WIN_G_ONLY)

- **works**: the VM. Microsoft Windows 11 Enterprise LTSC Evaluation 10.0.26100; GPU: Red Hat VirtIO GPU DOD controller; sessions:  USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME |  agent                 console             1  Active      none   12/29/2026 10:23 AM
- **works**: the debug build's shader sources. put at C:\home\farhan\crundi-work\crundi@9ab3b24fa95bf5ef\native-v2\vendor\gpui-windows\src (gone again at the end)
- **works**: the debug build's main-thread stack in the VM copy. SizeOfStackReserve 1048576 -> 8388608
- **works**: the app starts and shows the sign-in page. step Server; 1-sign-in: ok 1296x760 (window 70250); screen: done; windows: our pid 2196: 70250 "" -8,-4 1296x760; other Crundi windows: pid 8012 crundi C:\Users\agent\AppData\Local\Programs\crundi\crundi.exe 4005e "" 82,-3 1116x758; in front: none (eye: done); processes cloudflared:7980:session 1:C:\Users\agent\AppData\Local\Programs\crundi\server\node_modules\cloudflared\bin\cloudflared.exe | crundi:8012:session 1:C:\Users\agent\AppData\Local\Programs\crundi\crundi.exe | crundi-v2:2196:session 1:C:\Users\agent\crundi-wincheck\app\crundi-v2.exe | node:3588:session 1:C:\Users\agent\AppData\Local\Programs\crundi\node\node.exe
- **works**: it signs in to the stub server. signed in, the project open, online; 3-signed-in: ok 1296x760 (window 70250); screen: done
- **works**: the top bar: its window buttons and the tabs. skipped (WIN_G_ONLY)
- **works**: a chat with text, typed with real keys. sent by real keys (eye: done, front=True); rows ["user","assistant","result"]; 5-chat: ok 1296x760 (window 70250); screen: done
- **works**: a terminal, typed with real keys. skipped (WIN_G_ONLY)
- **works**: Cru opens and closes. skipped (WIN_G_ONLY)
- **works**: a page in the browser drawer, with the frames' mode and reason. skipped (WIN_G_ONLY)
- **works**: a widget. skipped (WIN_G_ONLY)
- **works**: a panel in its own window (redesign-8-windows.md 4.2). skipped (WIN_G_ONLY)
- **FAILS**: Ctrl held as a panel window comes and goes is let go after (next-2.md G). ctrl: the panel window in front with ctrl held: its listener heard 0 report(s), the last ctrl NOT held (the bug: the report was lost); ctrl let go there (eye: done): it heard 1, let go; the panel window closed: the main window (active false) heard 1 more, the last ctrl let go; shift: the panel window in front with shift held: its listener heard 0 report(s), the last shift NOT held (the bug: the report was lost); shift let go there (eye: done): it heard 1, let go; the panel window closed: the main window (active false) heard 1 more, the last shift let go; 13-ctrl-after: ok 1296x760 (window 70250); screen: done
- **works**: the PIN lock on and off. skipped (WIN_G_ONLY)
- **works**: quitting ends every process, the browser host too. before: crundi-v2:2196; 30 s after Quit: none left; screen: done
- **works**: the VM left as it was. folder gone: true; C:\home gone: true; tasks: gone

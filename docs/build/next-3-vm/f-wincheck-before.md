# The Windows check

Build: .bin/windows-before (FROM: /home/farhan/crundi-work/crundi@52cc5bcfe6d78e6c/native-v2 a650ab12 2026-12-30T03:40:23+05:00; before F: a650ab12's vendor/gpui-windows and crates/app as they are (card 038561955345065e)) (WIN_G_ONLY)

- **works**: the VM. Microsoft Windows 11 Enterprise LTSC Evaluation 10.0.26100; GPU: Red Hat VirtIO GPU DOD controller; sessions:  USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME |  agent                 console             1  Active      none   12/30/2026 12:26 AM
- **FAILS**: the exe's own main-thread stack. SizeOfStackReserve 1048576
- **FAILS**: its shaders in the exe, not read from the build machine. reads /home/farhan/crundi-work/crundi@52cc5bcfe6d78e6c/native-v2/vendor/gpui-windowssrc/shaders.hlsl
- **FAILS**: the app starts with its driver. Error: no test driver
- **works**: the log: no report to a window that is gone. 0 "window not found"
- **works**: the log: every asset found. 0 "could not find asset"
- **works**: the VM left as it was. folder gone: true; tasks: gone

# Phase 3 H step 2, everything in the VM in ONE ssh session (its sshd shuts this address out for 10 min after
# some session ends: one session, one end). Results printed at the end between #### markers.
$W = 'C:\Users\agent\crundi-w20'; $NODE = "$W\node\node.exe"; $O = "$W\out"
$env:PATH = "$W\node;" + $env:PATH
$CHROME = "$W\chrome\Chrome-bin\chrome.exe"
function Say($m) { $l = "== $(Get-Date -Format HH:mm:ss) $m"; Write-Output $l; Add-Content "$O\steps.log" $l }
function Count { @(Get-CimInstance Win32_Process -Filter "Name like 'chrome%'" | Where-Object { $_.CommandLine -like '*crundi-w20*' -or $_.ExecutablePath -like "$W*" }).Count }
function Secs($s) { [int]((Get-Date) - $s).TotalSeconds }
Set-Location "$W\tree"
$env:CRUNDI_CHROME = $CHROME
Say "session start, $(Count) Chrome processes of the run"
Get-Process chrome* -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path | Format-Table -AutoSize | Out-String -Width 200 | Out-File "$O\procs-before.txt"

# ── 8.3 temp folder ──
$q = (fsutil 8dot3name query C: | Out-String); $q | Out-File "$O\8dot3-before.txt"
fsutil 8dot3name set C: 0 | Out-Null
New-Item -ItemType Directory "$W\TemporaryFolderWithALongName" -Force | Out-Null
$SHORT = (New-Object -ComObject Scripting.FileSystemObject).GetFolder("$W\TemporaryFolderWithALongName").ShortPath
if ($q -match 'volume state is: 1') { fsutil 8dot3name set C: 1 | Out-Null }
Say "short temp: $SHORT (8.3 state put back: $((fsutil 8dot3name query C: | Out-String).Trim() -replace '\s+',' '))"

# ── 2. Contexts ──
Say "contexts"
powershell -NoProfile -ExecutionPolicy Bypass -File "$W\ctx.ps1" -Name ssh
powershell -NoProfile -ExecutionPolicy Bypass -File "$W\ctx.ps1" -Name ssh-short -Temp $SHORT
foreach ($c in @('s4u-limited S4U Limited', 's4u-highest S4U Highest', 'desk-highest Interactive Highest', 'desk-limited Interactive Limited')) {
  $n, $lg, $lv = $c -split ' '
  powershell -NoProfile -ExecutionPolicy Bypass -File "$W\task.ps1" -Name $n -Logon $lg -Level $lv 2>&1 | Tee-Object -Append "$O\tasks.txt"
  powershell -NoProfile -ExecutionPolicy Bypass -File "$W\task.ps1" -Name "$n-short" -Logon $lg -Level $lv -Temp $SHORT 2>&1 | Tee-Object -Append "$O\tasks.txt"
}
Say "after the contexts: $(Count) Chrome processes of the run"

# ── 3. The Chrome job, as on GitHub ──
Say "the Chrome job: start check"
$env:GITHUB_ACTIONS = 'true'; $env:GITHUB_ENV = "$O\gh-env"; $env:GITHUB_OUTPUT = "$O\gh-out"
$s = Get-Date
& $NODE scripts\chrome-start-check.mjs --limit-s 240 --report "$O\chrome-start.txt" *> "$O\job-start-check.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Tee-Object -Append "$O\job-start-check.txt"
Remove-Item Env:GITHUB_ACTIONS, Env:GITHUB_ENV, Env:GITHUB_OUTPUT
if (Select-String -Quiet CRUNDI_NO_CHROME "$O\gh-env" -ErrorAction SilentlyContinue) { $env:CRUNDI_NO_CHROME = '1'; Say "the start check set CRUNDI_NO_CHROME" }
Say "the Chrome job: run-checks --only-chrome"
$s = Get-Date
& $NODE scripts\run-checks.mjs --only-chrome *> "$O\job-steps.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Tee-Object -Append "$O\job-steps.txt"
Remove-Item Env:CRUNDI_NO_CHROME -ErrorAction SilentlyContinue
Say "after the job: $(Count) Chrome processes of the run"

# ── 4. on: server ──
Say "server browser"
$env:W20_CHROME = $CHROME
& $NODE "$W\server-browser.mjs" "$W\srv" *> "$O\server-browser.txt"
Copy-Item "$W\server-log.txt" "$O\" -ErrorAction SilentlyContinue
Say "after the server browser: $(Count) Chrome processes of the run"

# ── 5. After ──
Say "after: test-browser-stop"
& $NODE scripts\test-browser-stop.mjs *> "$O\stop-after.txt"
"exit $LASTEXITCODE" | Add-Content "$O\stop-after.txt"
Say "after: test-tabs-ui (cold copy B)"
Copy-Item -Recurse "$W\chrome" "$W\chromeB"
$env:CRUNDI_CHROME = "$W\chromeB\Chrome-bin\chrome.exe"; $s = Get-Date
& $NODE --no-warnings scripts\test-tabs-ui.mjs *> "$O\tabs-after.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Tee-Object -Append "$O\tabs-after.txt"
Say "after the after runs: $(Count) Chrome processes of the run"

# ── 6. Before (the module as it was at a650ab12): last, its stop may leave Chrome behind ──
Say "before: test-tabs-ui (cold copy A)"
Copy-Item -Recurse "$W\chrome" "$W\chromeA"
Copy-Item "$W\tree\src\browser-headless.js" "$W\bh-after.js"; Copy-Item "$W\bh-before.js" "$W\tree\src\browser-headless.js" -Force
$env:CRUNDI_CHROME = "$W\chromeA\Chrome-bin\chrome.exe"; $s = Get-Date
& $NODE --no-warnings scripts\test-tabs-ui.mjs *> "$O\tabs-before.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Tee-Object -Append "$O\tabs-before.txt"
Say "before: Chrome processes after test-tabs-ui: $(Count)"
$env:CRUNDI_CHROME = $CHROME
Say "before: test-browser-stop"
& $NODE scripts\test-browser-stop.mjs *> "$O\stop-before.txt"
"exit $LASTEXITCODE" | Add-Content "$O\stop-before.txt"
Say "before: Chrome processes after test-browser-stop: $(Count)"
Copy-Item "$W\bh-after.js" "$W\tree\src\browser-headless.js" -Force

# ── 7. Nothing of the run left; the results; the folder gone ──
Say "cleanup"
Set-Location $env:USERPROFILE
Get-CimInstance Win32_Process -Filter "Name like 'chrome%' or Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*crundi-w20*' -or $_.ExecutablePath -like "$W*" } | ForEach-Object { "left: $($_.ProcessId) $($_.Name) $($_.CommandLine)".Substring(0, [Math]::Min(300, "left: $($_.ProcessId) $($_.Name) $($_.CommandLine)".Length)); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } | Out-File "$O\cleanup.txt"
Get-ScheduledTask -TaskName 'crundi-w20-*' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
Start-Sleep 3
Get-Process chrome* -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path | Format-Table -AutoSize | Out-String -Width 200 | Out-File "$O\procs-after.txt"
Say "done"
foreach ($f in Get-ChildItem $O -File) { "#### FILE $($f.Name)"; Get-Content -Raw $f.FullName; "" }
"#### END"
Remove-Item -Recurse -Force $W -ErrorAction SilentlyContinue
"folder left: $(Test-Path $W); tasks left: $(@(Get-ScheduledTask -TaskName 'crundi-w20-*' -ErrorAction SilentlyContinue).Count)"

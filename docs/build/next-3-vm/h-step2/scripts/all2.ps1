# The VM session's second half (all.ps1 found the cause of GitHub's fault in test-tabs-ui, 30 Dec): the fixed
# module (USERPROFILE without AppData), before and after for it, then the rest on the fixed module. ONE session.
$W = 'C:\Users\agent\crundi-w20'; $NODE = "$W\node\node.exe"; $O = "$W\out"
$env:PATH = "$W\node;" + $env:PATH
$CHROME = "$W\chrome\Chrome-bin\chrome.exe"
function Say($m) { $l = "== $(Get-Date -Format HH:mm:ss) $m"; Write-Output $l; Add-Content "$O\steps.log" $l }
function Count { @(Get-CimInstance Win32_Process -Filter "Name like 'chrome%'" | Where-Object { $_.CommandLine -like '*crundi-w20*' -or $_.ExecutablePath -like "$W*" }).Count }
function Secs($s) { [int]((Get-Date) - $s).TotalSeconds }
Set-Location "$W\tree"
$env:CRUNDI_CHROME = $CHROME
Move-Item "$O\job-steps.txt" "$O\job-steps-first.txt" -Force -ErrorAction SilentlyContinue
Say "second half: $(Count) Chrome processes of the run"
Copy-Item "$W\tree\src\browser-headless.js" "$W\bh-cdp.js" -Force

# ── USERPROFILE without AppData: before (the module without this fix) and after ──
Say "uprof: before"
& $NODE "$W\uprof.mjs" bare $W *> "$O\uprof-before.txt"
Copy-Item "$W\bh-fix.js" "$W\tree\src\browser-headless.js" -Force
Say "uprof: after"
& $NODE "$W\uprof.mjs" bare $W *> "$O\uprof-after.txt"
& $NODE "$W\uprof.mjs" appdata $W *>> "$O\uprof-after.txt"
Say "after uprof: $(Count) Chrome processes of the run"

# ── The Chrome job again, on the fixed module ──
Say "the Chrome job: start check"
$env:GITHUB_ACTIONS = 'true'; $env:GITHUB_ENV = "$O\gh-env2"; $env:GITHUB_OUTPUT = "$O\gh-out2"
$s = Get-Date
& $NODE scripts\chrome-start-check.mjs --limit-s 240 --report "$O\chrome-start2.txt" *> "$O\job-start-check2.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Add-Content "$O\job-start-check2.txt"
Remove-Item Env:GITHUB_ACTIONS, Env:GITHUB_ENV, Env:GITHUB_OUTPUT
if (Select-String -Quiet CRUNDI_NO_CHROME "$O\gh-env2" -ErrorAction SilentlyContinue) { $env:CRUNDI_NO_CHROME = '1'; Say "the start check set CRUNDI_NO_CHROME" }
Say "the Chrome job: run-checks --only-chrome"
$s = Get-Date
& $NODE scripts\run-checks.mjs --only-chrome *> "$O\job-steps.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Add-Content "$O\job-steps.txt"
Remove-Item Env:CRUNDI_NO_CHROME -ErrorAction SilentlyContinue
Say "after the job: $(Count) Chrome processes of the run"

# ── on: server ──
Say "server browser"
$env:W20_CHROME = $CHROME
& $NODE "$W\server-browser.mjs" "$W\srv" *> "$O\server-browser.txt"
Copy-Item "$W\server-log.txt" "$O\" -ErrorAction SilentlyContinue
Say "after the server browser: $(Count) Chrome processes of the run"

# ── After ──
Say "after: test-browser-stop"
& $NODE scripts\test-browser-stop.mjs *> "$O\stop-after.txt"
"exit $LASTEXITCODE" | Add-Content "$O\stop-after.txt"
Say "after: test-tabs-ui (cold copy B)"
Copy-Item -Recurse "$W\chrome" "$W\chromeB"
$env:CRUNDI_CHROME = "$W\chromeB\Chrome-bin\chrome.exe"; $s = Get-Date
& $NODE --no-warnings scripts\test-tabs-ui.mjs *> "$O\tabs-after.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Add-Content "$O\tabs-after.txt"
Say "after the after runs: $(Count) Chrome processes of the run"

# ── Before (a650ab12's module): one tab only (every page waits out its limit), then the stop test ──
Say "before: test-tabs-ui, Settings only (cold copy A)"
Copy-Item -Recurse "$W\chrome" "$W\chromeA"
Copy-Item "$W\bh-before.js" "$W\tree\src\browser-headless.js" -Force
$env:CRUNDI_CHROME = "$W\chromeA\Chrome-bin\chrome.exe"; $env:TABS_UI_ONLY = 'Settings'; $s = Get-Date
& $NODE --no-warnings scripts\test-tabs-ui.mjs *> "$O\tabs-before.txt"
"exit $LASTEXITCODE in $(Secs $s) s" | Add-Content "$O\tabs-before.txt"
Remove-Item Env:TABS_UI_ONLY
Say "before: Chrome processes after test-tabs-ui: $(Count)"
$env:CRUNDI_CHROME = $CHROME
Say "before: test-browser-stop"
& $NODE scripts\test-browser-stop.mjs *> "$O\stop-before.txt"
"exit $LASTEXITCODE" | Add-Content "$O\stop-before.txt"
Say "before: Chrome processes after test-browser-stop: $(Count)"
Copy-Item "$W\bh-fix.js" "$W\tree\src\browser-headless.js" -Force

# ── Nothing of the run left; the results; the folder gone ──
Say "cleanup"
Set-Location $env:USERPROFILE
Get-CimInstance Win32_Process -Filter "Name like 'chrome%' or Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*crundi-w20*' -or $_.ExecutablePath -like "$W*" } | ForEach-Object { $l = "left: $($_.ProcessId) $($_.Name) $($_.CommandLine)"; $l.Substring(0, [Math]::Min(300, $l.Length)); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } | Out-File "$O\cleanup.txt"
Get-ScheduledTask -TaskName 'crundi-w20-*' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
Start-Sleep 3
Get-Process chrome* -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path | Format-Table -AutoSize | Out-String -Width 200 | Out-File "$O\procs-after.txt"
Say "done"
foreach ($f in Get-ChildItem $O -File) { "#### FILE $($f.Name)"; Get-Content -Raw $f.FullName; "" }
"#### END"
Remove-Item -Recurse -Force $W -ErrorAction SilentlyContinue
"folder left: $(Test-Path $W); tasks left: $(@(Get-ScheduledTask -TaskName 'crundi-w20-*' -ErrorAction SilentlyContinue).Count)"

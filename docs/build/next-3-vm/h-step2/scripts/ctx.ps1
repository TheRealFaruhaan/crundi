param([string]$Name, [string]$Temp = '')
# One run of the Chrome start check in this process's context (ssh, or a scheduled task), all variants.
$W = 'C:\Users\agent\crundi-w20'
if ($Temp) { $env:TEMP = $Temp; $env:TMP = $Temp }
Set-Location "$W\tree"
$env:CRUNDI_CHROME = "$W\chrome\Chrome-bin\chrome.exe"
& "$W\node\node.exe" scripts\chrome-start-check.mjs --all --limit-s 420 --report "$W\out\ctx-$Name.txt" *> "$W\out\ctx-$Name.log"
"done $LASTEXITCODE" | Out-File "$W\out\ctx-$Name.done"

param([string]$Name, [string]$Logon, [string]$Level, [string]$Temp = '')
# Run ctx.ps1 as a scheduled task: Logon Interactive (the desktop session) or S4U (session 0, no desktop),
# Level Highest (elevated) or Limited. A task that has not started after 60 s is given up on, with the Task
# Scheduler's own events for it; one that runs is waited for, 8 minutes at most. Then the task is removed.
$W = 'C:\Users\agent\crundi-w20'
Remove-Item "$W\out\ctx-$Name.*" -ErrorAction SilentlyContinue
$argsLine = "-NoProfile -ExecutionPolicy Bypass -File $W\ctx.ps1 -Name $Name"
if ($Temp) { $argsLine += " -Temp $Temp" }
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argsLine
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$p = New-ScheduledTaskPrincipal -UserId $user -LogonType $Logon -RunLevel $Level
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$t = "crundi-w20-$Name"
$since = Get-Date
Register-ScheduledTask -TaskName $t -Action $a -Principal $p -Settings $set -Force | Out-Null
Start-ScheduledTask -TaskName $t
$end = (Get-Date).AddMinutes(8); $started = $false
while ((Get-Date) -lt $end -and -not (Test-Path "$W\out\ctx-$Name.done")) {
  Start-Sleep 2
  if ((Get-ScheduledTask -TaskName $t).State -eq 'Running') { $started = $true }
  if (-not $started -and ((Get-Date) - $since).TotalSeconds -gt 60) { break }
}
$info = Get-ScheduledTaskInfo -TaskName $t
"task $t ($user, $Logon, $Level): last result $($info.LastTaskResult), started: $started, done: $(Test-Path "$W\out\ctx-$Name.done")"
if (-not (Test-Path "$W\out\ctx-$Name.done")) {
  Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-TaskScheduler/Operational'; StartTime = $since } -ErrorAction SilentlyContinue |
    Where-Object { $_.Message -like "*$t*" } | Sort-Object TimeCreated |
    ForEach-Object { "  event $($_.Id) $($_.TimeCreated.ToString('HH:mm:ss')): $(($_.Message -split "`n")[0..2] -join ' ')" }
}
Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $t -Confirm:$false

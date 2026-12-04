param([switch]$WhatIf)

$ErrorActionPreference = 'Stop'
$targets = @(
  [pscustomobject]@{ Port = 3001; Pattern = 'server\.js'; Name = 'backend' },
  [pscustomobject]@{ Port = 3002; Pattern = 'bot\.js'; Name = 'bot' },
  [pscustomobject]@{ Port = 5173; Pattern = 'vite'; Name = 'frontend' }
)

$serviceProcesses = @()
$terminalProcesses = @()

foreach ($target in $targets) {
  $ownerPids = @(
    Get-NetTCPConnection -LocalPort $target.Port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique
  )

  foreach ($ownerPid in $ownerPids) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid"
    if (!$process -or $process.Name -ne 'node.exe' -or $process.CommandLine -notmatch $target.Pattern) {
      Write-Error "Port $($target.Port) is held by an unrecognized process. No processes were stopped."
      exit 1
    }

    $serviceProcesses += [pscustomobject]@{ Id = [int]$process.ProcessId; Port = $target.Port; Name = $target.Name }

    $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.ParentProcessId)" -ErrorAction SilentlyContinue
    if ($parent -and $parent.Name -eq 'cmd.exe' -and $parent.CommandLine -match $target.Pattern) {
      $terminalProcesses += [int]$parent.ProcessId
    }
  }
}

if ($WhatIf) {
  foreach ($service in $serviceProcesses) {
    Write-Output "Recognized LKDOT $($service.Name) listener on port $($service.Port)."
  }
  exit 0
}

foreach ($service in $serviceProcesses) {
  Stop-Process -Id $service.Id -Force
}

foreach ($terminalPid in ($terminalProcesses | Select-Object -Unique)) {
  Stop-Process -Id $terminalPid -Force -ErrorAction SilentlyContinue
}

if ($serviceProcesses.Count -gt 0) {
  Start-Sleep -Seconds 2
  foreach ($target in $targets) {
    if (Get-NetTCPConnection -LocalPort $target.Port -State Listen -ErrorAction SilentlyContinue) {
      Write-Error "Port $($target.Port) is still in use; refusing to launch a duplicate service."
      exit 1
    }
  }
}

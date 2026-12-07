param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,
    [switch]$Confirm,
    [string]$DatabasePath = (Join-Path $PSScriptRoot '..\backend\database.sqlite')
)

$ErrorActionPreference = 'Stop'

if (!(Test-Path -LiteralPath $BackupFile -PathType Leaf)) {
    throw "Backup file does not exist: $BackupFile"
}

$resolvedBackup = (Resolve-Path $BackupFile).Path
$resolvedDatabase = [System.IO.Path]::GetFullPath([string]$DatabasePath)

if (Test-Path -LiteralPath $resolvedDatabase) {
    if (!$Confirm) {
        throw "Refusing to replace $resolvedDatabase. Stop all LKDOT services and rerun with -Confirm."
    }

    $walFile = "$resolvedDatabase-wal"
    $shmFile = "$resolvedDatabase-shm"
    Remove-Item -LiteralPath $walFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $shmFile -Force -ErrorAction SilentlyContinue
}

$databaseDirectory = Split-Path $resolvedDatabase -Parent
New-Item -ItemType Directory -Path $databaseDirectory -Force | Out-Null
Copy-Item -LiteralPath $resolvedBackup -Destination $resolvedDatabase -Force

Write-Output "Restored $resolvedDatabase from $resolvedBackup"

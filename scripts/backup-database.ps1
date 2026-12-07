param(
    [string]$DatabasePath = (Join-Path $PSScriptRoot '..\backend\database.sqlite'),
    [string]$BackupDirectory = (Join-Path $PSScriptRoot '..\backups')
)

$ErrorActionPreference = 'Stop'
$resolvedDatabase = (Resolve-Path $DatabasePath -ErrorAction Stop).Path
$resolvedBackupDirectory = [System.IO.Path]::GetFullPath([string]$BackupDirectory)

New-Item -ItemType Directory -Path $resolvedBackupDirectory -Force | Out-Null

$backendDir = Split-Path $resolvedDatabase -Parent
$checkpoint = "const Database = require('better-sqlite3'); const db = new Database(process.argv[1]); db.pragma('wal_checkpoint(TRUNCATE)'); db.close();"
Push-Location $backendDir
try {
    node -e $checkpoint $resolvedDatabase
    if ($LASTEXITCODE -ne 0) {
        throw "SQLite checkpoint failed."
    }
}
finally {
    Pop-Location
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupFile = Join-Path $resolvedBackupDirectory ("lakdot-$stamp.sqlite")
Copy-Item -LiteralPath $resolvedDatabase -Destination $backupFile -Force

Write-Output $backupFile

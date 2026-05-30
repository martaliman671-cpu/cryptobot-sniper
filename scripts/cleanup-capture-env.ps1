$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$profileDir = Join-Path $projectRoot "output\\edge-capture-profile"

Write-Host "Cleaning old capture processes..."
Write-Host "Project root: $projectRoot"
Write-Host "Capture profile: $profileDir"

$processes = Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq "powershell.exe" -and $_.CommandLine -like "*start-prod-capture-worker.ps1*") -or
  ($_.Name -eq "powershell.exe" -and $_.CommandLine -like "*start-prod-db-tunnel.ps1*") -or
  ($_.Name -eq "ssh.exe" -and $_.CommandLine -like "*5433:127.0.0.1:5432*") -or
  ($_.Name -eq "cmd.exe" -and $_.CommandLine -like "*tsx src/workers/ingestion-worker.ts*") -or
  ($_.Name -eq "node.exe" -and $_.CommandLine -like "*tsx*src/workers/ingestion-worker.ts*") -or
  ($_.Name -eq "msedge.exe" -and $_.CommandLine -like "*--user-data-dir=$profileDir*") -or
  ($_.Name -eq "chrome.exe" -and $_.CommandLine -like "*--user-data-dir=$profileDir*")
}

if (-not $processes) {
  Write-Host "No old capture processes found."
  exit 0
}

foreach ($process in $processes | Sort-Object ProcessId -Descending) {
  try {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
    Write-Host "Stopped PID $($process.ProcessId): $($process.Name)"
  } catch {
    Write-Warning "Failed to stop PID $($process.ProcessId): $($_.Exception.Message)"
  }
}

Write-Host "Cleanup finished."

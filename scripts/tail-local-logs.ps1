param(
  [int]$Tail = 60
)

$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$logsRoot = Join-Path $root "runtime-logs"
$latestPointer = Join-Path $logsRoot "latest-session.txt"

if (-not (Test-Path -LiteralPath $latestPointer)) {
  Write-Error "latest-session.txt not found. Run the restart script first."
}

$sessionDir = (Get-Content -LiteralPath $latestPointer | Select-Object -First 1).Trim()
if (-not $sessionDir) {
  Write-Error "latest-session.txt is empty."
}

$files = @(
  "launcher.log",
  "app.stderr.log",
  "app.stdout.log",
  "worker.stderr.log",
  "worker.stdout.log"
)

Write-Output ("SESSION={0}" -f $sessionDir)

foreach ($name in $files) {
  $path = Join-Path $sessionDir $name
  Write-Output ("--- {0} ---" -f $name)
  if (Test-Path -LiteralPath $path) {
    Get-Content -LiteralPath $path -Tail $Tail
  } else {
    Write-Output "(missing)"
  }
}

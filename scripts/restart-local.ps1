param(
  [int]$Port = 3001
)

$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$logsRoot = Join-Path $root "runtime-logs"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$sessionDir = Join-Path $logsRoot $timestamp
$latestPointer = Join-Path $logsRoot "latest-session.txt"

New-Item -ItemType Directory -Force -Path $sessionDir | Out-Null

$launcherLog = Join-Path $sessionDir "launcher.log"
$appOut = Join-Path $sessionDir "app.stdout.log"
$appErr = Join-Path $sessionDir "app.stderr.log"
$workerOut = Join-Path $sessionDir "worker.stdout.log"
$workerErr = Join-Path $sessionDir "worker.stderr.log"

function Write-Launcher([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "s"), $Message
  Add-Content -LiteralPath $launcherLog -Value $line
}

function Stop-LocalProcessTree {
  $patterns = @(
    "npm run start -- --port $Port",
    "npm run worker",
    "next start --port $Port",
    "start --port $Port",
    "src/workers/ingestion-worker.ts",
    "src\workers\ingestion-worker.ts"
  )

  $procs = Get-CimInstance Win32_Process | Where-Object {
    if (($_.Name -ne "node.exe") -and ($_.Name -ne "cmd.exe")) {
      return $false
    }
    if (-not $_.CommandLine) {
      return $false
    }

    $commandLine = $_.CommandLine
    foreach ($pattern in $patterns) {
      if ($commandLine -like "*$pattern*") {
        return $true
      }
    }

    return $false
  }

  foreach ($proc in $procs | Sort-Object ProcessId -Descending) {
    try {
      Stop-Process -Id $proc.ProcessId -Force -ErrorAction Stop
      Write-Launcher ("Stopped PID {0}: {1}" -f $proc.ProcessId, $proc.CommandLine)
    } catch {
      Write-Launcher ("Failed to stop PID {0}: {1}" -f $proc.ProcessId, $_.Exception.Message)
    }
  }

  $listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($listener in $listeners) {
    try {
      $portOwner = Get-CimInstance Win32_Process -Filter ("ProcessId = {0}" -f $listener.OwningProcess)
      if ($portOwner) {
        Stop-Process -Id $listener.OwningProcess -Force -ErrorAction Stop
        Write-Launcher ("Stopped port owner PID {0}: {1}" -f $listener.OwningProcess, $portOwner.CommandLine)
      }
    } catch {
      Write-Launcher ("Failed to stop port owner PID {0}: {1}" -f $listener.OwningProcess, $_.Exception.Message)
    }
  }
}

function Wait-ForApp {
  param([int]$DesiredPort)

  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri ("http://localhost:{0}/login" -f $DesiredPort) -UseBasicParsing -TimeoutSec 5
      if ($response.StatusCode -eq 200) {
        return $true
      }
    } catch {
      Start-Sleep -Seconds 1
    }
  }

  return $false
}

Stop-LocalProcessTree
Start-Sleep -Seconds 2
Set-Content -LiteralPath $latestPointer -Value $sessionDir

$appProcess = Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c", "npm run start -- --port $Port" `
  -WorkingDirectory $root `
  -RedirectStandardOutput $appOut `
  -RedirectStandardError $appErr `
  -PassThru
Write-Launcher ("Started app launcher PID {0}" -f $appProcess.Id)

$workerProcess = Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c", "npm run worker" `
  -WorkingDirectory $root `
  -RedirectStandardOutput $workerOut `
  -RedirectStandardError $workerErr `
  -PassThru
Write-Launcher ("Started worker launcher PID {0}" -f $workerProcess.Id)

$ready = Wait-ForApp -DesiredPort $Port
if (-not $ready) {
  Write-Launcher "App did not become healthy in time"
  Write-Output ("SESSION={0}" -f $sessionDir)
  Write-Output "APP_STATUS=FAILED"
  exit 1
}

Write-Launcher ("App healthy on http://localhost:{0}/login" -f $Port)

Write-Output ("SESSION={0}" -f $sessionDir)
Write-Output ("APP_URL=http://localhost:{0}" -f $Port)
Write-Output ("APP_STDOUT={0}" -f $appOut)
Write-Output ("APP_STDERR={0}" -f $appErr)
Write-Output ("WORKER_STDOUT={0}" -f $workerOut)
Write-Output ("WORKER_STDERR={0}" -f $workerErr)

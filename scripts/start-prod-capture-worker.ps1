$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$captureNodeId = if ($env:CAPTURE_NODE_ID) { $env:CAPTURE_NODE_ID } else { "gang-pc" }
$browserDebugUrl = if ($env:LIVE_BROWSER_CDP_URL) { $env:LIVE_BROWSER_CDP_URL } else { "http://127.0.0.1:9222" }
$dbPort = if ($env:PROD_CAPTURE_DB_LOCAL_PORT) { [int]$env:PROD_CAPTURE_DB_LOCAL_PORT } else { 5433 }

$env:DATABASE_URL = "postgresql://parsercrypto_app:YOUR_DB_PASSWORD@127.0.0.1:$dbPort/parsercrypto_panel?schema=public&connection_limit=2&pool_timeout=30"
$env:TOKEN_ENCRYPTION_KEY = if ($env:TOKEN_ENCRYPTION_KEY) { $env:TOKEN_ENCRYPTION_KEY } else { "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" }
$env:CAPTURE_NODE_ID = $captureNodeId
$env:LIVE_BROWSER_CDP_URL = $browserDebugUrl
$env:PLAYWRIGHT_HEADLESS = "false"

function Test-TcpPortQuick {
  param(
    [string]$TargetHost,
    [int]$Port,
    [int]$TimeoutMs = 1500
  )

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $async = $client.BeginConnect($TargetHost, $Port, $null, $null)
    if (-not $async.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
      return $false
    }

    $client.EndConnect($async)
    return $true
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

Write-Host "Starting production capture worker"
Write-Host "DATABASE_URL=$($env:DATABASE_URL)"
Write-Host "CAPTURE_NODE_ID=$($env:CAPTURE_NODE_ID)"
Write-Host "LIVE_BROWSER_CDP_URL=$($env:LIVE_BROWSER_CDP_URL)"

$browserUri = [Uri]$browserDebugUrl
$browserHost = if ([string]::IsNullOrWhiteSpace($browserUri.Host)) { "127.0.0.1" } else { $browserUri.Host }
$browserPort = if ($browserUri.Port -gt 0) { $browserUri.Port } else { 9222 }
$browserReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt += 1) {
  if (Test-TcpPortQuick -TargetHost $browserHost -Port $browserPort) {
    $browserReady = $true
    break
  }
  Write-Host "Waiting for browser debug port $browserHost`:$browserPort ($($attempt + 1)/30)..."
  Start-Sleep -Seconds 1
}
if (-not $browserReady) {
  throw "Browser debug port $browserHost`:$browserPort is not reachable. Start capture:browser first."
}

$dbReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt += 1) {
  if (Test-TcpPortQuick -TargetHost "127.0.0.1" -Port $dbPort) {
    $dbReady = $true
    break
  }
  Write-Host "Waiting for production DB tunnel on 127.0.0.1:$dbPort ($($attempt + 1)/30)..."
  Start-Sleep -Seconds 1
}
if (-not $dbReady) {
  throw "Production DB tunnel on port $dbPort is not reachable. Start capture:prod-db-tunnel first."
}

Set-Location $projectRoot
npm run worker

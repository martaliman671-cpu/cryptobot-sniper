$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$captureNodeId = if ($env:CAPTURE_NODE_ID) { $env:CAPTURE_NODE_ID } else { "worker-main" }
$browserDebugUrl = if ($env:LIVE_BROWSER_CDP_URL) { $env:LIVE_BROWSER_CDP_URL } else { "http://127.0.0.1:9222" }

$env:CAPTURE_NODE_ID = $captureNodeId
$env:LIVE_BROWSER_CDP_URL = $browserDebugUrl
$env:PLAYWRIGHT_HEADLESS = "false"

Write-Host "Starting capture worker"
Write-Host "CAPTURE_NODE_ID=$($env:CAPTURE_NODE_ID)"
Write-Host "LIVE_BROWSER_CDP_URL=$($env:LIVE_BROWSER_CDP_URL)"

Set-Location $projectRoot
npm run worker

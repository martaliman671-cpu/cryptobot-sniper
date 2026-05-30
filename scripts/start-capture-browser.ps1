$ErrorActionPreference = "Stop"

$port = if ($env:CAPTURE_BROWSER_PORT) { [int]$env:CAPTURE_BROWSER_PORT } else { 9222 }
$targetUrl = if ($env:CAPTURE_BROWSER_URL) { $env:CAPTURE_BROWSER_URL } else { "https://app.send.tg/p2c/orders" }
$profileDir = if ($env:CAPTURE_BROWSER_PROFILE_DIR) {
  $env:CAPTURE_BROWSER_PROFILE_DIR
} else {
  Join-Path (Resolve-Path ".").Path "output/edge-capture-profile"
}

New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

$browserCandidates = @(@(
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
  "C:\Program Files\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ })

if ($browserCandidates.Count -eq 0) {
  throw "Edge or Chrome was not found. Install a Chromium-based browser first."
}

$browserPath = $browserCandidates[0]
$arguments = @(
  "--remote-debugging-port=$port"
  "--user-data-dir=$profileDir"
  "--no-first-run"
  "--new-window"
  $targetUrl
)

Write-Host "Starting capture browser: $browserPath"
Write-Host "Remote debug URL: http://127.0.0.1:$port"
Write-Host "Profile dir: $profileDir"

Start-Process -FilePath $browserPath -ArgumentList $arguments | Out-Null

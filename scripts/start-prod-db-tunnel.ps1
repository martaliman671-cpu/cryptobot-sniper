$ErrorActionPreference = "Stop"

$sshTarget = if ($env:PROD_CAPTURE_SSH_TARGET) { $env:PROD_CAPTURE_SSH_TARGET } else { "root@72.56.97.11" }
$localPort = if ($env:PROD_CAPTURE_DB_LOCAL_PORT) { [int]$env:PROD_CAPTURE_DB_LOCAL_PORT } else { 5433 }
$remoteHost = if ($env:PROD_CAPTURE_DB_REMOTE_HOST) { $env:PROD_CAPTURE_DB_REMOTE_HOST } else { "127.0.0.1" }
$remotePort = if ($env:PROD_CAPTURE_DB_REMOTE_PORT) { [int]$env:PROD_CAPTURE_DB_REMOTE_PORT } else { 5432 }

Write-Host "Starting SSH tunnel to production database"
Write-Host "SSH target: $sshTarget"
Write-Host "Local port: $localPort"
Write-Host "Remote DB: $remoteHost`:$remotePort"
Write-Host ""
Write-Host "Keep this window open while the capture worker is running."

ssh `
  -o ServerAliveInterval=15 `
  -o ServerAliveCountMax=3 `
  -o TCPKeepAlive=yes `
  -o ExitOnForwardFailure=yes `
  -N `
  -L "${localPort}:${remoteHost}:${remotePort}" `
  $sshTarget

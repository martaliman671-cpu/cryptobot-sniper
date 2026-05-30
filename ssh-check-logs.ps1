param(
    [string]$HostAddr = "YOUR_SERVER_IP",
    [string]$User = "root",
    [string]$Pass = "YOUR_SSH_PASSWORD"
)

Add-Type -AssemblyName System.Security
$secPass = ConvertTo-SecureString $Pass -AsPlainText -Force
$cred = New-Object System.Management.Automation.PSCredential($User, $secPass)
$ssh = New-SSHSession -ComputerName $HostAddr -Credential $cred -AcceptKey

function Run($cmd, $timeout = 30) {
    $r = Invoke-SSHCommand -SSHSession $ssh -Command $cmd -TimeOut $timeout
    if ($r.Output) { $r.Output }
    if ($r.Error) { Write-Host "ERR: $($r.Error)" -ForegroundColor Red }
}

# Recent worker logs
Write-Host "=== Worker stdout last 50 lines ==="
Run "tail -50 /opt/parsercrypto-panel/logs/worker.out.log"

Write-Host "`n=== Worker stderr last 50 lines ==="
Run "tail -50 /opt/parsercrypto-panel/logs/worker.err.log"

# Check active source connections in DB
Write-Host "`n=== Active source connections ==="
$bashScript = @'
#!/bin/bash
DB="docker exec docker-postgres-1 psql -U parsercrypto_app -d parsercrypto_panel"

echo "--- Source connections ---"
$DB -c "SELECT id, title, \"runtimeMode\", \"browserDebugUrl\", \"captureNodeId\", status, \"isActive\", \"isSyncRunning\" FROM \"SourceConnection\" WHERE \"isActive\" = true ORDER BY \"createdAt\" DESC;"

echo ""
echo "--- PM2 status ---"
pm2 list

echo ""
echo "--- PM2 logs recent ---"
pm2 logs parsercrypto-worker --lines 30 --nostream 2>/dev/null || echo "pm2 not available"
'@

$encodedScript = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($bashScript))
Run "echo '$encodedScript' | base64 -d > /tmp/check.sh && chmod +x /tmp/check.sh && bash /tmp/check.sh" 60

Get-SSHSession | Remove-SSHSession

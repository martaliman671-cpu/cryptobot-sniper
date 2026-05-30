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

$bashScript = @'
#!/bin/bash
DB="docker exec docker-postgres-1 psql -U parsercrypto_app -d parsercrypto_panel"

echo "=== Disabling all active sources ==="
$DB -c "UPDATE \"SourceConnection\" SET \"isActive\" = false, status = 'STOPPED' WHERE \"isActive\" = true;"

echo ""
echo "=== Verify ==="
$DB -c "SELECT id, title, \"isActive\", status FROM \"SourceConnection\" ORDER BY \"createdAt\" DESC;"
'@

$encodedScript = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($bashScript))
Run "echo '$encodedScript' | base64 -d > /tmp/disable.sh && chmod +x /tmp/disable.sh && bash /tmp/disable.sh" 30

Get-SSHSession | Remove-SSHSession

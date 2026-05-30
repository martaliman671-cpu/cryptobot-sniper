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

echo "=== ALL orders from April 3 ==="
$DB -c "SELECT co.id, co.amount::numeric(10,2), co.status, u.name as op, co.\"createdAt\", co.\"claimedAt\", io.\"externalOrderId\", io.\"merchantTitle\", io.\"eventType\", io.\"receivedAt\"::timestamp(0) FROM \"CaughtOrder\" co LEFT JOIN \"User\" u ON co.\"operatorId\" = u.id LEFT JOIN \"IncomingOrder\" io ON co.\"incomingOrderId\" = io.id WHERE co.\"createdAt\" >= '2026-04-03' ORDER BY co.\"createdAt\" DESC;"

echo ""
echo "=== Processing attempts for orders after 14:00 ==="
$DB -c "SELECT pa.\"attemptType\", pa.result, pa.\"errorCode\", pa.\"createdAt\"::timestamp(0), io.\"externalOrderId\", io.\"fiatAmount\"::numeric(10,2) FROM \"ProcessingAttempt\" pa LEFT JOIN \"IncomingOrder\" io ON pa.\"incomingOrderId\" = io.id WHERE pa.\"createdAt\" >= '2026-04-03 14:00' ORDER BY pa.\"createdAt\" DESC LIMIT 30;"

echo ""
echo "=== All users ==="
$DB -c "SELECT id, name, email, role FROM \"User\";"
'@

$encodedScript = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($bashScript))
Run "echo '$encodedScript' | base64 -d > /tmp/q.sh && chmod +x /tmp/q.sh && bash /tmp/q.sh" 30

# Check web access logs for who clicked
Write-Host "`n=== Web logs: order claims ==="
Run "grep -E 'claim|paid|confirm|claimOrder' /opt/parsercrypto-panel/logs/web.out.log | grep '2026-04-03' | tail -20"

Write-Host "`n=== Web logs: auth sessions ==="
Run "grep -E 'login|session|auth' /opt/parsercrypto-panel/logs/web.out.log | grep '2026-04-03' | tail -10"

Get-SSHSession | Remove-SSHSession

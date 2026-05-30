$HostAddr = "72.56.97.11"
$User = "root"
$Pass = "tY4kZz-UP+csE"

Add-Type -AssemblyName System.Security

Write-Host "=== Attempting connection to $HostAddr ===" -ForegroundColor Yellow

$secPass = ConvertTo-SecureString -String $Pass -AsPlainText -Force
$cred = New-Object System.Management.Automation.PSCredential($User, $secPass)

Write-Host "Trying..."
try {
    $ssh = New-SSHSession -ComputerName $HostAddr -Credential $cred -AcceptKey -ConnectionTimeout 15
} catch {
    Write-Host "Exception: $_" -ForegroundColor Red
}

if ($ssh -and $ssh.Connected) {
    Write-Host "Connected!" -ForegroundColor Green

    function Run($cmd, $timeout = 30) {
        $r = Invoke-SSHCommand -SSHSession $ssh -Command $cmd -TimeOut $timeout
        if ($r.Output) { $r.Output }
        if ($r.Error) { Write-Host "ERR: $($r.Error)" -ForegroundColor Red }
    }

    Write-Host "`n=== Docker containers ==="
    Run "docker ps --format '{{.Names}} {{.Image}} {{.Status}}'" 15

    Write-Host "`n=== PM2 status ==="
    Run "pm2 list" 15

    Write-Host "`n=== App directories ==="
    Run "ls /opt/ 2>/dev/null"

    Write-Host "`n=== Find app ==="
    Run "find /opt /home /root /var/www -maxdepth 3 -name 'ecosystem.config.*' 2>/dev/null | head -10"

    Write-Host "`n=== Nginx config ==="
    Run "cat /etc/nginx/conf.d/*.conf 2>/dev/null | grep -E 'proxy_pass|server_name' | head -10"

    Get-SSHSession | Remove-SSHSession
} else {
    Write-Host "FAILED to connect" -ForegroundColor Red
}

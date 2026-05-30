Add-Type -Path "C:\Program Files\Git\usr\bin\ssh.exe" -ErrorAction SilentlyContinue
$output = & "C:\Program Files\Git\usr\bin\ssh.exe" -o StrictHostKeyChecking=no -o ConnectTimeout=10 root@YOUR_SERVER_IP "whoami" 2>&1
Write-Host $output

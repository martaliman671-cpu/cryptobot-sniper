$pass = ConvertTo-SecureString 'YOUR_SSH_PASSWORD' -AsPlainText -Force
$creds = New-Object System.Management.Automation.PSCredential('root', $pass)
Invoke-Command -ComputerName YOUR_SERVER_IP -Credential $creds -ScriptBlock { whoami }

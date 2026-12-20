[CmdletBinding()]
param([int]$Port = 8000)

$ErrorActionPreference = 'Stop'
$admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this script in an Administrator PowerShell session.'
}
$name = "Alice LAN API $Port"
if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) {
  Write-Output "Firewall rule already exists: $name"
  exit 0
}
New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort $Port `
  -RemoteAddress LocalSubnet -Profile Any | Out-Null
Write-Output "Allowed local-subnet access to TCP $Port only."

[CmdletBinding()]
param([int]$Port = 8000)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..").Path
$addresses = [regex]::Matches((ipconfig | Out-String), '\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b') |
  ForEach-Object { $_.Value } | Where-Object { $_ -notmatch '\.0$|\.255$' } | Select-Object -Unique
if (-not $addresses) { throw 'No private LAN IPv4 address found. Connect to Wi-Fi first.' }
$hostIp = [string]($addresses | Select-Object -First 1)

$env:ALICE_REQUIRE_ACCOUNT = 'false'
$env:ALICE_LAN_ROOT_SYNC = 'true'
$env:ALICE_CLOUD_DB_PATH = Join-Path $root 'services\api\.alice-data\alice.sqlite3'
$env:ALICE_CORS_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174,http://localhost,https://localhost,capacitor://localhost'

Write-Output "小记忆 LAN API: http://${hostIp}:$Port"
Write-Output 'Enter this address in 小记忆 on both devices connected to the same Wi-Fi.'
Write-Output 'Keep this window open. Do not forward this port to the public internet.'
& uv run --directory (Join-Path $root 'services\api') uvicorn alice_api.main:app --host $hostIp --port $Port
if ($LASTEXITCODE -ne 0) { throw "小记忆 API exited with code $LASTEXITCODE" }

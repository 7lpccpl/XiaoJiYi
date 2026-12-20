param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

function Get-AliceApiHealth {
  try {
    return Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/v1/health' -TimeoutSec 2
  } catch {
    return $null
  }
}

function Get-AliceSourceRevision([string]$apiRoot) {
  $sourceRoot = Join-Path $apiRoot 'src\alice_api'
  $rows = [System.Collections.Generic.List[string]]::new()
  foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -Filter '*.py' -Recurse -File) {
    $relative = $file.FullName.Substring($sourceRoot.Length + 1).Replace('\', '/')
    $digest = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $rows.Add("$relative`t$digest`n")
  }
  $rows.Sort([System.StringComparer]::Ordinal)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]::Concat($rows))
  $hasher = [System.Security.Cryptography.SHA256]::Create()
  try {
    return [BitConverter]::ToString($hasher.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
  } finally {
    $hasher.Dispose()
  }
}

function Test-AliceApi {
  $health = Get-AliceApiHealth
  return [bool]($health -and $health.provider -and $health.model -and
    $health.source_revision -eq $script:expectedApiRevision)
}

function Stop-StaleAliceApi([string]$pythonPath) {
  $listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $listener) { throw '无法确认占用 8000 端口的进程，请手动关闭旧 API。' }
  $worker = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
  if (-not $worker) { throw '无法确认 小记忆 API 进程身份，请手动关闭旧 API。' }
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($worker.ParentProcessId)"
  if (-not $parent -or
      $parent.ExecutablePath -ine $pythonPath -or
      $worker.CommandLine -notlike '*uvicorn alice_api.main:app*' -or
      $parent.CommandLine -notlike '*uvicorn alice_api.main:app*') {
    throw '8000 端口上的 API 版本不匹配，但它不是此启动器管理的进程。请手动关闭后重试；不会结束其他程序。'
  }
  Stop-Process -Id $parent.ProcessId -ErrorAction SilentlyContinue
  Stop-Process -Id $worker.ProcessId -ErrorAction SilentlyContinue
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    if (-not (Test-LocalPort 8000)) { return }
    Start-Sleep -Milliseconds 250
  }
  throw '旧 小记忆 API 未能停止。请手动关闭后重试。'
}

function Test-AliceWeb {
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/' -UseBasicParsing -TimeoutSec 2
    return $response.StatusCode -eq 200 -and $response.Content -match '<title>小记忆</title>'
  } catch {
    return $false
  }
}

function Test-LocalPort([int]$port) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $result = $client.BeginConnect('127.0.0.1', $port, $null, $null)
    return $result.AsyncWaitHandle.WaitOne(500) -and $client.Connected
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Wait-Until([scriptblock]$check, [string]$name, [int]$port, [string]$logFile) {
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if (& $check) { return }
    Start-Sleep -Milliseconds 500
  }
  throw "$name 未能启动。请查看 $logFile，或检查 127.0.0.1:$port 是否被占用。"
}

try {
  $projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  $webRoot = Join-Path $projectRoot 'apps\web'
  $apiRoot = Join-Path $projectRoot 'services\api'
  $nodePath = (Get-Command 'node.exe' -ErrorAction Stop).Source
  $vitePath = Join-Path $webRoot 'node_modules\vite\bin\vite.js'
  $pythonPath = Join-Path $apiRoot '.venv\Scripts\python.exe'
  $script:expectedApiRevision = Get-AliceSourceRevision $apiRoot
  $logRoot = Join-Path $projectRoot '.cache\launcher'
  New-Item -ItemType Directory -Path $logRoot -Force | Out-Null

  $apiHealth = Get-AliceApiHealth
  if (-not (Test-AliceApi)) {
    if (Test-LocalPort 8000) {
      if (-not ($apiHealth -and $apiHealth.provider -and $apiHealth.model)) {
        throw '端口 8000 已被其他服务占用，无法启动 小记忆 API。'
      }
      Stop-StaleAliceApi $pythonPath
    }
    if (-not (Test-Path $pythonPath)) { throw '找不到项目 Python 环境。请先按 README 初始化 services/api/.venv。' }
    $apiOut = Join-Path $logRoot 'api.out.log'
    $apiErr = Join-Path $logRoot 'api.err.log'
    Start-Process -FilePath $pythonPath -ArgumentList '-m uvicorn alice_api.main:app --app-dir src --host 127.0.0.1 --port 8000' -WorkingDirectory $apiRoot -WindowStyle Hidden -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr | Out-Null
    Wait-Until ${function:Test-AliceApi} '小记忆 API' 8000 $apiErr
  }

  if (-not (Test-AliceWeb)) {
    if (Test-LocalPort 5173) { throw '端口 5173 已被其他服务占用。为保留本地数据地址，小记忆不会自动切换端口。' }
    if (-not (Test-Path $vitePath)) { throw '找不到项目 Web 依赖。请先运行 pnpm install。' }
    $webOut = Join-Path $logRoot 'web.out.log'
    $webErr = Join-Path $logRoot 'web.err.log'
    Start-Process -FilePath $nodePath -ArgumentList "`"$vitePath`" --host 127.0.0.1 --port 5173 --strictPort" -WorkingDirectory $webRoot -WindowStyle Hidden -RedirectStandardOutput $webOut -RedirectStandardError $webErr | Out-Null
    Wait-Until ${function:Test-AliceWeb} '小记忆网页版' 5173 $webErr
  }

  if (-not $NoBrowser) {
    Start-Process 'http://127.0.0.1:5173/today'
  }
} catch {
  $message = "小记忆启动失败：`n$($_.Exception.Message)"
  if ($NoBrowser) { throw $message }
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($message, '小记忆', 'OK', 'Error') | Out-Null
  exit 1
}

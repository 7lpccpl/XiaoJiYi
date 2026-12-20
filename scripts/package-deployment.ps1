param(
  [string]$OutputPath
)

$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutputPath) {
  $bundleDirectory = Join-Path $projectRoot 'dist'
  New-Item -ItemType Directory -Path $bundleDirectory -Force | Out-Null
  $OutputPath = Join-Path $bundleDirectory 'xiaojiyi-deploy.tar.gz'
}

$resolvedOutput = [System.IO.Path]::GetFullPath($OutputPath)
$files = @(git -C $projectRoot ls-files --cached --others --exclude-standard)
if ($LASTEXITCODE -ne 0 -or $files.Count -eq 0) {
  throw 'Cannot read project file list.'
}
$files = @($files | Where-Object {
  $_ -notmatch '(^|/)(\.agents|\.codex|\.tools|node_modules|\.venv|\.pnpm-store|\.uv-cache|\.mypy_cache|\.ruff_cache|\.pytest_cache|dist|playwright-report|test-results)/' -and
  $_ -ne '.env' -and $_ -ne 'deploy/.env.production'
})
& tar.exe -czf $resolvedOutput -C $projectRoot -- $files

if ($LASTEXITCODE -ne 0) {
  throw "Deployment archive failed, tar exit code: $LASTEXITCODE"
}

Write-Output "Deployment archive created: $resolvedOutput"

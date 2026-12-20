$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$desktopPath = [Environment]::GetFolderPath('Desktop')
$iconPath = Join-Path $projectRoot 'assets\xiaojiyi-desktop.ico'
$launcherPath = Join-Path $PSScriptRoot 'Start-XiaoJiyi.ps1'
$shortcutPath = Join-Path $desktopPath '小记忆.lnk'

if (-not (Test-Path $iconPath)) {
  & (Join-Path $PSScriptRoot 'New-XiaoJiyiDesktopIcon.ps1')
}
if (-not (Test-Path $iconPath)) { throw "图标生成失败：$iconPath" }

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $PSHOME 'powershell.exe'
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$launcherPath`""
$shortcut.WorkingDirectory = $projectRoot
$shortcut.IconLocation = "$iconPath,0"
$shortcut.Description = '启动本地 小记忆 并在浏览器中打开'
$shortcut.Save()

Write-Output "桌面快捷方式已创建：$shortcutPath"

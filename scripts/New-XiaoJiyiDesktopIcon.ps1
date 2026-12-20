$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$assetRoot = Join-Path $projectRoot 'assets'
New-Item -ItemType Directory -Path $assetRoot -Force | Out-Null
$iconPath = Join-Path $assetRoot 'xiaojiyi-desktop.ico'

Add-Type -AssemblyName System.Drawing
$bitmap = New-Object System.Drawing.Bitmap(256, 256)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)

$background = New-Object System.Drawing.Drawing2D.GraphicsPath
$radius = 56
$diameter = $radius * 2
$background.AddArc(4, 4, $diameter, $diameter, 180, 90)
$background.AddArc(252 - $diameter, 4, $diameter, $diameter, 270, 90)
$background.AddArc(252 - $diameter, 252 - $diameter, $diameter, $diameter, 0, 90)
$background.AddArc(4, 252 - $diameter, $diameter, $diameter, 90, 90)
$background.CloseFigure()

$green = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(36, 60, 50))
$cream = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(246, 242, 234))
$coral = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(233, 158, 103))
$graphics.FillPath($green, $background)

# Alice's A is geometric so the desktop mark stays legible at small icon sizes.
$letter = New-Object System.Drawing.Drawing2D.GraphicsPath
$outer = [System.Drawing.PointF[]]@(
  [System.Drawing.PointF]::new(50, 196), [System.Drawing.PointF]::new(99, 56),
  [System.Drawing.PointF]::new(155, 56), [System.Drawing.PointF]::new(206, 196),
  [System.Drawing.PointF]::new(166, 196), [System.Drawing.PointF]::new(157, 166),
  [System.Drawing.PointF]::new(96, 166), [System.Drawing.PointF]::new(87, 196)
)
$letter.AddPolygon($outer)
$graphics.FillPath($cream, $letter)
$cutout = [System.Drawing.PointF[]]@(
  [System.Drawing.PointF]::new(111, 135), [System.Drawing.PointF]::new(142, 135),
  [System.Drawing.PointF]::new(126, 88)
)
$graphics.FillPolygon($green, $cutout)
$graphics.FillEllipse($coral, 183, 45, 29, 29)

$pngStream = New-Object System.IO.MemoryStream
$bitmap.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $pngStream.ToArray()
[System.IO.File]::WriteAllBytes((Join-Path $assetRoot 'xiaojiyi-desktop-preview.png'), $pngBytes)
$fileStream = [System.IO.File]::Create($iconPath)
$writer = New-Object System.IO.BinaryWriter($fileStream)
try {
  # ICO header with one 256px PNG image.
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]1)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]32)
  $writer.Write([uint32]$pngBytes.Length)
  $writer.Write([uint32]22)
  $writer.Write($pngBytes)
} finally {
  $writer.Dispose()
  $fileStream.Dispose()
  $pngStream.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
  $background.Dispose()
  $letter.Dispose()
  $green.Dispose()
  $cream.Dispose()
  $coral.Dispose()
}

Write-Output "桌面图标已生成：$iconPath"

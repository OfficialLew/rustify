# Kurulum programının görsellerini üretir (NSIS: üst şerit 150x57, karşılama yan görseli 164x314).
# Kullanım: powershell -ExecutionPolicy Bypass -File tools\make-installer-art.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root "src-tauri\installer"
New-Item -ItemType Directory -Force $out | Out-Null
$logo = [System.Drawing.Image]::FromFile((Join-Path $root "src-tauri\icons\icon.png"))

function New-Canvas($w, $h, $scale) {
  $bmp = New-Object System.Drawing.Bitmap ($w * $scale), ($h * $scale)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.InterpolationMode = "HighQualityBicubic"; $g.TextRenderingHint = "AntiAliasGridFit"; $g.PixelOffsetMode = "HighQuality"
  return @($bmp, $g)
}

function Save-Bmp($big, $w, $h, $path) {
  $small = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.InterpolationMode = "HighQualityBicubic"; $g.SmoothingMode = "HighQuality"; $g.PixelOffsetMode = "HighQuality"
  $g.DrawImage($big, 0, 0, $w, $h)
  $g.Dispose()
  $small.Save($path, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $small.Dispose()
}

# ---- Yan görsel 164x314: koyu zemin, turuncu ışıma, logo, ad ----
$S = 4
$c = New-Canvas 164 314 $S; $bmp = $c[0]; $g = $c[1]
$rect = New-Object System.Drawing.Rectangle 0, 0, $bmp.Width, $bmp.Height
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 14, 15, 22)), ([System.Drawing.Color]::FromArgb(255, 30, 24, 40)), 90
$g.FillRectangle($bg, $rect)
# ışıma (üst sol)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddEllipse(-60 * $S, -50 * $S, 230 * $S, 230 * $S)
$pg = New-Object System.Drawing.Drawing2D.PathGradientBrush $path
$pg.CenterColor = [System.Drawing.Color]::FromArgb(150, 226, 99, 45)
$pg.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 226, 99, 45))
$g.FillPath($pg, $path)
# logo
$size = 76 * $S
$g.DrawImage($logo, (164 * $S - $size) / 2, 62 * $S, $size, $size)
# ad
$sf = New-Object System.Drawing.StringFormat; $sf.Alignment = "Center"
$f1 = New-Object System.Drawing.Font "Segoe UI Semibold", (21 * $S), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString("Rustify", $f1, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, (150 * $S), (164 * $S), (34 * $S)), $sf)
$f2 = New-Object System.Drawing.Font "Segoe UI", (9.5 * $S), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$muted = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 170, 174, 190))
$g.DrawString("Lightweight`nSpotify client", $f2, $muted, (New-Object System.Drawing.RectangleF 0, (186 * $S), (164 * $S), (40 * $S)), $sf)
# alt çizgi
$line = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Rectangle (30 * $S), (282 * $S), (104 * $S), (2 * $S)), ([System.Drawing.Color]::FromArgb(0, 226, 99, 45)), ([System.Drawing.Color]::FromArgb(0, 226, 99, 45)), 0
$blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
$blend.Colors = @([System.Drawing.Color]::FromArgb(0, 226, 99, 45), [System.Drawing.Color]::FromArgb(255, 226, 99, 45), [System.Drawing.Color]::FromArgb(0, 226, 99, 45)); $blend.Positions = @(0.0, 0.5, 1.0)
$line.InterpolationColors = $blend
$g.FillRectangle($line, (30 * $S), (282 * $S), (104 * $S), (2 * $S))
$f3 = New-Object System.Drawing.Font "Segoe UI", (8.5 * $S), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString("Open source - MIT", $f3, $muted, (New-Object System.Drawing.RectangleF 0, (290 * $S), (164 * $S), (18 * $S)), $sf)
$g.Dispose()
Save-Bmp $bmp 164 314 (Join-Path $out "sidebar.bmp")

# ---- Üst şerit 150x57: açık zemin (NSIS başlığı beyazdır), küçük logo + ad ----
$c = New-Canvas 150 57 $S; $bmp2 = $c[0]; $g = $c[1]
$g.Clear([System.Drawing.Color]::White)
$g.DrawImage($logo, 12 * $S, 10 * $S, 37 * $S, 37 * $S)
$f4 = New-Object System.Drawing.Font "Segoe UI Semibold", (17 * $S), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 28, 30, 40))
$g.DrawString("Rustify", $f4, $dark, 55 * $S, 14 * $S)
$f5 = New-Object System.Drawing.Font "Segoe UI", (8 * $S), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$grey = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 120, 124, 140))
$g.DrawString("Spotify client", $f5, $grey, 56 * $S, 33 * $S)
$g.Dispose()
Save-Bmp $bmp2 150 57 (Join-Path $out "header.bmp")
"tamam: $out"

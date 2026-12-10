param(
  [string]$Dir = "public/assets/screens",
  [string]$OutDir = ".tmp/prev",
  [int]$MaxWidth = 700,
  [string]$Mode = "preview"
)

Add-Type -AssemblyName System.Drawing

if (!(Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

Get-ChildItem -Path $Dir -Filter *.png | ForEach-Object {
  $img = [System.Drawing.Image]::FromFile($_.FullName)
  Write-Host ("{0}  {1}x{2}  {3:N0} KB" -f $_.Name, $img.Width, $img.Height, ($_.Length / 1KB))

  $scale = [Math]::Min(1.0, $MaxWidth / $img.Width)
  $w = [int][Math]::Round($img.Width * $scale)
  $h = [int][Math]::Round($img.Height * $scale)

  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose()

  $safe = ($_.BaseName -replace '[^A-Za-z0-9]+', '-').ToLower()
  $bmp.Save((Join-Path $OutDir ($safe + ".jpg")), [System.Drawing.Imaging.ImageFormat]::Jpeg)

  $bmp.Dispose()
  $img.Dispose()
}

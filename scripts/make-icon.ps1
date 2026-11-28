$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$source = [Drawing.Image]::FromFile((Join-Path $root 'assets/brand-source.png'))
$images = [Collections.Generic.List[byte[]]]::new()
$sizes = @(16, 24, 32, 48, 64, 128, 256)
try {
  foreach ($size in $sizes) {
    $bitmap = [Drawing.Bitmap]::new($size, $size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $stream = [IO.MemoryStream]::new()
    try {
      $graphics.Clear([Drawing.Color]::Transparent)
      $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
      $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.DrawImage($source, 0, 0, $size, $size)
      $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
      $images.Add($stream.ToArray())
    } finally { $graphics.Dispose(); $bitmap.Dispose(); $stream.Dispose() }
  }
} finally { $source.Dispose() }
$output = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($output)
try {
  $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $writer.Write([byte]($sizes[$i] % 256)); $writer.Write([byte]($sizes[$i] % 256))
    $writer.Write([byte]0); $writer.Write([byte]0)
    $writer.Write([uint16]1); $writer.Write([uint16]32)
    $writer.Write([uint32]$images[$i].Length); $writer.Write([uint32]$offset)
    $offset += $images[$i].Length
  }
  foreach ($image in $images) { $writer.Write($image) }
  [IO.File]::WriteAllBytes((Join-Path $root 'assets/app.ico'), $output.ToArray())
  [IO.File]::WriteAllBytes((Join-Path $root 'assets/app.png'), $images[$images.Count - 1])
  $base64 = [Convert]::ToBase64String($images[$images.Count - 1])
  $svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" href="data:image/png;base64,' + $base64 + '"/></svg>'
  [IO.File]::WriteAllText((Join-Path $root 'assets/app.svg'), $svg, [Text.UTF8Encoding]::new($false))
} finally { $writer.Dispose(); $output.Dispose() }
Write-Output 'Generated app.png, app.ico and SVG wrapper from brand-source.png'

param(
  [string]$Out = "C:\Users\21937\Doubao\chats\2026-12-28\new-chat\xiangqi\docs\preview-3d-zoom.png",
  [int]$X = 460, [int]$Y = 300, [int]$W = 1100, [int]$H = 1000
)
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$tmp = "C:\Users\21937\AppData\Local\Temp\hd-shot.png"
$ud = "C:\Users\21937\AppData\Local\Temp\edge-hd-shot"
if (Test-Path $tmp) { Remove-Item $tmp }
$a = @(
  "--headless=new", "--hide-scrollbars",
  "--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader",
  "--user-data-dir=$ud", "--screenshot=$tmp",
  "--window-size=1100,1000", "--force-device-scale-factor=2",
  "--virtual-time-budget=9000", "http://127.0.0.1:8000/"
)
Start-Process -FilePath $edge -ArgumentList $a -Wait -NoNewWindow
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($tmp)
$rect = New-Object System.Drawing.Rectangle($X, $Y, $W, $H)
$crop = New-Object System.Drawing.Bitmap($rect.Width, $rect.Height)
$g = [System.Drawing.Graphics]::FromImage($crop)
$dest = New-Object System.Drawing.Rectangle(0, 0, $rect.Width, $rect.Height)
$g.DrawImage($img, $dest, $rect, [System.Drawing.GraphicsUnit]::Pixel)
$crop.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $crop.Dispose(); $img.Dispose()
"saved $Out ($((Get-Item $Out).Length) bytes)"

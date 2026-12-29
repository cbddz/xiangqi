param(
  [Parameter(Mandatory = $true)][string]$Note,
  [string]$Version = ""
)

# 版本快照：把当前源码整包复制到 versions/<版本号>/，并更新 versions/manifest.json
# 用法： powershell -File tools/snapshot.ps1 -Note "改成真 3D 之前的存档"

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$verFile = Join-Path $root "VERSION"

if ($Version -eq "") {
  if (Test-Path $verFile) { $Version = (Get-Content $verFile -Raw).Trim() } else { $Version = "0.0.0" }
}

$slug = ($Note -replace '[\\/:*?"<>|\s]+', '-')
if ($slug.Length -gt 40) { $slug = $slug.Substring(0, 40) }
$stamp = Get-Date -Format "yyyyMMdd-HHmm"
$dirName = "$Version-$stamp"
$dest = Join-Path (Join-Path $root "versions") $dirName

# 这些目录不进快照：引擎二进制太大、数据是运行产物、缓存无意义
$excludeDirs = @("engine", "data", "__pycache__", ".git", "versions", "node_modules", ".venv", "venv")
$excludeFiles = @("*.pyc", "*.7z", "*.zip")

New-Item -ItemType Directory -Force -Path $dest | Out-Null

$items = Get-ChildItem -LiteralPath $root -Force | Where-Object {
  $excludeDirs -notcontains $_.Name
}
foreach ($item in $items) {
  if ($item.PSIsContainer) {
    Copy-Item -LiteralPath $item.FullName -Destination $dest -Recurse -Force
  } else {
    Copy-Item -LiteralPath $item.FullName -Destination $dest -Force
  }
}

# 清掉复制进来的缓存/大包
Get-ChildItem -LiteralPath $dest -Recurse -Force -Include $excludeFiles -ErrorAction SilentlyContinue |
  Remove-Item -Force -ErrorAction SilentlyContinue
Get-ChildItem -LiteralPath $dest -Recurse -Force -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

# 记录快照元信息
$files = Get-ChildItem -LiteralPath $dest -Recurse -File
$sizeKB = [math]::Round((($files | Measure-Object Length -Sum).Sum) / 1KB, 1)
$meta = [ordered]@{
  version   = $Version
  note      = $Note
  createdAt = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
  folder    = $dirName
  fileCount = $files.Count
  sizeKB    = $sizeKB
  excluded  = "engine/ data/ __pycache__/ (引擎二进制与运行数据不进快照)"
}
$meta | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $dest "_snapshot.json") -Encoding utf8

# 追加到总清单
$manifestPath = Join-Path (Join-Path $root "versions") "manifest.json"
$manifest = @()
if (Test-Path $manifestPath) {
  $raw = Get-Content $manifestPath -Raw
  if ($raw.Trim() -ne "") { $manifest = @($raw | ConvertFrom-Json) }
}
$manifest += [pscustomobject]$meta
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding utf8

"快照已保存：versions\$dirName（$($files.Count) 个文件，$sizeKB KB）"

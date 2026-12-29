# 打包 Hugging Face Spaces 用的上传目录：dist\hf-space
#
# 用法（项目根目录）：
#   pwsh -File deploy\make-hf-space.ps1
# 然后把 dist\hf-space 里的东西整体拖到新建的 Docker Space（Settings 里的 app_port 已是 8000）。
#
# 说明：免费 Space 是 Linux，engine\pikafish.exe 跑不了，这里故意不打进包里（省 100MB+），
# 站内会自动退回内置简易 AI。想满血棋力就把 Linux 版 pikafish 手动放进 engine\ 再上传。

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$out  = Join-Path $root "dist\hf-space"

Write-Host "项目根：$root"
Write-Host "输出目录：$out"

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Path $out | Out-Null

# 1) 代码
Copy-Item (Join-Path $root "app")         -Destination $out -Recurse
Copy-Item (Join-Path $root "static")      -Destination $out -Recurse
Copy-Item (Join-Path $root "run.py")      -Destination $out
Copy-Item (Join-Path $root "VERSION")     -Destination $out
Copy-Item (Join-Path $root "requirements.txt") -Destination $out

# 2) 空的 engine 目录（放 Linux 版 pikafish 用；留空不会报错）
New-Item -ItemType Directory -Path (Join-Path $out "engine") | Out-Null
Set-Content -Path (Join-Path $out "engine\.gitkeep") -Value "" -NoNewline

# 3) Space 需要的 Dockerfile（必须放仓库根目录）与 README（带 front matter）
Copy-Item (Join-Path $root "deploy\Dockerfile")            -Destination (Join-Path $out "Dockerfile")
Copy-Item (Join-Path $root "deploy\huggingface\README.md") -Destination (Join-Path $out "README.md")

# 4) 清掉不该上传的缓存
Get-ChildItem $out -Recurse -Force -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force

$files = Get-ChildItem $out -Recurse -File
$size  = [math]::Round(($files | Measure-Object -Property Length -Sum).Sum / 1MB, 1)
Write-Host ""
Write-Host "完成：$($files.Count) 个文件，$size MB" -ForegroundColor Green
Write-Host "下一步：Hugging Face → New Space → SDK 选 Docker → 把 $out 里的内容整体上传"
Write-Host "（Settings 里确认 App port = 8000；免费档首次打开要等冷启动）"

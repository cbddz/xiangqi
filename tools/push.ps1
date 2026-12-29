param(
  [Parameter(Mandatory = $true)][string]$Message,
  [switch]$NoSnapshot,
  [string]$Remote = "origin",
  [string]$Branch = "main"
)

# 一条命令完成：快照 → 暂存 → 提交 → 推送
# 用法：
#   .\tools\push.ps1 -Message "0.9.3 修复 xx / 新增 yy"
#   .\tools\push.ps1 -Message "小修文案" -NoSnapshot
# 前提：已按 docs/deploy-git.md 配好 remote 与推送凭据。

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$git = "C:\Users\21937\Doubao\tools\PortableGit\cmd\git.exe"

if (-not (Test-Path $git)) {
  throw "找不到 git：$git （见 docs/deploy-git.md 第 1 节）"
}

Push-Location $root
try {
  # 1) 先存档当前版本，方便以后回退
  if (-not $NoSnapshot) {
    $note = ($Message -replace '[\\/:*?"<>|]+', '-')
    if ($note.Length -gt 30) { $note = $note.Substring(0, 30) }
    & (Join-Path $root "tools\snapshot.ps1") -Note $note | Out-Host
  }

  # 2) 暂存 + 提交
  & $git add -A
  $staged = (& $git diff --cached --name-only | Measure-Object).Count
  if ($staged -eq 0) {
    "没有需要提交的改动。"
  } else {
    & $git commit -q -m $Message
    "已提交 $staged 个文件：$Message"
  }

  # 3) 推送
  $remotes = & $git remote
  if (-not ($remotes -contains $Remote)) {
    "还没有配置远程仓库（remote）。按 docs/deploy-git.md 第 2、3 节建好 GitHub 仓库后再跑一次。"
    return
  }
  & $git push -u $Remote $Branch
  "推送完成：" + (& $git log --oneline -1)
} finally {
  Pop-Location
}

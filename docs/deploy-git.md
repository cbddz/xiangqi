# git push → 自动上线（纯静态版）

目标：**你的电脑关机后，别人在任意网络用浏览器打开一个网址就能玩这个象棋**，同时你的电脑不开放任何端口，
不存在被别人扫端口、被挂马的风险。

做法：把网站做成**纯静态页面**（HTML/JS + WebAssembly 引擎，没有后端），推到 GitHub，
由 GitHub Pages 或 Cloudflare Pages 免费托管。上线后你的电脑只承担"改代码 + git push"，关机也不影响别人访问。

> 现在仓库里推上去的是 **FastAPI 版源码**（版本控制、答辩留痕），还不是能直接打开的网站。
> 纯静态版（`web/` 目录）做完后才由 Pages 发布，见第 6 节。

---

## 1. 本机 git 现状（已就位）

git 是便携版，没有装进系统，也不写注册表：

```
C:\Users\21937\Doubao\tools\PortableGit\cmd\git.exe      # 版本 2.56.1
```

仓库已初始化在项目根（`...\new-chat\xiangqi`），分支 `main`，首个提交已完成：

| 项目 | 值 |
|---|---|
| 分支 | `main` |
| 首个提交 | `chore: 初始化仓库（0.9.1 起始版本）` |
| 入库文件 | 96 个（源码 / 文档 / 部署物料 / 工具脚本） |
| **不入库** | `versions/`（版本快照）、`data/`（棋谱）、`dist/`（打包产物）、引擎二进制、截图 jpg、音效残留 |

命令行里要用 git 时先加个别名，省得每次敲全路径：

```powershell
$git = 'C:\Users\21937\Doubao\tools\PortableGit\cmd\git.exe'
& $git -C 'C:\Users\21937\Doubao\chats\2026-12-28\new-chat\xiangqi' status
```

想让 `git` 命令全局可用（可选）：把 `C:\Users\21937\Doubao\tools\PortableGit\cmd` 加进用户 PATH 后重开终端。

---

## 2. 你需要做的一次性操作（只做一次，约 3 分钟）

1. 打开 https://github.com 登录（没有就注册一个，邮箱验证一下）。
2. 右上角 **+ → New repository**
   - Repository name：`xiangqi`（或 `chinese-chess`）
   - 可见性：**Public**（Pages 免费额度只对公开仓库开放）
   - **不要**勾 "Add a README file"、**.gitignore**、**license**（仓库必须是空的）
   - 建好后记下地址，形如 `https://github.com/你的用户名/xiangqi.git`
3. **（推荐跳过）** 认证方式已改成"浏览器登录"，第一次 `git push` 会弹一个小窗口，点 **Sign in with your browser**，
   在打开的网页里用 GitHub 账号授权一次即可，**不用生成令牌**。
   只有弹窗失败（公司/校园网拦截）时才需要走令牌：
   **右上角头像 → Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)**
   - Note：`xiangqi-push`；Expiration：90 天；勾选 scope：**`repo`**
   - 生成后复制那串 `ghp_...`，**只显示一次**

把仓库地址发我，或者你自己在 PowerShell 里跑第 3 节的命令。**令牌等于密码，别贴进代码、别提交到仓库、别发群里。**

---

## 3. 首次推送（两行）

```powershell
$git = 'C:\Users\21937\Doubao\tools\PortableGit\cmd\git.exe'
$proj = 'C:\Users\21937\Doubao\chats\2026-12-28\new-chat\xiangqi'

& $git -C $proj remote add origin https://github.com/你的用户名/xiangqi.git
& $git -C $proj push -u origin main
```

第一次推送会弹 **Git Credential Manager** 小窗（凭据助手已设为 `manager`）：

1. 点 **Sign in with your browser**（用浏览器登录）
2. 浏览器里选 **Continue / Authorize**，授权 git 访问你的 GitHub
3. 窗口自动关闭，命令行显示 `branch 'main' -> 'main'` 即成功

推送成功后打开 `https://github.com/你的用户名/xiangqi` 就能看到代码。

> 弹窗不出现或报 "cannot run"。多半是校园网/代理拦了 OAuth，改走令牌：
> ```powershell
> & $git -C $proj remote set-url origin "https://你的用户名:ghp_xxxxxxxx@github.com/你的用户名/xiangqi.git"
> ```
> 或者干脆把令牌填进弹窗的密码框（用户名填 GitHub 用户名）。

> 网络：本机实测 `https://github.com` 直连 0.35s，`git push` 走 443 一般没问题。
> 万一卡住（一直 `Writing objects` 不动），切 SSH 的 443 端口：
> ```powershell
> & $git -C $proj remote set-url origin git@ssh.github.com:你的用户名/xiangqi.git
> ```
> 并在 `~/.ssh/config` 里写 `Host ssh.github.com` / `Port 443` / `User git`（需要先生成 SSH key 并把公钥贴到 GitHub）。

---

## 4. 日常更新（以后每次改完代码）

一条命令搞定（脚本会先做快照，再提交、推送）：

```powershell
cd 'C:\Users\21937\Doubao\chats\2026-12-28\new-chat\xiangqi'
.\tools\push.ps1 -Message "0.9.3 修复 xx / 新增 yy"
```

手工等价流程（`CHANGELOG.md` 的规矩不变）：

1. `& .\tools\snapshot.ps1 -Note "改 xx 之前的存档"` —— 存快照到 `versions/`
2. 改代码，`VERSION` 加一档，`CHANGELOG.md` 记一笔，前端 `?v=` 递增
3. `git add -A` → `git commit -m "0.9.3 ..."` → `git push`

---

## 5. 让网页上线：两种托管（二选一，都免费）

### 5.1 Cloudflare Pages（推荐）

- 免费、无流量限制、国内访问通常比 GitHub Pages 稳；**可以在 `_headers` 里设 COOP/COEP**，
  以后想开多线程 WASM 引擎时用得上（GitHub Pages 设不了响应头，只能单线程）。
- 步骤：dash.cloudflare.com → Workers & Pages → Create → Pages → **Connect to Git** → 授权 GitHub → 选 `xiangqi` 仓库
  - Framework preset：**None**
  - Build command：留空（纯静态不需要构建）
  - Build output directory：`web`
  - 之后每次 `git push` 自动重新发布，几十秒生效，域名形如 `xiangqi.pages.dev`

### 5.2 GitHub Pages

- 步骤：仓库 → **Settings → Pages → Source 选 `GitHub Actions`**
- 仓库里已放好 `.github/workflows/pages.yml`：推送后自动把 `web/` 发布成站点，地址
  `https://你的用户名.github.io/xiangqi/`（几十秒到两分钟生效，看 Actions 是否绿勾）
- 限制：不能自定义响应头（所以引擎只能单线程），仓库需公开

> 现在 `web/` 还没建，workflow 会**自动跳过**（不算失败），等静态版做好推上去就自动发布。

---

## 6. 纯静态版要做什么（上线的前置条件）

方案细节见 `docs/plan-static.md`，一句话概括：**前端代码几乎不动，把后端换成浏览器内的 JS + WASM**。

| 后端现状（Python） | 静态版（浏览器） |
|---|---|
| `app/rules.py` 走法规则 | `core/rules.js` |
| `app/game.py` 对局状态 | `core/game.js` |
| `app/notation.py` 中文记谱 | `core/notation.js` |
| `app/opening.py` 开局识别 | `core/opening.js` |
| `app/explain.py` + `app/coach.py` AI 讲棋 | `core/explain.js` + `core/coach.js` |
| `app/puzzles.py` 残局题库 | `core/puzzles.js` |
| `app/engine.py` 引擎进程 | `engine/worker.js` + 皮卡鱼 WASM |
| `app/store.py` 棋谱落盘 | `localStorage` |
| `api("/api/*")` 调用 | 同名 Facade，签名不变，`static/js/app.js` 基本不改 |

上线后的代价（要心里有数）：

- 首屏要下 1~2MB wasm + 约 11MB 权重（可缓存，第二次打开很快）
- 单线程引擎算力弱于本机多线程，每步 0.5~2s，难度档位要重新标定
- 引擎是 GPL-3.0：站点里必须放 LICENSE 与源码说明，论文里注明用了皮卡鱼

---

## 7. 安全清单（为什么这样最安全）

- 你的电脑**不监听公网端口**、不做端口映射、不开 DMZ —— 别人扫不到你
- 上线的是**静态文件**，没有你的 Python 进程、没有可写的磁盘、没有可执行的后端代码
- 仓库里**没有**令牌、没有棋谱数据、没有引擎二进制；`.gitignore` 已排除运行产物
- 令牌用完即删（GitHub 里可随时 Revoke），泄露了立刻重置

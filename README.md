# 象棋 · AI 对弈与助教（MVP）

一个可以直接跑起来的中国象棋网站：**人机对弈 + 逐步评分 + 失误复盘**。
当前是"能用的第一版"，界面和功能都会继续迭代。

## 一、启动

```powershell
cd xiangqi
python -m pip install -r requirements.txt   # 首次运行
python run.py                               # 或双击 启动.bat
```

浏览器打开 <http://127.0.0.1:8000>（AI 对弈），残局闯关单独一页：<http://127.0.0.1:8000/puzzle>，
翻棋（暗棋）再来一页：<http://127.0.0.1:8000/fanqi.html>
——顶栏中间的三个按钮「AI 对弈 / 残局闯关 / 翻棋」可以随时互跳。

> 端口被占用就换一个：`python run.py --port 8080`

### 0.13.0 账号模式与游客模式

从 0.13.0 起，`python run.py` 启动的是**本地全栈版**：同一个 `8000` 端口同时提供象棋页面、账号接口和 SQLite 数据库。

- **游客模式**：不登录也能下棋、闯关、看复盘；棋谱只保存在当前浏览器 localStorage，清除浏览器数据会丢失。
- **登录模式**：可注册账号、搜索用户、修改密码、注销账号；对局结束后棋谱自动保存到本机 `data/xiangqi.db`，历史列表可删除。
- **管理员**：第一个注册的账号自动成为管理员，可在「用户菜单 → 用户管理」查看/删除用户；删除用户会级联删除其棋谱。
- 密码使用 PBKDF2-SHA256 加盐哈希，数据库不保存明文密码；登录 Token 用 HMAC 签名，密钥在 `data/secret.key`。
- 账号服务只在运行 `run.py` 的电脑开机且程序未关闭时可用；电脑关机、休眠或停止程序后，本机/局域网账号接口不可用。纯静态页面仍可放到 GitHub Pages 供游客下棋，但 HTTPS 静态站不能直接调用你电脑上的 `127.0.0.1` 接口，因此账号版演示请直接访问 `http://本机IP:8000`。

后端接口：`/api/auth/register|login|me|change-password|delete`、`/api/users/search`、`/api/admin/users`、`/api/records`。运行 `python tools/check_api.py` 可做接口冒烟测试。

### 0.14.0 好友与私信

登录后顶栏多一个「消息」按钮，有未读时显示红点数字（每 5 秒刷新一次）：

- **加好友**：账号中心 →「好友与消息」，输入对方用户名发申请；对方在同样位置看到申请，可以同意或拒绝。双方互相申请会自动成为好友。
- **聊天**：好友列表点「聊天」进入气泡式会话，3 秒自动收新消息，打开会话即把对方消息标为已读；对局进行中也能随时点开，不打断棋局。
- **删除好友**：好友行右侧「删除」，删除后双方互相不能再发消息（历史消息保留在库里）。
- 私信只允许好友之间发送，正文最多 500 字；未登录或游客模式下这部分入口不可见。

AI 应答加了「思考停顿」：按对手强度 0.5~0.95 秒，并带 0~180ms 随机抖动，避免每步都一样快；残局闯关的黑方防守和执黑时的开局首着停顿略短，不影响刷题节奏。

好友/私信接口：`GET /api/friends`、`POST /api/friends/request|respond`、`DELETE /api/friends/{id}`、`GET /api/messages/unread`、`GET /api/messages/{uid}?after=`、`POST /api/messages`。

### 0.15.0 布局与手感

- **三栏**：宽屏时棋盘在视觉中心，左栏放对局设置 / 胜率 / AI 讲棋，右栏放棋谱 / 复盘 / 历史棋谱。顶栏齿轮「界面设置」可把左右两栏整块收起，画面只剩棋盘；卡片点标题栏也能单独折叠。
- **按账号保存**：这些开关存 `user_prefs`（`GET/POST /api/prefs`），换台电脑登录同一账号还是自己的布局；游客存在本机浏览器。手机窄屏自动单栏，侧栏开关不生效。
- **手机排版**：同一份 HTML 自适应，顶栏压成两行、齿轮浮到右上角，棋盘排第一屏，次要卡片默认收起，点标题展开。
- **应手时序**：玩家落子后 `/api/move` 只走这一步并返回 `await_ai`，前端播完「将军 / 吃」文字动画（约 1.2 秒）再调 `/api/ai` 让 AI 落子——将军两个字没消失之前，AI 不会抢着走。
- **好友申请提醒**：`/api/messages/unread` 的 `total` 里同时算未读私信和待处理好友申请，顶栏红点两者都会亮。

### 0.16.0 题库扩容与翻棋

- **残局 30 道**：一步杀 10 / 两步杀 14 / 三步杀 6。题目由 `tools/gen_puzzles.mjs` 在贴黑宫的稀疏残局里随机撒点，
  再用规则做全宽「≤N 步强制将死」搜索筛出来，每道题都复算过真实最少步数，难度标注不再出现"实际两步却标三步"。
  旧题 id 保留，已通关记录不丢。
- **翻棋（暗棋）**：独立页面 `/fanqi.html`，4×8 三十二枚暗子，翻子归己、炮要隔子吃、兵能吃将、将不能吃兵，
  吃对方老将获胜、无着可动判负。电脑三档深度，应手带 380~700ms 停顿；悔棋一次退两步。
- **导航**：顶栏「AI 对弈 / 残局闯关 / 翻棋」三个入口，手机端仍是一行不换行。

### 让别的电脑 / 手机也能打开（局域网访问）

默认 `python run.py` 只监听 `127.0.0.1`，**别的机器连不上**。要同网段的电脑、手机也能用：

```powershell
python run.py --host 0.0.0.0 --port 8000     # 或双击 启动局域网.bat
```

启动后终端会打印两个地址，把「局域网访问」那条（形如 `http://192.168.x.x:8000`）给同学即可。
剩下三件事按需处理：

1. **防火墙放行 8000**：首次运行 Windows 会弹框，勾「专用网络」允许即可；
   没弹框就以管理员身份开 PowerShell 执行一条（只需一次）：
   ```powershell
   New-NetFirewallRule -DisplayName "象棋网站 8000" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow
   ```
2. **网络类型改成「专用」**：`设置 → 网络和 Internet → 属性 → 网络配置文件` 选「专用」。
   挂在「公用」配置文件下时 Windows 默认拦掉所有入站连接（本机实测当前是 ZIME 8 / Public）。
3. **校园网/公寓 Wi-Fi 常有客户端隔离**，同网段也可能互不可见。最稳的验证办法：
   电脑开个手机热点、手机连热点访问；要跨网络（不在同一 WiFi）就用已装的 Radmin VPN，
   让双方加入同一个虚拟网络后访问 `http://<radmin分配IP>:8000`；公网演示再接 Cloudflare Tunnel / frp。

## 二、现在能做什么

| 功能 | 说明 |
|---|---|
| 人机对弈 | 点棋子选中，绿点可走、红环可吃；服务器校验走法，改前端也作弊不了 |
| 对手 AI 强度 | 入门/初级/中级/高级，决定「对面 AI 走什么棋」。Pikafish 不支持 Stockfish 的 Skill Level，所以难度是按「搜索深度 + 多路候选 MultiPV + 分差随机取一档 + 一定概率走亏棋」分出来的：入门（深度 1，8 路候选，分差 260 内随机，30% 概率走明显亏棋）→ 高级（深度 14，只走最优） |
| 求助深度 | 快 6 / 标准 10 / 深 14 三档，只影响「求助」和引擎提示算多深，跟对手强度是两套独立设置 |
| 中文棋谱 | 棋谱和复盘都用标准记法（炮二平五、马8进7、前车进一），不再出现 a0-b8 这类坐标；鼠标悬停在某一手上会显示「红炮：二路 → 五路（横走 3 格）」这种白话说明 |
| 逐步回看 | 棋谱里任意一手都能点，点了就显示**这一手走完之后**的局面（第 N 步 → 第 N 步之后，不再错一位）；复盘卡片有 ⏮/上一步/下一步/⏭ 按钮，键盘 ← → 逐步、Home/End 跳首末、Esc 回到当前对局；正在看的那一手在棋谱和复盘里都高亮 |
| 开局识别 | 按着法前缀精确匹配 20 余种常见布局（中炮、屏风马、反宫马、顺手炮、列手炮、单提马、仙人指路、飞相局、起马局、过宫炮、士角炮、边兵局…），棋谱卡标题右侧显示「开局：中炮对屏风马」，悬停看一句话说明；匹配不到就不显示，不硬猜 |
| 残局闯关 | **0.8.0 起是独立页面** `/puzzle`（不再挤在对弈侧栏里）：**0.16.0 起 30 道题分三档（一步杀 10 / 两步杀 14 / 三步杀 6）**，每道都由规则求解器全宽搜过「≤N 步强制将死」并用独立实现复核，已通关的题后面打勾；点题就开始，红先、**把黑将绝杀**才算通关（困毙的题在生成阶段就被剔掉了，因为要教的是杀法不是等对方走投无路）；「提示」给出这道题的路子和首着并把首着标在棋盘上；走丢杀势会自动重置本题，直接接着走引擎推荐的"闲步"不会被判失败——判题是"还有没有杀"，不是"对不对答案" |
| 翻棋（暗棋） | **0.16.0 新增**页面 `/fanqi.html`：32 枚棋子背面朝上随机铺在 4×8 棋盘上，轮到你二选一——翻一枚（翻开就归你）或走一枚自己的明子；除炮外都只走一格，炮像车直线走、吃子必须隔一个炮架；吃子按 将 > 士 > 象 > 车 > 马 > 炮 > 兵，同级不能互吃，**兵能吃将、将不能吃兵**；吃掉对方老将即胜，轮到自己一步都走不了也判负。电脑三档棋力（深度 1/2/3），应手带 380~700ms 停顿；支持悔棋（一次退两步）、新局 |
| AI 讲棋 | 棋盘下方新增一条讲棋：把引擎推荐的着法翻译成人话（吃掉哪个子、值多少分、顺手将军、先解将、架中炮、出车、起马、兵过河、车炮平线压线…），并补一句"比第二选择高 N 分"；同时显示「AI 刚走这一手在干什么」，回放到某一手时也跟着显示该手点评。讲的内容只用规则能验证的事实，不编"这步棋意图深远" |
| 执方选择 | 执红先走或执黑后走（执黑时页面自动翻转） |
| 悔棋 | 一次退回"你走 + AI 应"两步 |
| 求助 | 引擎同时算 3 路候选（MultiPV）给真实推荐；最推荐的一步是"金点 + 金环 + 四角括号"并会脉动，其它候选只是暗淡金环；点任意推荐落点即走那一步 |
| 复盘 | 每步评分、损失分、好棋/可行/疑问手/失误分级、教练点评、点击任意一步回看当时局面 |
| 实时胜率 | 棋盘下方红/黑胜率条，每走一步由引擎重新计算（`/api/eval`），并给出"引擎看好"的推荐着法，下面一行是**红胜/和/黑胜三个概率**。**它不是 50/50 基准**：显示的是红方「期望得分」（胜 100% + 和 50%），象棋先手天然占优，开局引擎给 红胜~9% / 和~90% / 黑胜~1% → 期望得分约 54%，所以开局就在 52~56% 之间 |
| 音效 | **0.6.4 起全部关闭**：两套素材（0.6.0 程序合成、0.6.3 生成式人声+实录木击）都被判定"不自然/不好听"，现在页面不加载任何音频、不建 `Audio`、顶栏也无开关；`static/audio/` 里的文件保留但无人引用，将来想再试可直接接回 |
| 文字动画 | 吃子时棋盘中央弹「吃」、将军时弹「将军」、终局弹「绝杀 / 困毙 / 认输 / 和棋」，白芯 + 彩色光晕，纯视觉反馈、无声音。**一次只弹一个**：吃子同时将军时只弹「将军」（将军优先，依据是后端 `move_texts[].check`），不会先闪「吃」再闪「将军」 |
| 棋子动画 | 选中时棋子抬起并向光源方向微倾（正俯视也能看出厚度/侧壁）、运子走抛物线、落子回弹并有落点光圈；吃子时被吃子原地淡出——只动棋子，不画人手 |
| 真 3D 棋盘 | three.js 渲染：木纹棋盘与带厚度、带实时投影的立体棋子；视角固定在棋盘正上方垂直俯视（棋盘是正矩形，不倾斜、不随鼠标晃动）；棋盘上下两端按象棋标准标路数（上端黑方 1~9，下端红方 九~一，都是各自右手边起数）；WebGL 不可用时自动退回 2D 画布 |
| 防呆 | 只有「这颗棋子的合法落点」才会发请求；点到走不了的点只在状态栏提示一句，不弹窗、不打后端，不会再出现"走子失败：非法走法" |
| 棋谱保存 | 对局结束自动落盘到 `data/games/*.json` |
| 规则完整 | 蹩马腿、塞象眼、炮打隔子、将帅照面、将死、困毙判负、三次重复判和、60 回合无吃子判和 |

### 两个页面（0.8.0 拆分）

| 页面 | 地址 | 内容 |
|---|---|---|
| AI 对弈 | `/`（`static/index.html`） | 棋盘 + 实时胜率 + AI 讲棋；侧栏只有对弈设置、棋谱、复盘、历史棋谱 |
| 残局闯关 | `/puzzle`（`static/puzzles.html`） | 同一套棋盘和讲棋，侧栏换成题目列表 + 本题棋谱；「提示」「返回列表」只在这一页 |

两页共用 `static/js/app.js`，靠 `<body data-page="puzzle">` 区分模式；页面里没有的元素一律跳过（`$()` 取不到就不写），所以同一个脚本在任何一页都能正常启动。

## 三、AI 引擎（重要）

站点支持两种 AI，自动选择：

1. **Pikafish（皮卡鱼）** —— 目前最强的象棋引擎，本项目已内置在 `engine/`。
   文件：`engine/pikafish.exe` + `engine/pikafish.nnue`。
   难度分级在 `app/engine.py` 的 `LEVEL_POLICY`（深度 / 候选数 / 分差窗口 / 走亏棋概率）。
   注意：Pikafish **没有** Stockfish 的 `Skill Level` 选项，发了会回 `No such option` 并被忽略——
   早期版本就是踩了这个坑，四档难度其实都按满血棋力在算，所以"入门"下起来很强。
   另一个坑：WDL（胜/和/负概率）要靠 `UCI_ShowWDL` 这个 check 选项打开，默认是 `false`，
   不打开的话 `info` 行里根本没有 `wdl` 字段，胜率只能退回 `tanh(cp/600)` 的经验拟合。
2. **内置简易 AI** —— 纯 Python Alpha-Beta + 吃子静止搜索，没有任何外部依赖。
   删掉 `engine/` 目录就自动退回它，用来跑通流程足够，正式对弈请用 Pikafish。

引擎是外部进程，通过 UCI 协议通信（`uci` → `uciok`，`position fen …`，`go depth N` → `bestmove`），
所以**换引擎不影响业务代码**，这也是论文里能写的一层设计。

## 四、目录结构

```
xiangqi/
├── app/
│   ├── rules.py       # 规则引擎：走法生成、将军、终局、FEN 读写（自研核心）
│   ├── game.py        # 对局对象：状态、走子、AI 应手、悔棋
│   ├── ai_builtin.py  # 兜底 AI：迭代加深 + Alpha-Beta + 静止搜索
│   ├── engine.py      # Pikafish UCI 桥接
│   ├── notation.py    # 中文记谱：把坐标翻译成「炮二平五」「马8进7」
│   ├── coach.py       # AI 助教：评分、失误分级、点评文案
│   ├── opening.py     # 开局识别：按着法前缀匹配 20 余种常见布局
│   ├── puzzles.py     # 残局闯关题库 30 道（由 tools/gen_puzzles.mjs 规则求解生成，勿手改）
│   ├── explain.py     # AI 讲棋：把一步棋翻译成人话（吃子/将军/解将/中炮/出车…）
│   ├── store.py       # 旧版 JSON 棋谱持久化
│   └── main.py        # 旧版 Python 引擎路由（保留参考）
├── server/            # 0.13.0 账号后端：SQLite、密码哈希、Token、用户/棋谱路由
├── webapp.py          # 0.13.0 启动入口：托管 web/ 页面 + 账号/棋谱 API
├── web/               # 当前前端（纯静态象棋 + WASM 皮卡鱼；由 webapp 同源托管）
│   ├── index.html     # AI 对弈页
│   ├── puzzle.html    # 残局闯关页
│   ├── fanqi.html     # 0.16.0 翻棋（暗棋）页
│   ├── core/          # 规则、记谱、AI、复盘、题库(puzzles.js)、翻棋(banqi.js)、localStorage 棋谱
│   └── js/            # 棋盘渲染、接口门面、账号弹窗与交互
├── static/            # 早期 Python 版页面（保留参考，当前入口以 web/ 为准）
│   ├── index.html       # AI 对弈页（/）
│   ├── puzzles.html     # 残局闯关页（/puzzle），同一套棋盘/讲棋，侧栏换成题目列表
│   ├── css/style.css
│   ├── audio/           # 【已停用】木棋声 pickup/drop/capture + 人声 voice_*，0.6.4 起无代码引用
│   ├── vendor/three.min.js  # 本地内置的 three.js（不依赖 CDN）
│   └── js/
│       ├── board3d.js   # 3D 渲染层：棋盘/棋子/光照/拾取/飞行弧线
│       ├── board.js     # 2D 渲染层（WebGL 不可用时的降级方案）
│       └── app.js       # 交互与页面状态
├── engine/            # pikafish.exe + pikafish.nnue
├── tools/
│   ├── selftest.py    # 规则自检（随机对局 40 盘 + 关键规则用例）
│   ├── test_notation.py # 中文记谱回归测试
│   ├── test_opening.py  # 开局识别回归测试（12 条用例）
│   ├── test_explain.py  # AI 讲棋回归测试（9 条用例）
│   ├── gen_puzzles.mjs  # 0.16.0 题库生成器（Node，规则全宽搜强制将死，同时写 py/js 两端）
│   ├── build_puzzles.py # 【旧】题库编译器：手挑局面 → 引擎裁决（已被 gen_puzzles.mjs 取代）
│   ├── verify_puzzles.py # 题库体检：确认每道题杀到底真的是「将死」
│   ├── prep_audio.py  # 把生成式音频整理成站点用 wav（裁静音 / 单声道 / 归一化）
│   ├── make_sfx.py    # 【旧】程序化合成音效，0.6.3 起不再使用，留着做降级方案
│   ├── snapshot.ps1   # 版本快照
│   ├── push.ps1       # 快照 → 提交 → 推送 GitHub 一条命令（见 docs/deploy-git.md）
│   └── snap.ps1       # 无头浏览器截图（写论文配图用）
├── docs/
│   ├── plan-static.md # 纯静态版改造方案（WASM 引擎 + 无后端）
│   └── deploy-git.md  # git push 自动上线手册（GitHub 仓库 / Pages / Cloudflare Pages）
├── .github/workflows/pages.yml  # 推送到 main 时把 web/ 发布成网站
├── versions/          # 版本快照存档 + manifest.json
├── VERSION            # 当前版本号
├── CHANGELOG.md       # 版本记录
├── data/xiangqi.db    # 0.13.0 SQLite 数据库（首次运行自动创建，不提交 git）
└── run.py             # 启动脚本，内部加载 webapp:app
```

## 五、HTTP 接口

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/meta` | 引擎状态、对手强度列表、求助深度列表 |
| POST | `/api/new` | 新对局 `{side:"r"\|"b", level:1-4}`（level 是对手 AI 强度） |
| POST | `/api/move` | 走子 `{game_id, src:[r,c], dst:[r,c]}`，返回含 AI 应手的新局面 |
| POST | `/api/undo` | 悔棋 |
| POST | `/api/resign` | 认输 |
| POST | `/api/hint` | 求助 `{game_id, depth:6\|10\|14}`，返回 3 个引擎真实候选（第 0 个最推荐） |
| POST | `/api/review` | 复盘，返回逐步分析与统计 |
| POST | `/api/eval` | 实时评估 `{game_id}`，返回红方胜率、分差、引擎推荐着法与"均势/红方略优"等文案 |
| GET | `/api/puzzle/list` | 残局题库（不含解法）+ 已通关题号 + 难度档位 |
| POST | `/api/puzzle/start` | 开始一道残局题 `{id:"p01"}` |
| POST | `/api/puzzle/hint` | 这道题的思路（tip）、首着与杀棋步数 |
| GET | `/api/games` | 历史棋谱列表（登录时读 SQLite，游客由浏览器本地接管） |
| GET | `/api/games/{id}` | 单个棋谱 |
| POST | `/api/auth/register` / `/api/auth/login` | 注册 / 登录，返回 HMAC Token 和用户信息 |
| GET | `/api/auth/me` | 当前登录用户 |
| POST | `/api/auth/change-password` / `/api/auth/delete` | 修改密码 / 注销账号 |
| GET | `/api/users/search?q=` | 按用户名搜索用户 |
| GET/DELETE | `/api/admin/users[/{id}]` | 管理员用户列表 / 删除用户 |
| POST/GET/PUT/DELETE | `/api/records[/{id}]` | 云端棋谱新增或更新、列表、详情、改备注、删除 |

坐标系：`[row, col]`，row 0 在顶端（黑方底线），row 9 在底端（红方底线）。

### 中文记谱规则（`app/notation.py`）

- 红方用汉字数字（一~九），黑方用阿拉伯数字（1~9）；
- 路数从各自右手边数起：红一路在画面**最右列**（col 8），黑 1 路在画面**最左列**（col 0），与棋盘上下两端的标注完全一致；
- 动作：同一横线 = 平，朝对手方向 = 进，往回 = 退；
- 车 / 炮 / 兵 / 帅(将) 的进退后面写**走了几格**；马 / 相(象) / 仕(士) 写**到达哪一路**（斜走，格数没意义）；
- 同一纵线上有两颗同类棋子时，起始位置改用 前 / 后（三颗用 前 / 中 / 后）代替路数，写成「前车进一」这种形式；
- 相对位置写在棋子名**前面**（前车进一），路数写在棋子名**后面**（车二进一）；每条记录另外带一份白话说明（`plain`），前端放 `title` 里做悬停提示。

### 音效与文字反馈

- **音效已全部关闭（0.6.4）**。前后做过两套，都被否掉：0.6.0 的程序合成音被说"太假"，0.6.3 的生成式音频（解说腔人声 + 实录木击）被说"不自然、不好听"。现在的结论是这一版不要声音，理由记在这里免得以后再走弯路：
  - 网页里的短促音效，音量一开就露怯——合成音像电子玩具，AI 人声念单字又容易有"念稿"感，都不如真实的木棋撞击有质感；
  - 真要真人录音，免费又干净的中文"吃/将军"素材几乎没有（爱给网要会员、Freesound 以英文环境音为主、Sonniss 整包几十 GB），成本与版权都不划算。
- 现在留下的反馈全是视觉：棋子抬起/运动/落子的动画，以及棋盘中央的文字动画。
- 音频文件仍留在 `static/audio/`（`pickup/drop/capture` + `voice_eat/check/dead/draw`），但**前端已无任何引用**，也就不会发出声音、不会预加载。将来想接回来：在 `app.js` 里恢复一个 `SFX.play()` 调用点即可（文件路径没变）。
- 文字动画是纯 CSS：`.fx-text` + `@keyframes fxPop`（弹出→轻微回弹→上浮淡出，约 1.15 s），白芯 + 彩色光晕保证在木色棋盘上看得清；`hold` 变体停在原地，专门给论文截图用（`#demo=fx`、`#demo=check`）。

## 六、自检

```powershell
python tools/selftest.py     # 规则/AI 自检
python tools/test_notation.py # 中文记谱回归（炮二平五 / 马8进7 / 前车进一 等 17 条用例）
python tools/test_opening.py  # 开局识别回归（中炮 / 屏风马 / 顺手炮 等 12 条用例）
python tools/test_explain.py   # AI 讲棋回归（中炮 / 起马 / 挺兵 / 解将 等 9 条用例）
node tools/gen_puzzles.mjs --target1 10 --target2 8 --target3 6  # 0.16.0 题库生成器（同时写 app/puzzles.py 与 web/core/puzzles.js）
python tools/verify_puzzles.py # 【旧】题库体检：逐题走完整条杀路，确认最后真的是「将死」
python tools/check_api.py      # 0.13.0 账号/权限/棋谱 CRUD 接口冒烟测试
node web/tests/core.test.mjs   # 前端规则测试
node web/tests/game.test.mjs   # 前端对局与接口门面测试
node web/tests/puzzle.test.mjs # 残局闯关测试
node web/tests/puzzles.test.mjs # 0.16.0 题库逐题复核（独立实现的 forcedMate 全宽搜索）
node web/tests/banqi.test.mjs  # 0.16.0 翻棋规则/AI 测试（13 项）
# tools/prep_audio.py、tools/make_sfx.py 是音效阶段的产物，0.6.4 起不再需要跑
```

会验证：初始局面 44 步、马腿/炮架/将帅照面、将军判定、随机对局 40 盘不崩、FEN 往返一致。

## 七、版本快照（每次改动前先存档）

改功能之前先留一份当前源码，出问题随时能退回：

```powershell
cd xiangqi
powershell -File tools/snapshot.ps1 -Note "下一版要改成真 3D 之前的存档"
```

- 快照落在 `versions/<版本号>-<时间戳>/`，完整可运行（不含 `engine/` 引擎二进制和 `data/` 棋谱数据）。
- 每次快照都会往 `versions/manifest.json` 追加一条记录（版本号、说明、时间、文件数、体积）。
- 版本号写在 `VERSION`，人工改动记录写在 `CHANGELOG.md`；两者配套，方便论文写"版本迭代过程"。

## 八、小贴士（演示 / 答辩可用）

- **慢动作看动画**：地址栏把 `http://127.0.0.1:8000/` 改成 `http://127.0.0.1:8000/#slowmo`
  （动画放慢 10 倍），`#slowmo=40` 可自定义倍数，录屏演示很好看。
- **控制台调试入口**：页面里执行 `__XQ.state` 可看当前对局对象，`__XQ.refreshEval()` 手动刷新胜率。
- **截图脚本**：`powershell -File tools/snap.ps1` 会用 Edge 无头模式把首页截成 2 倍分辨率图，方便写论文配图。
- **硬件要求**：引擎是纯 CPU 的 NNUE 推理，不占显卡；双核也能跑，本机（i7-14650HX / 16G）毫无压力。
  默认 4 线程 + 256MB Hash，想更省资源就调小 `app/engine.py` 里的线程数。
- **演示入口**（地址栏 hash，正常访问不受影响）：`#demo=puzzle` 直接开第一道残局题并点出提示、
  `#demo=back`（配 `/puzzle` 用）再点一次「返回列表」，展示退出本题后列表恢复可选、
  `#demo=coach` 走几手后展示讲棋条、`#demo=replay` 回看到第 2 手、`#demo=pgn` 看中文棋谱、
  `#demo=hint` / `#demo=tilt` / `#demo=illegal` / `#demo=fx` / `#demo=check` / `#demo=mate` 分别对应求助标记、
  拿子倾斜、防非法走法、吃子 / 将军 / 绝杀文字动画。

## 九、下一步（按优先级）

1. **把对局状态搬进数据库**：MySQL 建 `user / game / move / review` 四张表，`store.py` 换成 SQLAlchemy。
2. **用户体系**：注册登录、历史胜率、能力雷达图（按失误类型统计），闯关进度也要跟着用户走（现在 `SOLVED_PUZZLES` 只存在内存里，重启就清空）。
3. **复盘可视化增强**：棋盘上直接画引擎推荐着法的箭头、失误步标红。
4. **训练模式扩容**：开局库背诵、更多残局定式（题库扩到 30+ 题、按杀法分类：马后炮/双车错/铁门栓/重炮/闷宫）、每日一题。
5. **上云部署**：Nginx 反代 + systemd 守护 + 域名解析 + HTTPS。
6. **助教接大模型**：把 `coach.narrate()` 换成调用 LLM，输入仍是结构化事实，模型只负责措辞。

## 十、部署上线（答辩用 / 电脑关机也能访问）

完整步骤见 **[`deploy/DEPLOY.md`](deploy/DEPLOY.md)**，这里只留结论：

- **电脑关机 = 网站就没了**。想让别人用网址随时访问，必须把站点托管到一台常年在线的机器（云服务器），
  你自己的电脑只用来写代码和测试（保持 `127.0.0.1`，不做端口映射，这也是最安全的做法）。
- 选机：先试 Oracle Cloud 永久免费 ARM；要稳就用阿里云/腾讯云学生机（约 10~15 元/月）。
- `deploy/` 里已备好物料：`Dockerfile`（含健康检查）、`.dockerignore`、`xiangqi.service`（systemd，只监听回环 +
  基本加固）、`nginx-xiangqi.conf`（反代 + 静态直发 + gzip）、`DEPLOY.md`（三种托管方案、步骤、引擎替换、安全清单）。
- Linux 上 `engine/pikafish.exe` 跑不了，会自动退回内置简易 AI（功能全在、棋力弱）；
  换 Linux 版 `pikafish` + `pikafish.nnue` 才恢复满血棋力。

### 没有服务器、也不想花钱？（免费 PaaS，同样不需要你的电脑开机）

| 路线 | 操作 | 代价 |
|---|---|---|
| **Hugging Face Spaces**（推荐先试） | `pwsh -File deploy\make-hf-space.ps1` → 生成 `dist\hf-space` → New Space 选 **Docker** → 整个目录拖上去，App port 填 8000 | 免费 CPU 档，闲置会休眠，首开等 20~60s；无 Linux 皮卡鱼（走内置 AI） |
| **Render Blueprint** | 项目推到 GitHub → New → Blueprint → 选仓库，按 `deploy/render.yaml` 自动建服务 | 免费档 512MB / 0.1 CPU，闲置 15 分钟休眠；棋力同上 |

两条路都**不需要**你的电脑在线：代码在平台上跑，你关机、断网都不影响别人访问。
`run.py` 已支持平台注入的 `PORT` 环境变量（读到 PORT 就自动监听 `0.0.0.0`），所以不用改代码适配。

### 已选路线：git push → 静态托管（见 [`docs/deploy-git.md`](docs/deploy-git.md)）

上面几条都要跑 Python 后端；对"只有一台电脑、还必须关机"的情况，最省事也最安全的是**纯静态版 + Pages**：

- 本机只装**便携版 git**（`C:\Users\21937\Doubao\tools\PortableGit`，不写注册表、要管理员权限的步骤一律没有），
  仓库已 `git init` 并完成首个提交，分支 `main`。
- 日常更新一条命令：`.\tools\push.ps1 -Message "0.9.3 ..."`（自动快照 → 提交 → 推送）。
- 推上去后由 **Cloudflare Pages**（推荐，能设 COOP/COEP）或 **GitHub Pages** 发布 `web/` 目录；
  `.github/workflows/pages.yml` 已就位，`web/` 还不存在时会自动跳过。
- 纯静态版要做的改造（Python 逻辑 → JS + WASM 引擎）见 [`docs/plan-static.md`](docs/plan-static.md)。

### 纯静态版（`web/`，0.11.0 起用真引擎）

不需要 Python、不需要装引擎——**打开一个 HTML 就能下**，而且 0.11.0 起棋是**皮卡鱼 WebAssembly** 算的，所以能托管在 Pages 上。

```powershell
# 本地预览（任何静态服务器都行）
python -m http.server 8100 -d web
# 然后浏览器打开 http://127.0.0.1:8100/

# 自测（44 项断言）
node web/tests/core.test.mjs    # 规则 + 中文记谱（29 项）
node web/tests/game.test.mjs    # 对局 + AI + 复盘 + Facade（15 项）

# 引擎自检（Node 里直接跑 wasm，量各深度耗时）
node web/tests/engine.probe.cjs
```

| 模块 | 说明 |
|---|---|
| `web/core/rules.js` | 走法、将军/照面、合法着法、FEN、评估 |
| `web/core/notation.js` | 中文记谱 + 人话版 |
| `web/core/game.js` | 对局状态、AI 应手（可注入引擎选点）、悔棋、终局（三次重复 / 60 回合） |
| `web/core/engine.js` | 皮卡鱼封装：懒加载、搜索串行排队、就绪超时自动回落内置 AI |
| `web/js/engine-worker.js` | 引擎跑在 Web Worker 里，UCI 命令走它自带的 Asyncify 队列 |
| `web/core/ai.js` | 内置 Alpha-Beta + 静止搜索，**只作引擎不可用时的兜底** |
| `web/core/coach.js` / `explain.js` / `opening.js` | 复盘评分、AI 讲棋、20 种开局识别 |
| `web/core/store.js` | 棋谱存 `localStorage` |
| `web/js/local-api.js` | **API Facade**：把 `/api/*` 就地接管，前端 `app.js` 几乎不动 |

引擎线程模型：神经网络 `xiangqi-net.data`（4.66 MB gzip，解压 10.7 MB）下载一次后写进引擎虚拟文件系统，
里面是 `xiangqi-c07e94a5c7cb.nnue`（CC0，见 `web/vendor/kuihuafish/NNUE-LICENSE.md`）。
浏览器不给跨源隔离，所以用**单线程**版本；有 SIMD 加载 `kuihuafish.js`，否则回落 `kuihuafish-nosimd.js`，页面上有徽标。

这个 4.66 MB 的文件**不走本仓库**：实测 GitHub Pages 在这边只有 12 KB/s（下载要 6 分钟），
所以按线路表依次试 `cdn.jsdelivr.net` → `fastly/gcore.jsdelivr.net` → `unpkg` → 本站 `vendor/`，
每跳线路都有"6 秒没新字节就判死""6 秒内没下到 8% 就算太慢"两道闸门，谁快用谁。
胶水脚本和 `.wasm` 跟着网络文件的来源走（`locateFile`），全部失败才回落本站。

实测（本机 Edge，无头）：首次打开 24 秒就绪（含下载+解压+启动），第二次打开 0 秒（浏览器缓存）；
就绪后深度 8 约 30 ms、深度 14 约 230 ms；四档对手单步 60~230 ms，求助 7~230 ms。

引擎来源与许可：葵花鱼 KuihuaFish（Pikafish-2026-09-06 修改版 + Fairy-Stockfish 中国象棋 NNUE），
GPL-3.0，作者「小葵花下棋」（<https://kuihuaqi.cn>），上游源码 <https://github.com/official-pikafish/Pikafish>
与 <https://github.com/fairy-stockfish/Fairy-Stockfish>；完整补丁与编译说明见 `web/vendor/kuihuafish/SOURCE.md`。

残局闯关已在 0.12.0 迁入纯静态版：独立页面 `puzzle.html`，题库在 `web/core/puzzles.js`，
黑方由皮卡鱼最强防守、红方走后实时复核杀势，通关记录存浏览器 localStorage；手机端已做响应式适配。
0.16.0 起题库扩到 **30 道**，由 `tools/gen_puzzles.mjs` 用纯规则（全宽搜「≤N 步强制将死」）生成，
同一次生成同时写 `app/puzzles.py` 与 `web/core/puzzles.js`，两边题面永远一致。

翻棋（暗棋）在 0.16.0 上线：独立页面 `fanqi.html`，规则与 AI 全在 `web/core/banqi.js`（不依赖引擎，
纯 JS 毫秒级应手），界面在 `web/js/fanqi-page.js`；静态版和本机全栈版共用同一份代码，Pages 上可直接玩。
尚未迁：大模型讲棋。
胜率条仍用「子力 + 位置」快速估算：皮卡鱼的 cp 在中国象棋里尺度偏大（开局就 +400 上下、WDL 常报 1000/0/0，
原生 `pikafish.exe` 也这样），直接套 logistic 会一路显示"红方必胜"，所以只借它的**最佳着法与候选**做讲棋和求助。



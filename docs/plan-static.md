# 纯静态版改造方案（v1.0-static）

> 目标：把现在的「FastAPI 后端 + 服务端皮卡鱼」改造成**一个文件夹扔到静态托管就能用**的站点。
> 没有服务器、没有数据库、没有 Python 进程；别人任何时候打开网址都能下棋，我的电脑关机、断网都不影响。

## 一、为什么必须动架构

现在的算棋在服务端：`app/engine.py` 起 `pikafish.exe` 子进程，用 UCI 通信。这个进程只能跑在"某台在线的机器"上。
纯静态版把**同一个引擎换成 WebAssembly，跑在访问者的浏览器里**——算力从"我的电脑"变成"每个访客自己的 CPU"，
于是托管只需要发文件，任何 CDN/静态托管都能干，天然 7×24。

代价也很明确：**规则、状态机、记谱、讲棋、判题这些"后端逻辑"必须搬进前端**，因为不再有服务器替你校验。

## 二、目标架构

```
浏览器
├── index.html / puzzles.html          ← 现有页面，几乎原样
├── js/board3d.js  board.js  app.js     ← 现有渲染与交互，几乎原样（只把 api() 换成 Facade）
├── js/core/rules.js                   ← 移植 app/rules.py：走法生成、合法性、将军、困毙、60 回合、三次重复
├── js/core/game.js                    ← 移植 app/game.py：对局状态机、history、move_texts、check/capture、FEN
├── js/core/notation.js                ← 移植 app/notation.py：炮二平五 / 马8进7 / 前车进一
├── js/core/opening.js                 ← 移植 app/opening.py：开局识别（20+ 种前缀表）
├── js/core/explain.js                 ← 移植 app/explain.py：AI 讲棋（吃子/将军/出炮/过河…）
├── js/core/puzzles.js                 ← 移植 app/puzzles.py：7 道题库 + 判题规则（判题仍在引擎里跑）
├── js/core/store.js                   ← 替代 app/store.py：IndexedDB 存棋谱、localStorage 存闯关进度
├── js/api-facade.js                   ← 关键：保留 `/api/move` 这套"形状"，内部改成本地调用
└── js/engine/worker.js + *.wasm + nnue ← Web Worker 里跑 UCI（皮卡鱼 WASM）
```

## 三、三个关键设计决策（决定了改造量大小）

### 1. 用 Facade 保住前端调用形状，`app.js` 几乎不用重写

现在 `app.js` 里到处是：

```js
const st = await api("/api/move", { game_id: S.game.id, src, dst });
```

只要提供一个**签名完全相同**的 Facade，把这些路径映射到本地实现：

```js
// js/api-facade.js
export async function api(path, body) {
  switch (path) {
    case "/api/new":        return Game.newGame(body.side, body.level);
    case "/api/move":       return Game.move(body.game_id, body.src, body.dst);
    case "/api/undo":       return Game.undo(body.game_id);
    case "/api/hint":       return Engine.hint(body.game_id, body.depth);
    case "/api/eval":       return Engine.eval(body.game_id);
    case "/api/review":     return Review.run(body.game_id);
    case "/api/puzzle/start": ... case "/api/puzzle/hint": ...
    default: throw new Error("未知接口：" + path);
  }
}
```

`app.js` 里只需要把 `fetch` 版 `api()/apiGet()` 换成 `import { api, apiGet }`，业务代码（棋盘点击、动画、复盘、
讲棋条、闯记列表）**一行都不用动**。这是整个改造里最省事的一步，也是必须先做的地基。

### 2. 引擎走 Worker + UCI，选「单线程 SIMD」版本，绕开 COOP/COEP

- WASM 版皮卡鱼（社区把 Pikafish + 象棋 NNUE 编译成 WebAssembly，npm 上有 `xiaokuihua-engine-xiangqi`：
  单线程/多线程、SIMD/非 SIMD 都有，附 CC0 权重）对外仍是 **UCI 文本协议**，所以 `app/engine.py`
  里那套 `uci / isready / position fen / go depth N / info … score cp|mate / bestmove` 的解析逻辑**能原样搬**。
- 多线程（pthreads）版需要页面带 `Cross-Origin-Opener-Policy: same-origin` 和
  `Cross-Origin-Embedder-Policy: require-corp` 两个响应头，**GitHub Pages 没法自定义响应头**；
  Cloudflare Pages 可以用 `_headers` 文件加上。为了"哪都能托管"，先上**单线程 SIMD 版**，接口留好线程数开关。
- Worker 里持有引擎实例，主线程只发 `{cmd:"go", depth, multipv}` 收 `{best, lines[], mate, wdl}`。
  必须放 Worker：否则算棋期间 UI 会卡死，连棋子动画都不动。

### 3. 数据落本地：顺带把"闯关进度"这个老问题解决了

- `data/games/*.json` → IndexedDB（`store.js`，键 = 对局 id，值 = 着法数组 + 结果 + 时间）。
- `SOLVED_PUZZLES`（现在只在内存，重启清空）→ `localStorage['solved_puzzles']`，**首次实现持久化**。
- 再加一个"导出 PGN / 复制局面链接（FEN 放 hash）"，同学之间能互相发棋谱，答辩演示也好用。

## 四、模块对照表（Python → JS）

| Python（行数） | 目标 | 难点 / 注意 |
|---|---|---|
| `rules.py` 273 | `core/rules.js` | 走法生成要逐条对齐：蹩马腿、塞象眼、炮翻山、将帅照面、九宫限制、过河兵；**现有 `tools/selftest.py` 的用例可直接当验收** |
| `game.py` 238 | `core/game.js` | `move_texts[]` 的字段（`text/plain/capture/check/fen/from/to`）一个都不能少，前端全靠它弹字和回放 |
| `notation.py` 103 | `core/notation.js` | 中文记谱最绕（前后子、同列兵、进退平、黑方用阿拉伯数字）；`tools/test_notation.py` 17 条用例搬成 node 测试 |
| `opening.py` 63 | `core/opening.js` | 纯字符串前缀表，直接搬；`test_opening.py` 12 条用例 |
| `explain.py` 95 | `core/explain.js` | 纯规则生成人话，直接搬；`test_explain.py` 9 条用例 |
| `coach.py` 122 | `core/coach.js` | 复盘点评（亏损分→分级、点评句），逻辑简单 |
| `puzzles.py` 63 | `core/puzzles.js` | 题库是纯数据，直接转；判题改成"让引擎报 mate 是否仍 > 0" |
| `store.py` 47 | `core/store.js` | IndexedDB 版，注意首次建库版本号 |
| `engine.py` 229 | `engine/worker.js` | UCI 解析逻辑照搬，把 `subprocess` 换成 WASM 实例 |
| `ai_builtin.py` 112 | `engine/builtin.js` | **可以不移植**：WASM 引擎本身就是降级后的兜底，没必要再维护一个弱 AI |
| `main.py` 289 | `api-facade.js` | 路由映射 + 参数校验；把 FastAPI 的 `HTTPException` 变成 `throw new Error(中文消息)` |

结论：**要移植约 1000 行 Python 的纯逻辑，前端 2250 行基本不动。**

## 五、目录与构建

新增一个 `web/` 目录，零构建（原生 ES Module，不起打包器、不引框架）：

```
web/
├── index.html  puzzles.html
├── css/style.css
├── js/  app.js  api-facade.js  core/*.js  engine/worker.js  vendor/three.min.js
├── engine/  pikafish-single-simd.wasm  xiangqi.nnue（gzip ~11MB）
├── sw.js                    # Service Worker：缓存 wasm/nnue/静态资源，二次打开秒开
├── _headers                 # Cloudflare Pages 用：COOP/COEP（将来开多线程才需要）
└── 404.html
```

## 六、里程碑（每步都能看到东西，随时能停）

| 里程碑 | 内容 | 验收 |
|---|---|---|
| **M1 地基** | `rules.js` + `game.js` + `notation.js`；`api-facade` 接上，AI 先走内置随机/贪心；两个页面能自己下完一局 | node 跑规则/记谱用例全绿；页面能走完整局、能判绝杀 |
| **M2 引擎** | WASM 下载 + Worker + UCI 解析；难度四档（depth/MultiPV/窗口/走亏棋概率照搬） | 有真棋力；胜率条和"引擎看好"恢复 |
| **M3 助教** | `opening.js`/`explain.js`/`coach.js`；复盘、讲棋、开局识别全部回来 | 复盘/讲棋文案与现在一致（对照现有截图） |
| **M4 闯关与存储** | `puzzles.js` + 判题（引擎 mate 复核）+ IndexedDB/localStorage | 7 题通得过、进度重启不丢 |
| **M5 部署收尾** | Service Worker、首次加载进度条、Cloudflare Pages 上线、README 换说明 | 别人用手机 4G 打开能下棋；断网二次打开可用（PWA） |

工作量：M1 最重（规则 1:1 对齐），M2 次之（引擎接入），M3~M5 基本是搬运 + 调优。

## 七、部署（两个免费选项）

| 平台 | 地址形态 | 关键点 |
|---|---|---|
| **Cloudflare Pages**（推荐） | `xiangqi.pages.dev` + 可绑自己域名 | 免费、全球 CDN、可放 `_headers`；构建就填"无/静态"，输出目录 `web/` |
| **GitHub Pages** | `<用户名>.github.io/xiangqi` | 最简单，但**不能自定义响应头**（所以只能单线程引擎）；仓库要公开 |

两者都不需要你的电脑在线，也不产生任何常驻进程。

## 八、风险与对策

| 风险 | 说明 | 对策 |
|---|---|---|
| **GPL 合规** | Pikafish 及其 WASM 移植都是 GPL-3.0；站点分发 WASM 引擎属于分发二进制 | 站点里放 `engine/LICENSE` + `engine/SOURCE.md`（写明上游仓库与编译来源），项目本身开源；论文致谢里注明。毕设使用完全没问题，别装作自己写的引擎 |
| 首屏体积 | wasm ~1~2MB + 权重 ~11MB（gzip） | 加载进度条 + Service Worker 缓存；先出棋盘再后台加载引擎（引擎没就绪时按钮显示"引擎加载中"） |
| 移动端内存 | 低端机 11MB 权重 + WASM 堆可能吃紧 | Worker 里设 `Hash 64~128`；`navigator.deviceMemory` 低时降 depth |
| 单线程算力 | 大约相当于一台老笔记本，深度 14 会明显慢 | 难度档位按"毫秒预算"而不是固定 depth（`go movetime`），保证每步 0.5~2s 内出结果 |
| Safari 兼容 | iOS 对 WASM SIMD 支持较新 | 提供非 SIMD 版兜底（社区包里有），特性检测切换 |
| 移植 bug | 规则/记谱错一个分支就会"莫名非法走法" | 用现有 Python 测试用例做 JS 对照测试；两边对同一批 FEN 跑同一批着法，diff 结果 |

## 九、后端版怎么办

保留，不删。目录结构变成：

```
xiangqi/
├── app/ static/ engine/ tools/ ...   ← 现在这套（服务端皮卡鱼，答辩讲"本地/服务器部署"）
└── web/                               ← 纯静态版（公网展示、手机访问、离线可用）
```

两套共用同一份棋盘/3D/交互体验，答辩时可以讲"同一产品两种形态：服务端引擎版 + 浏览器 WASM 版"，
这比"只有一个能跑在自己电脑上的网站"更像一个完整的工程。

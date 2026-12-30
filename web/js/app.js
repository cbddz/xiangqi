/* 交互层：对弈流程、棋子动画、实时胜率、复盘面板 */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // 0.8.0 起拆成两个页面：index.html = AI 对弈，puzzles.html = 残局闯关。
  // 两页共用这一份脚本，靠 <body data-page="puzzle"> 区分；页面里没有的元素一律跳过，
  // 所以同一个函数在对弈页和闯关页都能正常跑。
  const PAGE = ((document.body && document.body.dataset.page) || "game") === "puzzle" ? "puzzle" : "game";
  const isPuzzlePage = PAGE === "puzzle";

  const canvas = $("board");

  // 优先走 3D（three.js）；WebGL 不可用时自动退回 board.js 的 2D 渲染
  const R3 = (window.XQ3D && window.XQ3D.init(canvas)) ? window.XQ3D : null;
  let ctx = null;
  if (!R3) {
    ctx = canvas.getContext("2d");
    canvas.width = Xiangqi.W;
    canvas.height = Xiangqi.H;
  }

  const S = {
    game: null,
    selected: null,
    targets: [],
    flip: false,
    preview: null,
    previewLabel: "",
    previewIdx: 0,      // 回放：当前看到第几步（0 = 开局前）
    previewLast: null,  // 回放时高亮的那一手（{from,to}）
    busy: false,
    animating: false,
    liftK: 1,
    review: null,
    hints: [],          // 求助候选：[{src,dst,text}]，第 0 个最推荐
    hintPhase: 0,
    hintTimer: null,
    skipAnim: false,    // 演示/截图模式：跳过动画，直接落到最终局面
    evalData: null,     // 最近一次 /api/eval 的结果（AI 讲棋要读 best_why）
    puzzles: null,      // 残局闯关列表
    solved: [],         // 已通关题号
    puzzleFilter: 0,    // 当前只看的档位（0 = 全部）
  };

  const SIDE_NAME = { r: "红方", b: "黑方" };
  // 对手 AI 强度文案（跟求助深度是两件事：这里只影响 AI 走什么棋）
  const LEVEL_NAME = { 1: "入门", 2: "初级", 3: "中级", 4: "高级" };

  // ------------------------------------------------------------ 工具
  // 静态版（GitHub Pages / Cloudflare Pages）：window.XQ_LOCAL 由 js/local-api.js 注入，
  // 所有 /api/* 调用就地换成浏览器内的 JS 计算，前端这一层完全不用改。
  async function api(path, body) {
    if (window.XQ_LOCAL) return window.XQ_LOCAL.handle(path, body || {});
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const data = await res.json();
        msg = data.detail || msg;
      } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    return res.json();
  }

  async function apiGet(path) {
    if (window.XQ_LOCAL) return window.XQ_LOCAL.get(path);
    const res = await fetch(path);
    if (!res.ok) throw new Error(res.statusText);
    return res.json();
  }

  // 慢动作演示：地址栏加 #slowmo 动画放慢 10 倍，加 #slowmo=40 可自定义倍数（便于观察/录屏）
  const SLOW = (function () {
    const m = /slowmo(?:=(\d+))?/.exec(location.hash || "");
    if (!m) return 1;
    return m[1] ? Math.max(1, parseInt(m[1], 10)) : 10;
  })();

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  // ------------------------------------------------------------ 音效（0.6.4 起全部关掉）
  // 试过两套方案都被否决：0.6.0 的程序合成音「太假」，0.6.3 的生成式人声+实录木击「不自然、不好听」。
  // 结论：这一版不留任何声音——不预加载音频、不建 Audio 对象、顶栏也不给开关，
  // 反馈全部交给视觉（棋子动作 + 棋盘中央的「吃」「将军」文字动画）。
  // 音频素材文件仍保留在 static/audio/ 下（无人引用），将来想再试可以直接接回去。

  // 棋盘中央的文字动画（吃 / 将军 / 将死），hold=true 时停在原地便于截图
  let fxTimer = null;
  function showFx(text, kind, hold) {
    const layer = $("fxLayer");
    if (!layer) return;
    layer.innerHTML = "";
    const el = document.createElement("div");
    el.className = "fx-text" + (kind ? " " + kind : "") + (hold ? " hold" : "");
    el.textContent = text;
    layer.appendChild(el);
    if (fxTimer) clearTimeout(fxTimer);
    if (!hold) {
      fxTimer = setTimeout(() => {
        layer.innerHTML = "";
        fxTimer = null;
      }, 1200);
    }
  }

  function clearFx() {
    const layer = $("fxLayer");
    if (layer) layer.innerHTML = "";
    if (fxTimer) {
      clearTimeout(fxTimer);
      fxTimer = null;
    }
  }

  // 等中央文字真的消失（fx 动画约 1.2 秒，showFx 到点把容器清空）
  function fxGone() {
    return new Promise((resolve) => {
      const layer = $("fxLayer");
      const t0 = Date.now();
      const tick = () => {
        if (!layer || !layer.firstChild) {
          // 再留 70ms 的空白，眼睛来得及确认「字没了」才看到对方落子
          setTimeout(resolve, 70);
          return;
        }
        if (Date.now() - t0 > 1800) return resolve();  // 兜底，绝不让对局卡死
        setTimeout(tick, 50);
      };
      tick();
    });
  }

  // ------------------------------------------------------------ 小工具
  // 轻提示：借用状态栏显示一句话，几秒后自动恢复，替代打断式的系统弹窗
  let flashTimer = null;
  let flashSeq = 0;          // 每来一条新提示就 +1，旧定时器只清自己那条，不会把新提示擦掉
  function flashStatus(text, ms) {
    const bar = $("statusBar");
    const my = ++flashSeq;
    bar.className = "status-bar warn";
    bar.textContent = text;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashTimer = null;
      if (my === flashSeq) renderStatus();
    }, ms || 2800);
  }

  // 某颗棋子当前所有合法落点（来自后端 legal_by_square，唯一权威来源）
  function legalTargets(sq) {
    if (!sq) return [];
    const map = (S.game && S.game.legal_by_square) || {};
    return (map[sq[0] + "," + sq[1]] || []).map((p) => [p[0], p[1]]);
  }

  function isLegalMove(src, dst) {
    return legalTargets(src).some(([r, c]) => r === dst[0] && c === dst[1]);
  }

  function stopHintPulse() {
    if (S.hintTimer) {
      clearInterval(S.hintTimer);
      S.hintTimer = null;
    }
  }

  function clearHints() {
    stopHintPulse();
    S.hints = [];
    S.hintPhase = 0;
  }

  // 求助标记脉动：只在高亮存在时开定时器，落子/悔棋后立刻停掉
  function startHintPulse() {
    stopHintPulse();
    if (!R3 || !S.hints.length) return;
    S.hintTimer = setInterval(() => {
      S.hintPhase = (S.hintPhase + 0.07) % 1;
      renderBoard();
    }, 90);
  }

  function applyLocal(board, move) {
    const nb = board.map((row) => row.slice());
    const [fr, fc] = move.from;
    const [tr, tc] = move.to;
    nb[tr][tc] = nb[fr][fc];
    nb[fr][fc] = null;
    return nb;
  }

  function resultText(st) {
    // 对外一律说「绝杀」：比「将死」顺口，也更像棋迷的说法
    const reason = st.reason === "将死" ? "绝杀" : st.reason;
    if (st.status === "draw") return "和棋 —— " + reason;
    const winner = st.status === "red_win" ? "红方" : "黑方";
    const iWin = (st.status === "red_win") === (st.player_side === "r");
    return winner + "胜 —— " + (iWin ? "你" : "AI") + "（" + reason + "）";
  }

  // ------------------------------------------------------------ 渲染
  function renderBoard(over) {
    const st = S.game;
    const board = (over && over.board)
      ? over.board
      : (S.preview ? Xiangqi.parseFen(S.preview)
        : (st ? st.board : Xiangqi.parseFen(Xiangqi.START_FEN)));

    const base = {
      board: board,
      flip: S.flip,
      selected: S.preview ? null : S.selected,
      liftK: S.liftK,
      targets: S.preview ? [] : S.targets,
      hints: S.preview ? [] : S.hints,
      hintPhase: S.hintPhase,
      lastMove: S.preview ? S.previewLast : (st ? st.last_move : null),
      checkSquare: S.preview ? null : (st ? st.check_square : null),
    };
    if (over) Object.assign(base, over);

    if (R3) {
      R3.frame(base);
      return;
    }
    Xiangqi.draw(ctx, base);
  }

  function renderStatus() {
    const bar = $("statusBar");
    bar.className = "status-bar";
    const st = S.game;

    if (S.preview) {
      bar.textContent = "回放中：" + S.previewLabel +
        "（← → 逐步，Home/End 首末，Esc 或「回到当前局面」继续对弈）";
      bar.classList.add("warn");
      return;
    }
    if (!st) {
      bar.textContent = isPuzzlePage ? "从右侧题目列表挑一道开始：红方先走，把黑将绝杀" : "点击「新对局」开始";
      return;
    }
    if (S.animating) {
      bar.textContent = "行棋中…";
      return;
    }
    if (S.busy) {
      bar.textContent = "AI 思考中…";
      bar.classList.add("warn");
      return;
    }
    if (st.status !== "playing") {
      bar.textContent = resultText(st);
      bar.classList.add("over");
      return;
    }
    let text = SIDE_NAME[st.side] + "行棋";
    text += st.turn === "player" ? "（你）" : "（AI）";
    if (st.in_check) {
      text += " · 将军！";
      bar.classList.add("warn");
    }
    bar.textContent = text;
  }

  function renderSideTags() {
    const st = S.game;
    const topSide = S.flip ? "r" : "b";
    const bottomSide = S.flip ? "b" : "r";
    const label = (side) => {
      if (st && side === st.player_side) return SIDE_NAME[side] + " · 你";
      // 还没开题（闯关页刚进来或刚返回列表）：不写“AI”，免得误以为已经在跟电脑下
      if (!st) return SIDE_NAME[side] + (isPuzzlePage ? (side === "r" ? " · 你" : " · 对手") : " · AI");
      // 闯关里黑方是引擎最强防守，不显示「初级/高级」这类对弈难度名，避免误解
      if (st.puzzle && side !== st.player_side) return SIDE_NAME[side] + " · 引擎防守";
      return SIDE_NAME[side] + " · AI" + (st.level ? "（" + (LEVEL_NAME[st.level] || "") + "）" : "");
    };
    const activeSide = S.preview ? null : (st && st.status === "playing" ? st.side : null);
    const top = $("tagTop");
    const bottom = $("tagBottom");
    top.textContent = label(topSide);
    bottom.textContent = label(bottomSide);
    top.className = "side-tag top " + (topSide === "r" ? "red" : "black") +
      (activeSide === topSide ? " active" : "");
    bottom.className = "side-tag bottom " + (bottomSide === "r" ? "red" : "black") +
      (activeSide === bottomSide ? " active" : "");
  }

  function renderMoves(moveTexts) {
    const list = $("moveList");
    list.innerHTML = "";
    if (!moveTexts || !moveTexts.length) {
      list.innerHTML = '<li class="empty">还没开始</li>';
      return;
    }
    let row = null;
    moveTexts.forEach((m, i) => {
      if (i % 2 === 0) {
        row = document.createElement("li");
        row.className = "no";
        row.textContent = (i / 2 + 1) + ".";
        list.appendChild(row);
      }
      const cell = document.createElement("li");
      cell.className = "mv " + (m.side === "r" ? "red" : "black") +
        (S.previewIdx === i + 1 ? " cur" : "");
      cell.textContent = m.text;
      // 悬停显示白话版：红炮：二路 → 五路（横走 3 格）
      if (m.plain) cell.title = m.plain + "（点击回看这一步）";
      // 点任意一手 → 直接看「这一步走完」的局面（第 N 步就是第 N 步之后，不再错一位）
      cell.addEventListener("click", () => previewTo(i + 1));
      list.appendChild(cell);
    });
    list.scrollTop = list.scrollHeight;
  }

  // ------------------------------------------------------------ 逐步回看
  // 约定：previewTo(n) 显示的是「第 n 手走完」之后的局面（n=0 为开局前），
  // 这样点第 2 步看到的就是第 2 步的落子结果，不会再错一位。
  function previewTo(ply) {
    const st = S.game;
    if (!st || !st.move_texts || !st.move_texts.length) return;
    const total = st.move_texts.length;
    const n = Math.max(0, Math.min(total, ply | 0));
    S.previewIdx = n;
    S.selected = null;
    S.targets = [];
    S.hints = [];
    stopHintPulse();
    if (n === 0) {
      S.preview = st.start_fen || Xiangqi.START_FEN;
      S.previewLast = null;
      S.previewLabel = "开局前";
    } else {
      const m = st.move_texts[n - 1];
      S.preview = m.fen;
      S.previewLast = m.from ? { from: m.from, to: m.to } : null;
      S.previewLabel = "第 " + n + " 步 · " + (m.side === "r" ? "红" : "黑") + " " + m.text;
    }
    renderAll();
    // 复盘面板里的同一手也跟着高亮、并显示这步的评分
    const steps = (S.review && S.review.steps) || [];
    const rl = $("reviewList");
    if (rl) {
      steps.forEach((s) => {
        const li = rl.children[s.ply - 1];
        if (li) li.classList.toggle("cur", s.ply === n);
      });
    }
    const step = steps[n - 1];
    if (step) highlightEval(step);
    if (n > 0) scrollMoveIntoView(n);
  }

  function scrollMoveIntoView(n) {
    const list = $("moveList");
    if (!list) return;
    const idx = (n - 1) * 2 + 1;   // 每回合两个格子，前面还有一个序号格
    const cell = list.children[idx];
    if (cell && cell.scrollIntoView) cell.scrollIntoView({ block: "nearest" });
  }

  function previewStep(delta) {
    const st = S.game;
    const total = st && st.move_texts ? st.move_texts.length : 0;
    if (!total) return;
    if (!S.preview) {           // 尚未进入回放：→ 从头开始，← 直接看最后一手
      previewTo(delta > 0 ? 1 : total);
      return;
    }
    previewTo(S.previewIdx + delta);
  }

  function renderAll() {
    renderBoard();
    renderStatus();
    renderSideTags();
    const st = S.game;
    renderMoves(st ? st.move_texts : []);
    renderOpening(st);
    renderCoach();
    // 对弈页才有的按钮：闯关页没有这些元素，取不到就跳过
    const setDis = (id, v) => { const el = $(id); if (el) el.disabled = v; };
    setDis("btnUndo", !(st && st.move_texts.length) || S.busy || !!S.preview);
    setDis("btnHint", !(st && st.status === "playing" && st.turn === "player") || !!S.preview || S.busy);
    setDis("btnResign", !(st && st.status === "playing"));
    setDis("btnReview", !(st && st.move_texts.length));
    const inPuzzle = !!(st && st.puzzle);
    if ($("btnPuzzleHint")) $("btnPuzzleHint").disabled = !inPuzzle;
    if ($("btnPuzzleExit")) $("btnPuzzleExit").disabled = !inPuzzle;
    // 回放导航按钮：到头就置灰
    const total = st && st.move_texts ? st.move_texts.length : 0;
    const nav = { prev: previewStep.bind(null, -1), next: previewStep.bind(null, 1) };
    const first = $("btnFirst");
    if (first) {
      first.disabled = !total || (!!S.preview && S.previewIdx === 0);
      $("btnPrev").disabled = !total;
      $("btnNext").disabled = !total || (!!S.preview && S.previewIdx >= total);
      $("btnLast").disabled = !total || (!!S.preview && S.previewIdx >= total);
      $("btnPrev").onclick = nav.prev;
      $("btnNext").onclick = nav.next;
      $("btnFirst").onclick = () => previewTo(0);
      $("btnLast").onclick = () => previewTo(total);
    }
  }

  // 开局识别结果：显示在棋谱卡片标题右侧，没有识别到就隐藏
  function renderOpening(st) {
    const el = $("openingTag");
    if (!el) return;
    const o = st && st.opening;
    if (!o) {
      el.textContent = "";
      el.classList.add("hidden");
      el.title = "";
      return;
    }
    el.classList.remove("hidden");
    el.textContent = "开局：" + o.name;
    el.title = o.note + "（按前 " + o.plies + " 手识别）";
  }

  // ------------------------------------------------------------ 残局闯关
  const LEVEL_TEXT = { 1: "一步杀", 2: "两步杀", 3: "三步杀" };

  async function loadPuzzles() {
    try {
      const d = await apiGet("/api/puzzle/list");
      S.puzzles = d.puzzles || [];
      S.solved = d.solved || [];
      renderPuzzles();
    } catch (err) {
      const list = $("puzzleList");
      if (list) list.innerHTML = '<li class="empty">题库加载失败</li>';
    }
  }

  function renderPuzzles() {
    const list = $("puzzleList");
    const levels = $("puzzleLevels");
    if (!list) return;
    const ps = S.puzzles || [];
    if (!ps.length) {
      list.innerHTML = '<li class="empty">暂无题目</li>';
      if (levels) levels.innerHTML = "";
      return;
    }
    // 按难度分组统计，让人一眼看出从哪档练起；点档位可以只看这一档
    const byLv = {};
    ps.forEach((p) => { byLv[p.level] = (byLv[p.level] || 0) + 1; });
    const filter = S.puzzleFilter || 0;
    if (levels) {
      const chips = Object.keys(byLv).sort().map((k) => {
        const done = ps.filter((p) => p.level == k && S.solved.indexOf(p.id) >= 0).length;
        return '<button class="lv' + (filter == k ? " on" : "") + '" data-lv="' + k + '">' +
          (LEVEL_TEXT[k] || "杀法") + "<span>" + done + "/" + byLv[k] + "</span></button>";
      }).join("");
      levels.innerHTML = '<button class="lv' + (filter ? "" : " on") + '" data-lv="0">全部<span>' +
        S.solved.filter((id) => ps.some((p) => p.id === id)).length + "/" + ps.length + "</span></button>" + chips;
      levels.querySelectorAll("button.lv").forEach((b) => {
        b.onclick = () => {
          S.puzzleFilter = Number(b.dataset.lv) || 0;
          renderPuzzles();
        };
      });
    }
    const curId = S.game && S.game.puzzle ? S.game.puzzle.id : "";
    const shown = filter ? ps.filter((p) => p.level == filter) : ps;
    list.innerHTML = "";
    let lastLv = null;
    shown.forEach((p) => {
      // 一道道往下排太糊，按档位插一行小标题（一步杀 / 两步杀 / 三步杀）
      if (p.level !== lastLv) {
        lastLv = p.level;
        const head = document.createElement("li");
        head.className = "pz-group";
        const done = ps.filter((q) => q.level === p.level && S.solved.indexOf(q.id) >= 0).length;
        head.innerHTML = "<span>" + (LEVEL_TEXT[p.level] || "杀法") + "</span><span class=\"pz-gcount\">" +
          done + "/" + byLv[p.level] + "</span>";
        head.title = "这一档共 " + byLv[p.level] + " 道，已通关 " + done + " 道";
        list.appendChild(head);
      }
      const li = document.createElement("li");
      const done = S.solved.indexOf(p.id) >= 0;
      li.className = (done ? "done " : "") + (p.id === curId ? "active" : "");
      li.innerHTML = '<span class="pidx">' + p.id + "</span>" +
        '<span class="pname">' + p.name + "</span>" +
        '<span class="pmeta">' + p.mate + " 手</span>";
      li.title = "点这道题开始闯关（走错会重置本题）";
      li.addEventListener("click", () => startPuzzle(p.id));
      list.appendChild(li);
    });
  }

  async function startPuzzle(pid) {
    if (S.busy || S.animating) return;
    S.busy = true;
    renderStatus();
    try {
      const st = await api("/api/puzzle/start", { id: pid });
      S.game = st;
      S.selected = null;
      S.targets = [];
      S.preview = null;
      S.previewLast = null;
      S.previewIdx = 0;
      S.review = null;
      S.flip = false;
      clearHints();
      clearFx();
      if ($("reviewCard")) $("reviewCard").classList.add("hidden");
      resetEval();
      renderAll();
      renderPuzzles();
      refreshEval();
      flashStatus("闯关开始：" + st.puzzle.name + "（红方先走，把黑将绝杀）", 4000);
    } catch (err) {
      alert("开始闯关失败：" + err.message);
    } finally {
      S.busy = false;
      renderAll();
    }
  }

  async function puzzleHint() {
    const st = S.game;
    if (!st || !st.puzzle) {
      flashStatus("点一道残局题才能用提示");
      return;
    }
    try {
      const d = await api("/api/puzzle/hint", { game_id: st.id });
      // 首着直接标到棋盘上：选中源子 + 只留这一步的落点
      S.hints = [{ src: d.src, dst: d.dst, text: d.move }];
      S.selected = d.src.slice();
      S.targets = legalTargets(d.src);
      S.liftK = 1;
      renderBoard();
      startHintPulse();
      const bar = $("statusBar");
      bar.className = "status-bar warn";
      flashStatus("提示：" + d.tip + " ｜ 首着 " + d.move + "（" + d.mate + " 步杀）", 12000);
    } catch (err) {
      flashStatus("提示失败：" + err.message);
    }
  }

  async function puzzleExit() {
    if (!S.game || !S.game.puzzle) return;
    if (isPuzzlePage) {
      // 闯关页独立成一个界面：退出本题＝回到题目列表，不用新建普通对局
      S.game = null;
      S.selected = null;
      S.targets = [];
      S.preview = null;
      S.previewLast = null;
      S.previewIdx = 0;
      S.review = null;
      clearHints();
      clearFx();
      resetEval();
      renderAll();
      renderPuzzles();
      flashStatus("已退出本题，从右侧列表挑下一道（走完再退会自动重置）", 3200);
      return;
    }
    await newGame();
  }

  // ------------------------------------------------------------ AI 讲棋
  // 把引擎的候选着法翻译成一句人话：这步在吃子 / 将军 / 抢先 / 出子 / 占中路……
  function renderCoach() {
    const body = $("coachBody");
    const tag = $("coachTag");
    if (!body) return;
    const st = S.game;
    if (!st) {
      if (tag) tag.textContent = "";
      body.textContent = "开局后，这里会解释引擎推荐的着法是什么意思（吃子、将军、抢先、出子…）。";
      return;
    }
    const lines = [];
    if (S.preview) {
      // 回放时讲棋条也跟着走：显示这一手的助教点评
      if (tag) tag.textContent = "回放中";
      const step = ((S.review && S.review.steps) || [])[S.previewIdx - 1];
      body.innerHTML = "<b>" + (S.previewLabel || "开局前") + "</b>" +
        (step ? "：" + (step.comment || ("亏损 " + step.loss + " 分")) : "（还没复盘，先点「复盘」看点评）");
      return;
    }
    if (st.puzzle) {
      if (tag) tag.textContent = "闯关模式 · " + (LEVEL_TEXT[st.puzzle.level] || "杀法");
      lines.push("<b>" + st.puzzle.name + "</b>：" + (st.puzzle.tip || "") +
        (st.puzzle_moves_left ? "（大约 " + st.puzzle_moves_left + " 步内成杀）" : ""));
    } else if (tag) {
      tag.textContent = S.preview ? "回放中" : "这一步为什么这么走";
    }

    const d = S.evalData;
    if (d && d.best_text && d.best_why && !S.preview) {
      lines.push("<b>引擎建议</b> <span class=\"why-move\">" + d.best_text + "</span>：" +
        d.best_why + (d.advantage ? " <span class=\"why-score\">（" + d.advantage + "）</span>" : ""));
    }
    if (st.last_why && st.last_move && !S.preview) {
      const who = st.move_texts.length ? (st.move_texts[st.move_texts.length - 1].side === st.player_side ? "你" : "AI") : "";
      const txt = st.move_texts.length ? st.move_texts[st.move_texts.length - 1].text : "";
      lines.push("<b>" + who + "刚走</b> <span class=\"why-move\">" + txt + "</span>：" + st.last_why);
    }
    body.innerHTML = lines.length ? lines.join("<br>") : "现在没有可分析的内容。";
  }

  // ------------------------------------------------------------ 动画
  function playPickup() {
    const t0 = performance.now();
    const D = 150 * SLOW;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / D);
      S.liftK = easeOutCubic(t);
      renderBoard();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function animateMove(boardFrom, boardTo, move) {
    if (S.skipAnim) {
      renderBoard({
        board: boardTo, lastMove: null, checkSquare: null,
        selected: null, targets: [], hints: S.hints,
      });
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const [fr, fc] = move.from;
      const [tr, tc] = move.to;
      const ch = boardFrom[fr][fc];
      const captured = boardFrom[tr][tc];
      const p0 = Xiangqi.xy(fr, fc, S.flip);
      const p1 = Xiangqi.xy(tr, tc, S.flip);
      const D1 = 250 * SLOW;   // 运子
      const D2 = 170 * SLOW;   // 落子回弹
      const t0 = performance.now();
      let landed = false;

      const base = {
        lastMove: null,
        checkSquare: null,
        selected: null,
        targets: [],
      };

      const step = (now) => {
        const e = now - t0;
        if (e < D1) {
          const k = easeOutCubic(e / D1);
          if (R3) {
            // 3D：沿真实世界坐标的抛物线运子，被吃子原地缩小淡出
            const p = R3.arcPos(fr, fc, tr, tc, S.flip, k);
            // 正俯视下"抬高"看不出来，用"略微变大 + 影子拉开"来表达棋子被拿在手里
            const lift = Math.sin(Math.PI * k);
            const ghosts = [{ ch: ch, x: p.x, y: p.y, z: p.z, scale: 1 + 0.11 * lift }];
            if (captured) {
              const cw = R3.cellToWorld(tr, tc, S.flip);
              ghosts.push({
                ch: captured, x: cw.x, z: cw.z, y: R3.PIECE_H / 2,
                scale: 1 - 0.25 * k, alpha: 1 - 0.9 * k,
              });
            }
            R3.frame(Object.assign({}, base, {
              board: boardFrom,
              flip: S.flip,
              hide: [[fr, fc], [tr, tc]],
              ghosts: ghosts,
            }));
          } else {
            const x = p0[0] + (p1[0] - p0[0]) * k;
            const y = p0[1] + (p1[1] - p0[1]) * k - Math.sin(Math.PI * k) * 16;
            const extra = [{ x: x, y: y, ch: ch, scale: 1.14 }];
            if (captured) {
              extra.push({ x: p1[0], y: p1[1], ch: captured, scale: 1 - 0.12 * k, alpha: 1 - 0.85 * k });
            }
            renderBoard(Object.assign({}, base, {
              board: boardFrom,
              hide: [[fr, fc], [tr, tc]],
              extra: extra,
            }));
          }
          requestAnimationFrame(step);
        } else if (e < D1 + D2) {
          const k = (e - D1) / D2;
          if (!landed) {
            landed = true;      // 落子：中心文字统一在后端返回后弹（将军优先于吃子），这里不再单独弹「吃」
          }
          if (R3) {
            const w = R3.cellToWorld(tr, tc, S.flip);
            R3.frame(Object.assign({}, base, {
              board: boardTo,
              flip: S.flip,
              hide: [[tr, tc]],
              ghosts: [{
                ch: ch, x: w.x, z: w.z,
                y: R3.PIECE_H / 2 + 0.17 * (1 - easeOutCubic(k)),
                scale: 1.1 - 0.1 * easeOutCubic(k),
              }],
              impact: { x: w.x, z: w.z, k: k },
            }));
          } else {
            const s = 1.16 - 0.16 * easeOutCubic(k);
            renderBoard(Object.assign({}, base, {
              board: boardTo,
              hide: [[tr, tc]],
              extra: [{ x: p1[0], y: p1[1], ch: ch, scale: s }],
              impact: { x: p1[0], y: p1[1], k: k },
            }));
          }
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }

  // ------------------------------------------------------------ 实时胜率
  let evalToken = 0;

  async function refreshEval() {
    if (!S.game || S.preview) return;
    const my = ++evalToken;
    try {
      const d = await api("/api/eval", { game_id: S.game.id });
      if (my !== evalToken) return;
      renderEval(d);
    } catch (e) {
      /* 静默失败，不打断对弈 */
    }
  }

  function renderEval(d) {
    S.evalData = d;
    const wr = Math.max(0, Math.min(100, d.winrate));
    const leftPct = Math.round(wr);          // 先取整再算另一边，避免 54% + 47% = 101
    $("evalFill").style.width = wr + "%";
    $("evalLeft").textContent = "红 " + leftPct + "%";
    $("evalRight").textContent = (100 - leftPct) + "% 黑";
    $("evalAdv").textContent = d.advantage || "";
    const best = $("evalBest");
    if (d.best_text && d.source === "pikafish") {
      best.textContent = "引擎看好：" + d.best_text;
    } else {
      best.textContent = "";
    }
    // 胜/和/负明细：解释为什么不是 50/50（和棋按半分折算，开局和棋概率本来就高）
    const wdl = $("evalWdl");
    if (wdl) {
      if (d.wdl) {
        wdl.textContent = "红胜 " + d.wdl[0].toFixed(1) + "% ｜ 和 " +
          d.wdl[1].toFixed(1) + "% ｜ 黑胜 " + d.wdl[2].toFixed(1) + "%";
      } else {
        wdl.textContent = "（引擎没给胜平负概率，按分值拟合）";
      }
    }
    renderCoach();
  }

  function resetEval() {
    evalToken++;              // 作废还在路上的 /api/eval 响应，免得清空后又被旧结果填回去
    $("evalFill").style.width = "50%";
    $("evalLeft").textContent = "红 50%";
    $("evalRight").textContent = "50% 黑";
    $("evalAdv").textContent = "";
    $("evalBest").textContent = "";
    if ($("evalWdl")) $("evalWdl").textContent = "";
    S.evalData = null;
    renderCoach();
  }

  // ------------------------------------------------------------ 对弈
  async function newGame() {
    const sideSel = $("selSide");
    const lvSel = $("selLevel");
    const side = sideSel ? sideSel.value : "r";
    const level = lvSel ? parseInt(lvSel.value, 10) : 2;
    S.busy = true;
    renderStatus();
    try {
      const st = await api("/api/new", { side: side, level: level });
      S.game = st;
      S.selected = null;
      S.targets = [];
      S.preview = null;
      S.previewLast = null;
      S.previewIdx = 0;
      S.review = null;
      S.flip = st.player_side === "b";
      clearHints();
      clearFx();
      if ($("reviewCard")) $("reviewCard").classList.add("hidden");
      resetEval();
      renderAll();
      refreshEval();
    } catch (err) {
      alert("新建对局失败：" + err.message);
    } finally {
      S.busy = false;
      renderAll();
      renderPuzzles();
    }
  }

  async function doMove(src, dst) {
    if (!S.game || S.animating) return;
    // 兜底校验：只有「这颗棋子的合法落点」才发请求，从根上杜绝"非法走法"弹窗
    if (!isLegalMove(src, dst)) {
      flashStatus("这不是这颗棋子的合法落点，已取消");
      return;
    }
    clearHints();
    const before = S.game.board;
    const move = { from: src, to: dst };
    const after = applyLocal(before, move);
    const stepsBefore = S.game.move_texts.length;

    S.selected = null;
    S.targets = [];
    S.busy = true;
    S.animating = true;
    renderAll();

    const req = api("/api/move", { game_id: S.game.id, src: src, dst: dst, defer: true });
    await animateMove(before, after, move);

    let st;
    try {
      st = await req;
    } catch (err) {
      S.busy = false;
      S.animating = false;
      flashStatus("走子失败：" + err.message);
      renderAll();
      return;
    }

    // 0.15.0：先把玩家这步写进界面（棋谱、胜率立刻更新），再播中心文字。
    // 以前要等 AI 应手返回才一起刷，玩家自己的着法会晚一两秒才出现在棋谱里。
    S.game = st;
    renderAll();
    refreshEval();

    // 中心文字一次只弹一个：这步同时吃子 + 将军时，只弹「将军」（画面更干净，也不抢重点）
    const mine = st.move_texts[stepsBefore];
    const myCheck = !!(mine && mine.check);
    const fxKind = myCheck ? "check" : (mine && mine.capture ? "eat" : "");
    if (fxKind) showFx(myCheck ? "将军" : "吃", fxKind);

    // 0.15.0：等「将军 / 吃」在屏幕中央消失之后，才让 AI 走下一步。
    // 以前 AI 在同一个请求里就走完了，将军两个字刚跳出来对方已经应完手，观感很别扭。
    if (st.await_ai) {
      if (fxKind) await fxGone();
      let ai;
      try {
        ai = await api("/api/ai", { game_id: S.game.id, quick: !!fxKind });
      } catch (err) {
        S.game = st;
        S.busy = false;
        S.animating = false;
        flashStatus("AI 应手失败：" + err.message);
        renderAll();
        return;
      }
      // AI 应手也走一遍动画
      if (ai.last_move && ai.move_texts.length > stepsBefore + 1) {
        await animateMove(st.board, ai.board, { from: ai.last_move.from, to: ai.last_move.to });
      }
      st = ai;
    }

    S.game = st;
    S.busy = false;
    S.animating = false;
    renderAll();
    refreshEval();

    // 闯关判题：通关 / 还在杀势 / 走丢了（后端会把题目重置）
    if (st.puzzle_result) {
      if (st.puzzle_result === "win") {
        showFx("绝杀", "over");
        flashStatus((st.puzzle_msg || "通关！").replace("将死", "绝杀"), 6000);
        if (S.solved.indexOf(st.puzzle.id) < 0) S.solved.push(st.puzzle.id);
      } else if (st.puzzle_result === "fail") {
        S.selected = null;
        S.targets = [];
        clearHints();
        flashStatus(st.puzzle_msg || "这步不行，已重置本题", 5000);
        renderAll();
      } else {
        flashStatus(st.puzzle_msg || "还在杀势上", 4000);
      }
      renderPuzzles();
      refreshEval();
      return;
    }

    if (st.status !== "playing") {
      // 终局：绝杀 / 困毙 / 认输 / 和棋，屏幕中间来一下（只出文字，没有声音）
      const over = st.status === "draw" ? "和棋" :
        (st.reason === "将死" ? "绝杀" : (st.reason.indexOf("困毙") >= 0 ? "困毙" : "认输"));
      showFx(over, "over");
      refreshGames();
    } else if (st.in_check && !myCheck) {
      // 将军：只在真的将军时提醒，别每步都喊；自己刚将军过就不再重复弹一次
      showFx("将军", "check");
    }
  }

  async function undo() {
    if (!S.game || S.animating) return;
    S.busy = true;
    renderStatus();
    try {
      const st = await api("/api/undo", { game_id: S.game.id });
      S.game = st;
      S.selected = null;
      S.targets = [];
      clearHints();
      clearFx();
      renderAll();
      refreshEval();
    } catch (err) {
      alert("悔棋失败：" + err.message);
    } finally {
      S.busy = false;
      renderAll();
    }
  }

  async function resign() {
    if (!S.game || !confirm("确定认输？")) return;
    try {
      const st = await api("/api/resign", { game_id: S.game.id });
      S.game = st;
      renderAll();
      refreshEval();
      refreshGames();
    } catch (err) {
      alert("操作失败：" + err.message);
    }
  }

  async function hint() {
    if (!S.game) return;
    const btnH = $("btnHint");
    if (btnH) btnH.disabled = true;
    try {
      const depth = parseInt(($("selHintDepth") || {}).value, 10) || 10;
      const data = await api("/api/hint", { game_id: S.game.id, depth: depth });
      const hints = (data.hints || []).filter((h) => h && h.src && h.dst);
      if (!hints.length) {
        flashStatus("当前局面没有可走的棋");
        return;
      }
      // 同一个落点只留最推荐的那一条（两条都指向同一格时，点它就走最优的那步）
      const seenDst = {};
      const marks = hints.filter((h) => {
        const k = h.dst[0] + "," + h.dst[1];
        if (seenDst[k]) return false;
        seenDst[k] = true;
        return true;
      });
      S.hints = marks;
      const best = hints[0];
      S.selected = best.src.slice();
      S.targets = legalTargets(best.src);   // 落点只放这颗棋子真正的合法点
      S.liftK = 1;
      renderBoard();
      startHintPulse();
      const others = hints.slice(1).map((h) => h.text);
      const bar = $("statusBar");
      bar.className = "status-bar warn";
      bar.textContent = "最推荐：" + best.text +
        (others.length ? " ｜ 备选：" + others.join(" / ") + "（棋盘上暗金色标记）" : "");
    } catch (err) {
      flashStatus("求助失败：" + err.message);
    } finally {
      const st = S.game;
      if (btnH) btnH.disabled = !(st && st.status === "playing" && st.turn === "player") || !!S.preview || S.busy;
    }
  }

  // ------------------------------------------------------------ 复盘
  async function review() {
    if (!S.game || !S.game.move_texts.length) return;
    const btnR = $("btnReview");
    if (btnR) { btnR.disabled = true; btnR.textContent = "分析中…"; }
    try {
      const data = await api("/api/review", { game_id: S.game.id });
      S.review = data;
      renderReview(data);
      if ($("reviewCard")) $("reviewCard").classList.remove("hidden");
    } catch (err) {
      alert("复盘失败：" + err.message);
    } finally {
      if (btnR) { btnR.disabled = false; btnR.textContent = "复盘"; }
    }
  }

  function renderReview(data) {
    const s = data.summary;
    $("reviewSummary").innerHTML = [
      ["准确率", s.accuracy + "%"],
      ["好棋", s.good],
      ["失误", s.blunder],
      ["平均亏损", s.avg_loss],
    ].map(([k, v]) => '<div class="stat"><b>' + v + "</b><span>" + k + "</span></div>").join("");

    const list = $("reviewList");
    list.innerHTML = "";
    data.steps.forEach((step) => {
      const li = document.createElement("li");
      li.innerHTML =
        '<span class="idx">' + step.ply + '</span>' +
        '<span class="tag ' + step.css + '">' + step.tag + "</span>" +
        '<span class="txt">' + step.text +
        '<span class="cmt">' + (step.comment || "亏损 " + step.loss + " 分") + "</span></span>";
      if (step.plain) li.title = step.plain;
      li.addEventListener("click", () => {
        // 第 N 步 → 看第 N 步走完的局面（原来用的是 fen_before，导致每次都慢一手）
        previewTo(step.ply);
        highlightEval(step);
      });
      list.appendChild(li);
    });
  }

  function highlightEval(step) {
    const loss = Math.max(0, Math.min(3000, step.loss));
    $("evalAdv").textContent = "这步亏损 " + loss + " 分";
    $("evalBest").textContent = step.comment || "";
  }

  function backLive() {
    S.preview = null;
    S.previewLast = null;
    S.previewIdx = 0;
    S.previewLabel = "";
    renderAll();
    const steps = (S.review && S.review.steps) || [];
    const rl = $("reviewList");
    if (rl) {
      steps.forEach((s) => {
        const li = rl.children[s.ply - 1];
        if (li) li.classList.remove("cur");
      });
    }
    refreshEval();
  }

  // ------------------------------------------------------------ 棋谱列表
  async function refreshGames() {
    const list = $("gameList");
    if (!list) return;                  // 闯关页没有「历史棋谱」卡，直接跳过
    try {
      const data = await apiGet("/api/games");
      list.innerHTML = "";
      if (!data.games.length) {
        list.innerHTML = '<li class="empty">暂无</li>';
        return;
      }
      data.games.forEach((g) => {
        const li = document.createElement("li");
        // 老棋谱存盘时写的还是「将死」，这里统一显示成「绝杀」
        const res = (g.result_text || "进行中").replace("将死", "绝杀");
        li.innerHTML = "<span class=\"game-res\">" + res + "</span>" +
          '<span class="t">' + (g.created || "").slice(5, 16) + "</span>";
        li.addEventListener("click", () => loadRecord(g.id));

        const del = document.createElement("button");
        del.type = "button";
        del.className = "game-del";
        del.textContent = "删除";
        del.title = "删除这局棋谱";
        del.addEventListener("click", async (e) => {
          e.stopPropagation();
          if (!confirm("确定删除这局棋谱？")) return;
          try {
            await api("/api/games/delete", { id: g.id });
            await refreshGames();
          } catch (err) {
            alert("删除失败：" + err.message);
          }
        });
        li.appendChild(del);
        list.appendChild(li);
      });
    } catch (err) {
      /* 静默 */
    }
  }

  async function loadRecord(id) {
    try {
      const rec = await apiGet("/api/games/" + id);
      alert("棋谱：" + (rec.result_text || "") + "\n共 " + (rec.moves || []).length + " 步（回放功能下一步接）");
    } catch (err) {
      alert("读取棋谱失败：" + err.message);
    }
  }

  // ------------------------------------------------------------ 点击
  function handleClick(r, c) {
    if (S.busy || S.animating || S.preview || !S.game) return;
    if (S.game.status !== "playing" || S.game.turn !== "player") return;

    const key = r + "," + c;
    const legalMap = S.game.legal_by_square || {};
    const mine = legalMap[key] && legalMap[key].length;

    // 1）点的是当前选中棋子的合法落点：走子
    if (S.selected && isLegalMove(S.selected, [r, c])) {
      doMove([S.selected[0], S.selected[1]], [r, c]);
      return;
    }

    // 2）再点一次同一颗棋子：取消选中
    if (S.selected && S.selected[0] === r && S.selected[1] === c) {
      S.selected = null;
      S.targets = [];
      S.liftK = 1;
      renderBoard();
      return;
    }

    // 3）点的是自己的另一颗棋子：换选它（求助标记保留，方便对比）
    if (mine) {
      S.selected = [r, c];
      S.targets = legalTargets([r, c]);
      S.liftK = 1;
      renderBoard();
      playPickup();
      return;
    }

    // 4）求助状态下点到「别的棋子的推荐落点」：直接按那条推荐走，绝不发非法请求
    const hintAt = (S.hints || []).find((h) => h.dst[0] === r && h.dst[1] === c);
    if (hintAt) {
      if (isLegalMove(hintAt.src, hintAt.dst)) {
        doMove(hintAt.src.slice(), hintAt.dst.slice());
        return;
      }
      clearHints();
    }

    // 5）点了走不到的空点：只提示一句，取消选中，不弹窗、不打后端
    if (S.selected) {
      flashStatus("这颗棋子走不到这里，已取消选中");
      S.selected = null;
      S.targets = [];
      S.liftK = 1;
      renderBoard();
    }
  }

  canvas.addEventListener("click", (e) => {
    if (S.busy || S.animating || S.preview || !S.game) return;
    if (S.game.status !== "playing" || S.game.turn !== "player") return;

    let hit = null;
    if (R3) {
      hit = R3.pick(e);
    } else {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const px = (e.clientX - rect.left) * scaleX;
      const py = (e.clientY - rect.top) * scaleY;
      hit = Xiangqi.hitTest(px, py, S.flip);
    }
    if (!hit) return;
    handleClick(hit[0], hit[1]);
  });

  // ------------------------------------------------------------ 初始化
  // 引擎徽标：静态版是浏览器里的皮卡鱼 WASM，加载时要显示进度（神经网络 4.7 MB）
  function renderEngineBadge(st) {
    const el = $("engineBadge");
    if (!el) return;
    if (!st || st.phase === "idle") {
      el.innerHTML = '<span class="engine-label">AI 引擎：</span><strong>皮卡鱼 WASM</strong>（准备中）';
      return;
    }
    if (st.phase === "ready") {
      el.innerHTML = '<span class="engine-label">AI 引擎：</span><strong>皮卡鱼 WASM</strong>'
        + (st.simd ? '<span class="engine-tag">SIMD</span>' : '<span class="engine-tag">通用</span>');
      el.title = "皮卡鱼（KuihuaFish）单线程 WebAssembly，全部计算在本机浏览器里完成，局面不会上传";
      return;
    }
    if (st.phase === "error") {
      el.innerHTML = '<span class="engine-label">AI 引擎：</span><strong>已回落内置 AI</strong>';
      el.title = st.error || "引擎加载失败";
      return;
    }
    const pct = st.progress == null ? "" : " " + st.progress + "%";
    el.innerHTML = '<span class="engine-label">AI 引擎：</span><strong>皮卡鱼加载中' + pct + '</strong>';
    el.title = (st.message || "") + "｜首次打开要下 4.7MB 神经网络，下完就存浏览器缓存，以后秒开；没下完时先由内置 AI 顶着";
  }

  async function loadMeta() {
    try {
      const m = await apiGet("/api/meta");
      if (window.XQ_LOCAL) {
        renderEngineBadge(window.XQ_LOCAL.engineStatus ? window.XQ_LOCAL.engineStatus() : null);
        window.addEventListener("xq-engine", (e) => renderEngineBadge(e.detail));
      } else {
        $("engineBadge").innerHTML = m.ai === "pikafish"
          ? "AI 引擎：<strong>Pikafish</strong>（已加载）"
          : "AI 引擎：<strong>内置简易版</strong>（放入 engine/pikafish.exe 即升级）";
      }
    } catch (e) {
      $("engineBadge").textContent = "引擎状态未知";
    }
  }

  // 按钮绑定：两个页面各有关心的一组，缺哪个就跳过（throw 不了的写法，保证任一页都能启动）
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
  on("btnNew", newGame);
  on("btnUndo", undo);
  on("btnResign", resign);
  on("btnHint", hint);
  on("btnReview", review);
  on("btnBackLive", backLive);
  on("btnRefreshGames", refreshGames);
  on("btnPuzzleHint", puzzleHint);
  on("btnPuzzleExit", puzzleExit);

  // 键盘回看：← → 逐步、Home/End 首末、Esc 回到当前对局
  // （输入框/下拉框里按方向键时不抢键，避免干扰选择难度）
  document.addEventListener("keydown", (e) => {
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const st = S.game;
    if (!st || !st.move_texts.length) return;
    if (e.key === "Escape") {
      if (S.preview) { e.preventDefault(); backLive(); }
      return;
    }
    if (["ArrowLeft", "ArrowRight", "Home", "End"].indexOf(e.key) < 0) return;
    e.preventDefault();
    if (e.key === "ArrowLeft") previewStep(-1);
    else if (e.key === "ArrowRight") previewStep(1);
    else if (e.key === "Home") previewTo(0);
    else previewTo(st.move_texts.length);
  });

  loadMeta();
  renderAll();
  refreshGames();      // 闯关页没有「历史棋谱」卡，函数内部会直接返回
  loadPuzzles();       // 对弈页没有题目列表，同样安全跳过

  // 登录/退出/棋谱入库后自动刷新历史列表
  window.addEventListener("xq-auth-change", refreshGames);
  window.addEventListener("xq-games-changed", refreshGames);

  // 调试入口：浏览器控制台可直接读写对局状态，方便排查与自动化测试
  window.__XQ = {
    state: S, board: Xiangqi, api: api, refreshEval: refreshEval,
    click: handleClick, hint: hint, newGame: newGame,
    fx: showFx, previewTo: previewTo, previewStep: previewStep, backLive: backLive,
  };

  // 演示/自检入口（只认地址栏 hash，正常访问不受影响）：
  //   #demo=hint     开局后自动点一次「求助」，展示推荐落点标记
  //   #demo=tilt     开局后选中一颗炮，展示"拿起并倾斜"的棋子
  //   #demo=illegal  开局 → 求助 → 先选别的棋子，再点一个走不到的点，验证只提示不弹窗
  //   #demo=pgn      自动走几手，用来检查棋谱是不是中文记谱（炮二平五 这种）
  //   #demo=review   走几手后自动点「复盘」，看助教点评里的记谱
  //   #demo=replay   走几手 + 复盘后，直接回看到第 2 手（检查"点第 N 步 = 第 N 步之后"）
  //   #demo=puzzle   直接开第一道残局（闯关页 /puzzle 默认就是这个行为）
  const DEMO = (/demo=([a-z]+)/.exec(location.hash || "") || [])[1] || "";
  const DEMO_SEQ = [[7, 7, 7, 4], [9, 1, 7, 2], [9, 7, 7, 6], [6, 6, 5, 6]];
  async function demoSeq() {
    for (const item of DEMO_SEQ) {
      if (!S.game || S.game.status !== "playing" || S.game.turn !== "player") break;
      if (!isLegalMove([item[0], item[1]], [item[2], item[3]])) break;
      await doMove([item[0], item[1]], [item[2], item[3]]);
    }
  }
  if (DEMO) {
    S.skipAnim = true;      // 无头截图时 rAF 不推进，动画会卡在"行棋中"，演示模式直接跳过
    (async () => {
      // 闯关页（或 #demo=puzzle）：直接开第一道题，不用先建普通对局
      if (isPuzzlePage || DEMO === "puzzle") {
        if (!S.puzzles) await loadPuzzles();
        const first = (S.puzzles || [])[0];
        if (!first) return;
        await startPuzzle(first.id);
        await puzzleHint();          // 顺手把「提示」也展示出来
        if (DEMO === "back") await puzzleExit();   // 验证「返回列表」：题目列表恢复可选、棋盘回到待选状态
        return;
      }
      await newGame();
      if (!S.game) return;
      if (DEMO === "coach") {
        await demoSeq();
        await refreshEval();           // 讲棋条：引擎建议 + 刚走这步的点评
      } else if (DEMO === "hint") {
        await hint();
      } else if (DEMO === "start") {
        await refreshEval();          // 只开局，用于看开局的胜平负明细
      } else if (DEMO === "pgn") {
        await demoSeq();
      } else if (DEMO === "review") {
        await demoSeq();
        await review();
      } else if (DEMO === "replay") {
        await demoSeq();
        await review();
        previewTo(2);              // 验证"点第 2 步 = 第 2 步走完之后的局面"
      } else if (DEMO === "fx") {
        showFx("吃", "eat", true);
      } else if (DEMO === "check") {
        showFx("将军", "check", true);
      } else if (DEMO === "mate") {
        showFx("绝杀", "over", true);
      } else if (DEMO === "tilt") {
        S.selected = [7, 1];
        S.targets = legalTargets([7, 1]);
        S.liftK = 1;
        renderBoard();
      } else if (DEMO === "illegal") {
        await hint();
        S.selected = [9, 7];
        S.targets = legalTargets([9, 7]);
        S.liftK = 1;
        renderBoard();
        handleClick(5, 4);      // 马走不到的中心点
        flashStatus("这个点马走不到，只提示、不弹窗、不请求后端", 60000);
      }
    })();
  }
})();

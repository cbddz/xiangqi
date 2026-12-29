/* 棋盘渲染层：只管画，不含规则逻辑（规则在服务端） */
(function (global) {
  "use strict";

  const CELL = 62;
  const MARGIN = 40;
  const COLS = 9;
  const ROWS = 10;
  const PIECE_R = 26;

  const W = MARGIN * 2 + CELL * (COLS - 1);
  const H = MARGIN * 2 + CELL * (ROWS - 1);

  const START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";

  const RED_CHAR = { K: "帅", A: "仕", B: "相", N: "马", R: "车", C: "炮", P: "兵" };
  const BLACK_CHAR = { K: "将", A: "士", B: "象", N: "马", R: "车", C: "炮", P: "卒" };

  function parseFen(fen) {
    const rows = fen.trim().split(/\s+/)[0].split("/");
    const board = [];
    for (const row of rows) {
      const line = [];
      for (const ch of row) {
        if (ch >= "1" && ch <= "9") {
          for (let i = 0; i < parseInt(ch, 10); i += 1) line.push(null);
        } else {
          line.push(ch);
        }
      }
      board.push(line);
    }
    while (board.length < ROWS) board.push(new Array(COLS).fill(null));
    return board;
  }

  function pieceChar(ch) {
    const map = ch === ch.toUpperCase() ? RED_CHAR : BLACK_CHAR;
    return map[ch.toUpperCase()] || ch;
  }

  function isRed(ch) {
    return ch === ch.toUpperCase();
  }

  function xy(r, c, flip) {
    const rr = flip ? ROWS - 1 - r : r;
    const cc = flip ? COLS - 1 - c : c;
    return [MARGIN + cc * CELL, MARGIN + rr * CELL];
  }

  function hitTest(px, py, flip) {
    let c = Math.round((px - MARGIN) / CELL);
    let r = Math.round((py - MARGIN) / CELL);
    if (flip) {
      r = ROWS - 1 - r;
      c = COLS - 1 - c;
    }
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    const p = xy(r, c, flip);
    if (Math.hypot(px - p[0], py - p[1]) > CELL * 0.58) return null;
    return [r, c];
  }

  function line(ctx, x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function paintBackground(ctx) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#f4e2ba");
    g.addColorStop(0.5, "#edd6a8");
    g.addColorStop(1, "#e3c58f");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.strokeStyle = "#8a5a2b";
    ctx.lineWidth = 1;
    for (let i = 0; i < 26; i += 1) {
      const y = (i * 47) % H;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(W * 0.3, y + 6, W * 0.6, y - 6, W, y + 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGrid(ctx) {
    const x0 = MARGIN;
    const y0 = MARGIN;
    const x1 = MARGIN + (COLS - 1) * CELL;
    const y1 = MARGIN + (ROWS - 1) * CELL;

    ctx.strokeStyle = "#7a5230";
    ctx.lineWidth = 1.4;

    ctx.strokeRect(x0 - 7, y0 - 7, x1 - x0 + 14, y1 - y0 + 14);
    ctx.lineWidth = 1.1;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);

    for (let r = 0; r < ROWS; r += 1) line(ctx, x0, y0 + r * CELL, x1, y0 + r * CELL);

    for (let c = 0; c < COLS; c += 1) {
      const x = x0 + c * CELL;
      if (c === 0 || c === COLS - 1) {
        line(ctx, x, y0, x, y1);
      } else {
        line(ctx, x, y0, x, y0 + 4 * CELL);
        line(ctx, x, y0 + 5 * CELL, x, y1);
      }
    }

    line(ctx, x0 + 3 * CELL, y0, x0 + 5 * CELL, y0 + 2 * CELL);
    line(ctx, x0 + 5 * CELL, y0, x0 + 3 * CELL, y0 + 2 * CELL);
    line(ctx, x0 + 3 * CELL, y0 + 7 * CELL, x0 + 5 * CELL, y0 + 9 * CELL);
    line(ctx, x0 + 5 * CELL, y0 + 7 * CELL, x0 + 3 * CELL, y0 + 9 * CELL);

    const marks = [[2, 1], [2, 7], [7, 1], [7, 7],
                   [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
                   [6, 0], [6, 2], [6, 4], [6, 6], [6, 8]];
    ctx.lineWidth = 1.2;
    marks.forEach(([r, cc]) => {
      const [x, y] = xy(r, cc, false);
      const d = 5, gap = 4;
      for (const sx of [-1, 1]) {
        if ((cc === 0 && sx === -1) || (cc === 8 && sx === 1)) continue;
        line(ctx, x + sx * gap, y - gap, x + sx * (gap + d), y - gap - d);
        line(ctx, x + sx * gap, y + gap, x + sx * (gap + d), y + gap + d);
      }
    });

    ctx.save();
    ctx.fillStyle = "rgba(122, 82, 48, .62)";
    ctx.font = "26px 'KaiTi', 'STKaiti', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const midY = y0 + 4.5 * CELL;
    ctx.fillText("楚   河", x0 + 2 * CELL, midY);
    ctx.fillText("漢   界", x0 + 6 * CELL, midY);
    ctx.restore();
  }

  function drawLabels(ctx, flip) {
    const x0 = MARGIN;
    const y0 = MARGIN;
    const x1 = MARGIN + (COLS - 1) * CELL;
    const y1 = MARGIN + (ROWS - 1) * CELL;
    const redNums = ["九", "八", "七", "六", "五", "四", "三", "二", "一"];
    const blackNums = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

    ctx.save();
    ctx.fillStyle = "rgba(122, 82, 48, .75)";
    ctx.font = "12px 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let c = 0; c < COLS; c += 1) {
      const x = x0 + c * CELL;
      const bottom = flip ? blackNums[c] : redNums[c];
      const top = flip ? redNums[COLS - 1 - c] : blackNums[c];
      ctx.fillText(bottom, x, y1 + 22);
      ctx.fillText(top, x, y0 - 22);
    }
    ctx.restore();
  }

  /** 棋子材质配色：受光面 / 固有色 / 暗部 / 侧壁 / 圆角描边 */
  const PALETTE = {
    red: {
      hi: "#f08a7c", mid: "#cf3b3f", low: "#8a1220", wall: "#4d0910",
      rimHi: "rgba(255, 231, 219, .8)", rimLo: "rgba(52, 0, 6, .55)",
      text: "#fffdf6", emboss: "rgba(60, 0, 4, .7)",
    },
    black: {
      hi: "#8b95a9", mid: "#333c4e", low: "#070b13", wall: "#03050a",
      rimHi: "rgba(208, 224, 246, .55)", rimLo: "rgba(0, 0, 0, .65)",
      text: "#fdfcf7", emboss: "rgba(0, 0, 0, .78)",
    },
  };

  /**
   * 单颗棋子：伪 3D 立体渲染（投影 + 侧壁厚度 + 拱形顶面 + 左上高光 + 刻字浮雕）。
   * scale：拿起 / 飞行时的放大；alpha：被吃时的淡出。
   */
  function drawPiece(ctx, x, y, ch, scale, alpha) {
    const s = scale === undefined ? 1 : scale;
    const a = alpha === undefined ? 1 : alpha;
    const red = isRed(ch);
    const p = red ? PALETTE.red : PALETTE.black;
    const R = PIECE_R;
    const T = 4.2;                    // 棋子视觉厚度
    // 抬起高度 0~1.3：越高投影越大越淡，产生离地感
    const h = Math.max(0, Math.min(1.3, (s - 1) / 0.14));

    // 1) 棋盘上的投影
    const shR = R * (0.96 + 0.16 * h);
    ctx.save();
    ctx.globalAlpha = a * (0.36 - 0.18 * h);
    ctx.translate(x, y + 4 + 18 * h);
    ctx.scale(1, 0.38);
    const sg = ctx.createRadialGradient(0, 0, shR * 0.18, 0, 0, shR);
    sg.addColorStop(0, "rgba(36, 20, 4, 1)");
    sg.addColorStop(0.62, "rgba(36, 20, 4, .7)");
    sg.addColorStop(1, "rgba(36, 20, 4, 0)");
    ctx.beginPath();
    ctx.arc(0, 0, shR, 0, Math.PI * 2);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    if (s !== 1) ctx.scale(s, s);

    // 2) 侧壁：向下偏移一个厚度的同半径圆，露出来的月牙就是厚度
    const wallG = ctx.createLinearGradient(0, R * 0.3, 0, R + T);
    wallG.addColorStop(0, p.low);
    wallG.addColorStop(0.55, p.wall);
    wallG.addColorStop(1, p.wall);
    ctx.beginPath();
    ctx.arc(0, T, R, 0, Math.PI * 2);
    ctx.fillStyle = wallG;
    ctx.fill();

    // 下沿环境反光
    ctx.beginPath();
    ctx.arc(0, T, R - 1.4, 0.16 * Math.PI, 0.84 * Math.PI);
    ctx.strokeStyle = "rgba(255, 240, 220, .14)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // 3) 顶面：拱形径向渐变（光源在左上）
    const topG = ctx.createRadialGradient(-R * 0.34, -R * 0.46, R * 0.05, 0, 0, R * 1.06);
    topG.addColorStop(0, p.hi);
    topG.addColorStop(0.42, p.mid);
    topG.addColorStop(0.82, p.low);
    topG.addColorStop(1, p.wall);
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fillStyle = topG;
    ctx.fill();

    // 4) 倒角：上半圈受光、下半圈压暗
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, R - 0.9, Math.PI * 1.04, Math.PI * 1.96);
    ctx.strokeStyle = p.rimHi;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, R - 0.9, Math.PI * 0.06, Math.PI * 0.94);
    ctx.strokeStyle = p.rimLo;
    ctx.stroke();

    // 5) 内圈刻线：做成凹陷的双色细环
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, R - 5.5, Math.PI * 1.02, Math.PI * 1.98);
    ctx.strokeStyle = "rgba(0, 0, 0, .22)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, R - 5.5, Math.PI * 0.02, Math.PI * 0.98);
    ctx.strokeStyle = "rgba(255, 245, 232, .15)";
    ctx.stroke();

    // 6) 顶面油润高光
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R - 1.5, 0, Math.PI * 2);
    ctx.clip();
    const glG = ctx.createRadialGradient(-R * 0.36, -R * 0.46, R * 0.03, -R * 0.32, -R * 0.4, R * 0.62);
    glG.addColorStop(0, "rgba(255, 255, 255, .36)");
    glG.addColorStop(0.4, "rgba(255, 255, 255, .09)");
    glG.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glG;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();

    // 7) 刻字浮雕：先压暗边，再上白字
    const txt = pieceChar(ch);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 27px 'KaiTi', 'STKaiti', 'SimSun', serif";
    ctx.fillStyle = p.emboss;
    ctx.fillText(txt, 0.6, -1.2);
    ctx.fillStyle = p.text;
    ctx.shadowColor = p.emboss;
    ctx.shadowBlur = 1.6;
    ctx.shadowOffsetY = 1.2;
    ctx.fillText(txt, 0, 0.5);

    ctx.restore();
  }

  function markSquare(ctx, x, y, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 3;
    const s = PIECE_R + 3;
    const d = 8;
    const corners = [
      [-s, -s, 1, 1], [s, -s, -1, 1], [-s, s, 1, -1], [s, s, -1, -1],
    ];
    corners.forEach(([ox, oy, sx, sy]) => {
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy + sy * d);
      ctx.lineTo(x + ox, y + oy);
      ctx.lineTo(x + ox + sx * d, y + oy);
      ctx.stroke();
    });
    ctx.restore();
  }

  /**
   * 绘制整盘。
   * opts: board, flip, selected, liftK, targets, lastMove, checkSquare,
   *       hide:[[r,c]], extra:[{x,y,ch,scale,alpha}], impact:{x,y,k}
   */
  function draw(ctx, opts) {
    const o = opts || {};
    const board = (o.board || parseFen(START_FEN));
    const flip = !!o.flip;

    const hideSet = new Set((o.hide || []).map((p) => p[0] + "," + p[1]));

    ctx.clearRect(0, 0, W, H);
    paintBackground(ctx);
    drawGrid(ctx);
    drawLabels(ctx, flip);

    if (o.lastMove) {
      const p1 = xy(o.lastMove.from[0], o.lastMove.from[1], flip);
      const p2 = xy(o.lastMove.to[0], o.lastMove.to[1], flip);
      markSquare(ctx, p1[0], p1[1], "rgba(216, 168, 69, .55)", 2);
      markSquare(ctx, p2[0], p2[1], "rgba(216, 168, 69, .95)", 3);
    }

    if (o.targets && o.targets.length) {
      o.targets.forEach(([tr, tc]) => {
        const [x, y] = xy(tr, tc, flip);
        const occupied = board[tr] && board[tr][tc];
        ctx.save();
        if (occupied) {
          ctx.beginPath();
          ctx.arc(x, y, PIECE_R + 5, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(200, 70, 60, .9)";
          ctx.lineWidth = 3;
          ctx.setLineDash([6, 4]);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(x, y, 8, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(60, 130, 90, .75)";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255, 255, 255, .85)";
          ctx.fill();
        }
        ctx.restore();
      });
    }

    // 选中的棋子"被拿起"：抬起一点、放大一点
    let sel = null;
    if (o.selected) {
      const sk = o.selected[0] + "," + o.selected[1];
      if (!hideSet.has(sk) && board[o.selected[0]] && board[o.selected[0]][o.selected[1]]) {
        const k = o.liftK === undefined ? 1 : o.liftK;
        const p = xy(o.selected[0], o.selected[1], flip);
        sel = {
          r: o.selected[0], c: o.selected[1],
          x: p[0], y: p[1] - 8 * k,
          scale: 1 + 0.12 * k,
        };
      }
    }

    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const ch = board[r] && board[r][c];
        if (!ch) continue;
        if (hideSet.has(r + "," + c)) continue;
        if (sel && sel.r === r && sel.c === c) continue;
        const [x, y] = xy(r, c, flip);
        drawPiece(ctx, x, y, ch, 1, 1);
      }
    }

    if (sel) drawPiece(ctx, sel.x, sel.y, board[sel.r][sel.c], sel.scale, 1);

    if (o.extra) {
      o.extra.forEach((p) => {
        drawPiece(ctx, p.x, p.y, p.ch, p.scale || 1, p.alpha === undefined ? 1 : p.alpha);
      });
    }

    // 落子冲击波
    if (o.impact) {
      const k = Math.max(0, Math.min(1, o.impact.k));
      ctx.save();
      ctx.beginPath();
      ctx.arc(o.impact.x, o.impact.y, PIECE_R + 3 + 18 * k, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 232, 170, " + (0.6 * (1 - k)).toFixed(3) + ")";
      ctx.lineWidth = 3.5 * (1 - k * 0.5);
      ctx.stroke();
      ctx.restore();
    }

    if (o.checkSquare) {
      const [x, y] = xy(o.checkSquare[0], o.checkSquare[1], flip);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, PIECE_R + 6, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 208, 74, .95)";
      ctx.lineWidth = 4;
      ctx.shadowColor = "rgba(255, 170, 40, .95)";
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.restore();
    }

    if (sel) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, PIECE_R * sel.scale + 4, 0, Math.PI * 2);
      ctx.strokeStyle = "#f0c45e";
      ctx.lineWidth = 3;
      ctx.shadowColor = "rgba(240, 196, 94, .85)";
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.restore();
    }
  }

  global.Xiangqi = {
    W, H, CELL, MARGIN, ROWS, COLS, PIECE_R, START_FEN,
    parseFen, draw, hitTest, xy, pieceChar,
  };
})(window);

/* 3D 棋盘渲染层（three.js）：棋盘、棋子、光照、投影、动画都在三维空间里算。
 * 与 board.js（2D）保持同样的调用方式，app.js 只需切换渲染器。
 * 对外接口：
 *   XQ3D.init(canvas)            -> 初始化，成功返回 true
 *   XQ3D.frame(opts)             -> 渲染一帧
 *   XQ3D.cellToWorld(r, c, flip) -> 棋盘坐标转世界坐标 {x, z}
 *   XQ3D.arcPos(fr, fc, tr, tc, flip, k) -> 运子弧线上的位置 {x, y, z}
 *   XQ3D.pick(ev)                -> 鼠标事件反查 [r, c]
 *   XQ3D.destroy()
 */
(function (global) {
  "use strict";

  const COLS = 9;
  const ROWS = 10;
  const CELL = 1;            // 一格 = 1 世界单位
  const BORDER = 0.86;       // 棋盘外框宽（单位：格），留白要够画上下两端的路数标注
  const PIECE_R = 0.44;
  const PIECE_H = 0.26;
  const BOARD_T = 0.5;       // 棋盘厚度
  const BOARD_W = COLS * CELL - CELL + BORDER * 2;   // 9.1
  const BOARD_H = ROWS * CELL - CELL + BORDER * 2;   // 10.1

  const RED_SIDE = 0x8f1220;
  const BLACK_SIDE = 0x0a0e16;

  const CHAR_MAP_RED = { K: "帅", A: "仕", B: "相", N: "马", R: "车", C: "炮", P: "兵" };
  const CHAR_MAP_BLACK = { K: "将", A: "士", B: "象", N: "马", R: "车", C: "炮", P: "卒" };

  let renderer, scene, camera, three;
  let boardGroup;
  let pieces = [];          // 32 个棋子槽位 + 2 个飞行槽位
  let selRing, checkRing, impactRing;
  let targetPool = [];
  let hintMarks = [];       // 求助候选落子点标记（最推荐的那个会跳动高亮）
  let lastMoveMarks = [];
  let raycaster, pickPlane;
  let ready = false;

  let pointer = { x: 0.5, y: 0.5, inside: false };   // 保留占位，视角已固定不再使用
  let curFlip = false;
  // 固定正俯视：相机在棋盘正上方、光轴垂直于棋盘平面
  // 这样棋盘投影出来是标准矩形（竖线仍竖直、横线仍水平），不会出现梯形倾斜
  const CAM_FOV = 32;
  const CAM_Y = 20.8;
  const CAM_LOOK = { x: 0, y: 0, z: 0 };

  function isRed(ch) {
    return ch === ch.toUpperCase();
  }

  function pieceChar(ch) {
    const map = isRed(ch) ? CHAR_MAP_RED : CHAR_MAP_BLACK;
    return map[ch.toUpperCase()] || ch;
  }

  // ---------------------------------------------------------------- 贴图
  function makeCanvas(w, h) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    return cv;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** 棋盘木纹 + 网格 + 楚河汉界，整张画成一张贴图 */
  function boardTexture(T) {
    const PX = 1080;
    const PY = Math.round((PX * BOARD_H) / BOARD_W);
    const cv = makeCanvas(PX, PY);
    const ctx = cv.getContext("2d");
    const perU = PX / BOARD_W;             // 每单位多少像素
    const x0 = BORDER * perU;
    const y0 = BORDER * perU;
    const x1 = PX - BORDER * perU;
    const y1 = PY - BORDER * perU;
    const cw = (x1 - x0) / 8;              // 单格像素宽
    const chh = (y1 - y0) / 9;

    // 木底色 + 纹理
    const base = ctx.createLinearGradient(0, 0, PX, PY);
    base.addColorStop(0, "#e9cfa3");
    base.addColorStop(0.45, "#e2c392");
    base.addColorStop(1, "#d3ad7a");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, PX, PY);

    ctx.save();
    ctx.globalAlpha = 0.09;
    for (let i = 0; i < 220; i += 1) {
      const y = Math.random() * PY;
      ctx.strokeStyle = Math.random() > 0.5 ? "#8a5f2c" : "#f6e3c0";
      ctx.lineWidth = Math.random() * 2.2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(PX * 0.33, y + (Math.random() - 0.5) * 26, PX * 0.66, y + (Math.random() - 0.5) * 26, PX, y);
      ctx.stroke();
    }
    ctx.restore();

    // 外框
    ctx.strokeStyle = "rgba(105, 68, 28, .85)";
    ctx.lineWidth = 6;
    ctx.strokeRect(x0 - BORDER * perU * 0.55, y0 - BORDER * perU * 0.55,
      (x1 - x0) + BORDER * perU * 1.1, (y1 - y0) + BORDER * perU * 1.1);
    ctx.strokeStyle = "rgba(105, 68, 28, .55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 - 10, y0 - 10, (x1 - x0) + 20, (y1 - y0) + 20);

    // 网格
    ctx.strokeStyle = "rgba(84, 52, 18, .95)";
    ctx.lineWidth = PX / 450;
    ctx.lineCap = "round";

    for (let c = 0; c < COLS; c += 1) {
      const x = x0 + c * cw;
      if (c === 0 || c === COLS - 1) {
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.stroke();
        // 边线加粗
        ctx.lineWidth = (PX / 450) * 1.7;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.stroke();
        ctx.lineWidth = PX / 450;
      } else {
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + 4 * chh);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y1 - 4 * chh);
        ctx.lineTo(x, y1);
        ctx.stroke();
      }
    }
    for (let r = 0; r < ROWS; r += 1) {
      const y = y0 + r * chh;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
    // 九宫斜线
    const palace = (top) => {
      const ys = top ? y0 : y1 - 2 * chh;
      ctx.beginPath();
      ctx.moveTo(x0 + 3 * cw, ys);
      ctx.lineTo(x0 + 5 * cw, ys + 2 * chh);
      ctx.moveTo(x0 + 5 * cw, ys);
      ctx.lineTo(x0 + 3 * cw, ys + 2 * chh);
      ctx.stroke();
    };
    palace(true);
    palace(false);

    // 兵/炮位标记
    const mark = (px, py) => {
      const d = 8;
      const g = 15;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(px + sx * g, py + sy * (g - d));
        ctx.lineTo(px + sx * g, py + sy * g);
        ctx.lineTo(px + sx * (g - d), py + sy * g);
        ctx.stroke();
      });
    };
    ctx.lineWidth = 2;
    [0, 2, 4, 6, 8].forEach((c) => {
      mark(x0 + c * cw, y0 + 3 * chh);
      mark(x0 + c * cw, y0 + 6 * chh);
    });
    [1, 7].forEach((c) => {
      mark(x0 + c * cw, y0 + 2 * chh);
      mark(x0 + c * cw, y0 + 7 * chh);
    });

    // 楚河汉界
    ctx.save();
    ctx.fillStyle = "rgba(90, 56, 20, .62)";
    ctx.font = `bold ${Math.round(chh * 0.62)}px "KaiTi", "STKaiti", "SimSun", serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const midY = y0 + 4.5 * chh;
    ctx.fillText("楚  河", x0 + 2 * cw, midY);
    ctx.fillText("漢  界", x0 + 6 * cw, midY);
    ctx.restore();

    // 路数标注（象棋标准记法）：
    //   上端 = 黑方底线，用阿拉伯数字，从黑方右手侧起 1~9；黑方在上方、面朝红方，
    //   其右手边就是画面左侧，所以画面从左到右是 1 2 3 … 9。
    //   下端 = 红方底线，用汉字，从红方右手侧起 一~九；红方在下方、面朝黑方，
    //   其右手边是画面右侧，所以画面从左到右是 九 八 七 … 一。
    //   对应关系：黑 n 路 = 第 n-1 列；红 n 路 = 第 9-n 列。
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const numY = y0 - BORDER * perU * 0.77;
    ctx.fillStyle = "rgba(84, 52, 18, .8)";
    ctx.font = `bold ${Math.round(perU * 0.3)}px "Helvetica Neue", Arial, sans-serif`;
    for (let c = 0; c < COLS; c += 1) {
      ctx.fillText(String(c + 1), x0 + c * cw, numY);
    }
    const CN_NUM = ["九", "八", "七", "六", "五", "四", "三", "二", "一"];
    const cnY = y1 + BORDER * perU * 0.77;
    ctx.font = `bold ${Math.round(perU * 0.32)}px "KaiTi", "STKaiti", "SimSun", serif`;
    for (let c = 0; c < COLS; c += 1) {
      ctx.fillText(CN_NUM[c], x0 + c * cw, cnY);
    }
    ctx.restore();

    // 四周压暗，做出桌面上的纵深
    const vig = ctx.createRadialGradient(PX / 2, PY / 2, PX * 0.28, PX / 2, PY / 2, PX * 0.78);
    vig.addColorStop(0, "rgba(255, 240, 210, 0)");
    vig.addColorStop(1, "rgba(70, 40, 10, .28)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, PX, PY);

    const tex = new three.CanvasTexture(cv);
    tex.colorSpace = three.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  /** 棋子顶面贴图：圆盘受光渐变 + 白字 + 内圈 */
  function pieceTexture(ch) {
    const S = 512;
    const cv = makeCanvas(S, S);
    const ctx = cv.getContext("2d");
    const red = isRed(ch);
    const C = S / 2;
    const R = C - 2;
    const K = S / 256;   // 线宽/偏移按贴图分辨率等比缩放

    ctx.clearRect(0, 0, S, S);

    // 顶面圆盘（受光在左上）
    const g = ctx.createRadialGradient(C - R * 0.34, C - R * 0.44, R * 0.05, C, C, R * 1.04);
    if (red) {
      g.addColorStop(0, "#f39b8c");
      g.addColorStop(0.45, "#d23a3e");
      g.addColorStop(0.86, "#8d1220");
      g.addColorStop(1, "#5d0a13");
    } else {
      g.addColorStop(0, "#98a3b7");
      g.addColorStop(0.45, "#333c4e");
      g.addColorStop(0.86, "#080d15");
      g.addColorStop(1, "#04060b");
    }
    ctx.beginPath();
    ctx.arc(C, C, R, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    // 边缘倒角
    ctx.lineWidth = 4 * K;
    ctx.strokeStyle = red ? "rgba(255, 226, 214, .55)" : "rgba(200, 218, 244, .38)";
    ctx.beginPath();
    ctx.arc(C, C, R - 2 * K, Math.PI * 0.86, Math.PI * 1.94);
    ctx.stroke();
    ctx.strokeStyle = red ? "rgba(48, 0, 6, .5)" : "rgba(0, 0, 0, .6)";
    ctx.beginPath();
    ctx.arc(C, C, R - 2 * K, Math.PI * -0.06, Math.PI * 0.94);
    ctx.stroke();

    // 内圈刻线
    ctx.lineWidth = 2.4 * K;
    ctx.strokeStyle = red ? "rgba(255, 235, 224, .28)" : "rgba(210, 226, 246, .2)";
    ctx.beginPath();
    ctx.arc(C, C, R * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // 白字 + 浮雕阴影
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${Math.round(R * 1.08)}px "KaiTi", "STKaiti", "SimSun", serif`;
    ctx.fillStyle = red ? "rgba(60, 0, 4, .75)" : "rgba(0, 0, 0, .8)";
    ctx.fillText(pieceChar(ch), C + 3 * K, C - 5 * K);
    ctx.fillStyle = "#fffdf6";
    ctx.shadowColor = red ? "rgba(60, 0, 4, .6)" : "rgba(0, 0, 0, .7)";
    ctx.shadowBlur = 3 * K;
    ctx.shadowOffsetY = 3 * K;
    ctx.fillText(pieceChar(ch), C, C + 3 * K);

    const tex = new three.CanvasTexture(cv);
    tex.colorSpace = three.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  // ---------------------------------------------------------------- 坐标
  function cellToWorld(r, c, flip) {
    const rr = flip ? ROWS - 1 - r : r;
    const cc = flip ? COLS - 1 - c : c;
    return {
      x: (cc - (COLS - 1) / 2) * CELL,
      z: (rr - (ROWS - 1) / 2) * CELL,
    };
  }

  // ---------------------------------------------------------------- 初始化
  function init(canvas) {
    if (ready) return true;
    if (!global.THREE) {
      console.warn("three.js 未加载，回退到 2D 渲染");
      return false;
    }
    three = global.THREE;

    try {
      renderer = new three.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    } catch (e) {
      console.warn("WebGL 不可用，回退到 2D 渲染", e);
      return false;
    }
    if (!renderer || !renderer.getContext()) return false;

    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(980, 1010, false);
    renderer.outputColorSpace = three.SRGBColorSpace;
    renderer.toneMapping = three.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = three.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    scene = new three.Scene();
    camera = new three.PerspectiveCamera(CAM_FOV, 980 / 1010, 0.5, 100);
    camera.up.set(0, 0, -1);
    camera.position.set(0, CAM_Y, 0);
    camera.lookAt(CAM_LOOK.x, CAM_LOOK.y, CAM_LOOK.z);

    // 光照：主光带投影 + 半球环境光 + 冷色补光
    scene.add(new three.HemisphereLight(0xfff4e2, 0x2a2f38, 0.65));

    // 光从左上斜射：正俯视下靠棋子投影的方向和距离体现"离地高度"
    const key = new three.DirectionalLight(0xfff0d6, 1.55);
    key.position.set(-4.6, 10.0, 5.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -9;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 40;
    key.shadow.bias = -0.0008;
    key.shadow.radius = 3;
    scene.add(key);

    const fill = new three.DirectionalLight(0x8fa4c4, 0.42);
    fill.position.set(6, 7, -7);
    scene.add(fill);

    boardGroup = new three.Group();
    boardGroup.scale.setScalar(0.98);   // 整体缩放，让棋盘在画布里留出边距
    scene.add(boardGroup);

    // 棋盘：木箱体 + 顶面贴图
    const boxGeo = new three.BoxGeometry(BOARD_W, BOARD_T, BOARD_H);
    const boxMat = new three.MeshStandardMaterial({ color: 0x6b4520, roughness: 0.72, metalness: 0.02 });
    const box = new three.Mesh(boxGeo, boxMat);
    box.position.y = -BOARD_T / 2;
    box.receiveShadow = true;
    boardGroup.add(box);

    const faceGeo = new three.PlaneGeometry(BOARD_W, BOARD_H);
    const faceMat = new three.MeshStandardMaterial({
      map: boardTexture(), roughness: 0.62, metalness: 0.02,
    });
    const face = new three.Mesh(faceGeo, faceMat);
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.002;
    face.receiveShadow = true;
    boardGroup.add(face);

    // 拾取平面（不可见）
    pickPlane = new three.Mesh(
      new three.PlaneGeometry(BOARD_W, BOARD_H),
      new three.MeshBasicMaterial({ visible: false })
    );
    pickPlane.rotation.x = -Math.PI / 2;
    boardGroup.add(pickPlane);
    raycaster = new three.Raycaster();

    // 棋子：圆柱 + 顶面贴图 + 倒角圈
    const sideGeo = new three.CylinderGeometry(PIECE_R, PIECE_R, PIECE_H, 56, 1);
    const topGeo = new three.CircleGeometry(PIECE_R * 0.985, 64);
    const rimGeo = new three.TorusGeometry(PIECE_R * 0.995, 0.016, 8, 64);
    const texCache = {};

    for (let i = 0; i < 34; i += 1) {
      const g = new three.Group();
      const side = new three.Mesh(
        sideGeo,
        new three.MeshStandardMaterial({ color: RED_SIDE, roughness: 0.55, metalness: 0.08 })
      );
      side.castShadow = true;
      side.receiveShadow = false;
      g.add(side);

      const top = new three.Mesh(
        topGeo,
        new three.MeshStandardMaterial({ map: null, roughness: 0.42, metalness: 0.05 })
      );
      top.rotation.x = -Math.PI / 2;
      top.position.y = PIECE_H / 2 + 0.002;
      g.add(top);

      const rim = new three.Mesh(
        rimGeo,
        new three.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.2, transparent: true, opacity: 0.5 })
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = PIECE_H / 2;
      g.add(rim);

      g.visible = false;
      g.userData = { side: side.material, top: top.material, rim: rim.material };
      boardGroup.add(g);
      pieces.push(g);
    }

    // 选中金环
    selRing = new three.Mesh(
      new three.RingGeometry(PIECE_R + 0.12, PIECE_R + 0.19, 64),
      new three.MeshBasicMaterial({ color: 0xffc94d, transparent: true, opacity: 0.9, side: three.DoubleSide })
    );
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.y = 0.012;
    selRing.visible = false;
    boardGroup.add(selRing);

    // 将军提示环
    checkRing = new three.Mesh(
      new three.RingGeometry(PIECE_R + 0.06, PIECE_R + 0.15, 64),
      new three.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.85, side: three.DoubleSide })
    );
    checkRing.rotation.x = -Math.PI / 2;
    checkRing.position.y = 0.014;
    checkRing.visible = false;
    boardGroup.add(checkRing);

    // 落子冲击波
    impactRing = new three.Mesh(
      new three.RingGeometry(PIECE_R + 0.02, PIECE_R + 0.07, 64),
      new three.MeshBasicMaterial({ color: 0xffe9ae, transparent: true, opacity: 0.8, side: three.DoubleSide })
    );
    impactRing.rotation.x = -Math.PI / 2;
    impactRing.position.y = 0.016;
    impactRing.visible = false;
    boardGroup.add(impactRing);

    // 可走点：绿点 / 可吃环
    for (let i = 0; i < 24; i += 1) {
      const dot = new three.Mesh(
        new three.CircleGeometry(0.1, 24),
        new three.MeshBasicMaterial({ color: 0x2f9c66, transparent: true, opacity: 0.85 })
      );
      dot.rotation.x = -Math.PI / 2;
      dot.visible = false;
      const ring = new three.Mesh(
        new three.RingGeometry(PIECE_R + 0.04, PIECE_R + 0.1, 48),
        new three.MeshBasicMaterial({ color: 0xd8443c, transparent: true, opacity: 0.9, side: three.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      boardGroup.add(dot);
      boardGroup.add(ring);
      targetPool.push({ dot: dot, ring: ring });
    }

    // 求助候选落子点标记：金点 + 金环 + 四角括号（最推荐的那个更大更亮并脉动）
    for (let i = 0; i < 3; i += 1) {
      const g = new three.Group();

      const dot = new three.Mesh(
        new three.CircleGeometry(0.155, 32),
        new three.MeshBasicMaterial({ color: 0xffd35c, transparent: true, opacity: 0.92 })
      );
      dot.rotation.x = -Math.PI / 2;
      g.add(dot);

      const ring = new three.Mesh(
        new three.RingGeometry(0.40, 0.47, 64),
        new three.MeshBasicMaterial({ color: 0xffd35c, transparent: true, opacity: 0.9, side: three.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      g.add(ring);

      // 角括号用细长小方块拼（LineBasic 只有 1px，缩到整页几乎看不见）
      const armMat = new three.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95 });
      const brackets = new three.Group();
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
        const hx = new three.Mesh(new three.BoxGeometry(0.26, 0.02, 0.05), armMat);
        hx.position.set(sx * 0.39, 0, sy * 0.52);
        const hz = new three.Mesh(new three.BoxGeometry(0.05, 0.02, 0.26), armMat);
        hz.position.set(sx * 0.52, 0, sy * 0.39);
        brackets.add(hx);
        brackets.add(hz);
      });
      g.add(brackets);

      g.position.y = 0.022;
      g.visible = false;
      boardGroup.add(g);
      hintMarks.push({ g: g, dot: dot, ring: ring, armMat: armMat, brackets: brackets });
    }

    // 上一步标记：两个方形线框
    for (let i = 0; i < 2; i += 1) {
      const pts = [
        new three.Vector3(-0.46, 0, -0.46),
        new three.Vector3(0.46, 0, -0.46),
        new three.Vector3(0.46, 0, 0.46),
        new three.Vector3(-0.46, 0, 0.46),
      ];
      const geo = new three.BufferGeometry().setFromPoints(pts);
      const line = new three.LineLoop(geo, new three.LineBasicMaterial({ color: 0xd8a845, transparent: true, opacity: i === 0 ? 0.55 : 1 }));
      line.position.y = 0.01;
      line.visible = false;
      boardGroup.add(line);
      lastMoveMarks.push(line);
    }

    // 视角固定：不再监听鼠标移动，避免棋盘随鼠标晃动

    ready = true;
    applyCamera();
    renderer.render(scene, camera);
    return true;
  }

  // 固定机位：始终在正上方垂直俯视，棋盘不会晃动
  function applyCamera() {
    camera.position.set(0, CAM_Y, 0);
    camera.lookAt(CAM_LOOK.x, CAM_LOOK.y, CAM_LOOK.z);
  }

  function renderCamera() {
    if (!ready) return;
    renderer.render(scene, camera);
  }

  // ---------------------------------------------------------------- 渲染一帧
  function setPiece(slot, ch, x, y, z, opts) {
    const g = pieces[slot];
    const red = isRed(ch);
    const scale = opts && opts.scale !== undefined ? opts.scale : 1;
    const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
    const spin = opts && opts.spin ? opts.spin : 0;
    const tiltX = opts && opts.tiltX ? opts.tiltX : 0;
    const tiltZ = opts && opts.tiltZ ? opts.tiltZ : 0;

    g.visible = true;
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    g.rotation.y = spin;
    g.rotation.x = tiltX;
    g.rotation.z = tiltZ;

    const ud = g.userData;
    ud.side.color.setHex(red ? RED_SIDE : BLACK_SIDE);
    ud.rim.color.setHex(red ? 0xf0b3a8 : 0x9fb0c9);
    ud.side.transparent = alpha < 1;
    ud.side.opacity = alpha;
    ud.top.transparent = alpha < 1;
    ud.top.opacity = alpha;
    ud.rim.transparent = true;
    ud.rim.opacity = 0.5 * alpha;

    const key = ch;
    if (ud.charKey !== key) {
      ud.top.map = pieceTexture(ch);
      ud.top.needsUpdate = true;
      ud.charKey = key;
    }
  }

  function hidePiece(slot) {
    pieces[slot].visible = false;
  }

  function frame(o) {
    if (!ready) return;
    const opts = o || {};
    const board = opts.board || [];
    const flip = !!opts.flip;
    curFlip = flip;
    const hideSet = {};
    (opts.hide || []).forEach((p) => { hideSet[p[0] + "," + p[1]] = true; });

    // 棋子落位
    let slot = 0;
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const ch = board[r] && board[r][c];
        if (!ch || hideSet[r + "," + c]) continue;
        // 选中的棋子单独抬高
        if (opts.selected && opts.selected[0] === r && opts.selected[1] === c) continue;
        const w = cellToWorld(r, c, flip);
        setPiece(slot, ch, w.x, PIECE_H / 2, w.z);
        slot += 1;
      }
    }

    // 被拿起的棋子
    let selWorld = null;
    if (opts.selected) {
      const ch = board[opts.selected[0]] && board[opts.selected[0]][opts.selected[1]];
      if (ch) {
        const k = opts.liftK === undefined ? 1 : opts.liftK;
        const w = cellToWorld(opts.selected[0], opts.selected[1], flip);
        selWorld = { x: w.x, z: w.z };
        // 拿起时抬起来并朝光源方向微微倾斜：正俯视也能看出棋子的厚度和侧壁
        setPiece(slot, ch, w.x, PIECE_H / 2 + 0.42 * k + 0.06 * k, w.z, {
          scale: 1 + 0.07 * k,
          tiltX: 0.28 * k,
          tiltZ: 0.11 * k,
        });
        slot += 1;
      }
    }

    // 飞行棋子 / 被吃棋子
    (opts.ghosts || []).forEach((g) => {
      if (slot >= pieces.length) return;
      setPiece(slot, g.ch, g.x, g.y, g.z, {
        scale: g.scale === undefined ? 1 : g.scale,
        alpha: g.alpha === undefined ? 1 : g.alpha,
        spin: g.spin,
      });
      slot += 1;
    });

    for (let i = slot; i < pieces.length; i += 1) hidePiece(i);

    // 选中环
    if (selWorld) {
      selRing.visible = true;
      selRing.position.x = selWorld.x;
      selRing.position.z = selWorld.z;
    } else {
      selRing.visible = false;
    }

    // 可走点
    let ti = 0;
    (opts.targets || []).forEach(([tr, tc]) => {
      if (ti >= targetPool.length) return;
      const t = targetPool[ti];
      const w = cellToWorld(tr, tc, flip);
      const occupied = board[tr] && board[tr][tc];
      t.dot.position.set(w.x, 0.014, w.z);
      t.dot.visible = !occupied && !hideSet[tr + "," + tc];
      t.ring.position.set(w.x, 0.014, w.z);
      t.ring.visible = !!occupied;
      ti += 1;
    });
    for (let i = ti; i < targetPool.length; i += 1) {
      targetPool[i].dot.visible = false;
      targetPool[i].ring.visible = false;
    }

    // 上一步
    if (opts.lastMove) {
      const a = cellToWorld(opts.lastMove.from[0], opts.lastMove.from[1], flip);
      const b = cellToWorld(opts.lastMove.to[0], opts.lastMove.to[1], flip);
      lastMoveMarks[0].visible = true;
      lastMoveMarks[0].position.set(a.x, 0.01, a.z);
      lastMoveMarks[1].visible = true;
      lastMoveMarks[1].position.set(b.x, 0.01, b.z);
    } else {
      lastMoveMarks[0].visible = false;
      lastMoveMarks[1].visible = false;
    }

    // 将军
    if (opts.checkSquare) {
      const w = cellToWorld(opts.checkSquare[0], opts.checkSquare[1], flip);
      checkRing.visible = true;
      checkRing.position.set(w.x, 0.015, w.z);
    } else {
      checkRing.visible = false;
    }

    // 求助候选落子点：最推荐的一个金点 + 亮环 + 四角括号并脉动，其余只有暗淡金环
    const hints = opts.hints || [];
    const phase = opts.hintPhase || 0;
    const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
    for (let i = 0; i < hintMarks.length; i += 1) {
      const m = hintMarks[i];
      const h = hints[i];
      if (!h) {
        m.g.visible = false;
        continue;
      }
      const w = cellToWorld(h.dst[0], h.dst[1], flip);
      const best = i === 0;
      m.g.visible = true;
      m.g.position.x = w.x;
      m.g.position.z = w.z;
      m.g.scale.setScalar(best ? 1.02 + 0.06 * pulse : 0.9);
      m.dot.visible = best;
      m.brackets.visible = best;         // 四角括号只给最推荐的那个，结构上一眼分开
      m.dot.material.opacity = 0.7 + 0.3 * pulse;
      m.ring.material.color.setHex(best ? 0xffcf5c : 0xd9a548);
      m.ring.material.opacity = best ? 0.6 + 0.35 * pulse : 0.72;
      m.armMat.color.setHex(best ? 0xffe9a6 : 0xd9a548);
      m.armMat.opacity = best ? 0.75 + 0.25 * pulse : 0.6;
    }

    // 落子冲击波
    if (opts.impact) {
      const k = Math.max(0, Math.min(1, opts.impact.k));
      impactRing.visible = true;
      impactRing.position.set(opts.impact.x, 0.017, opts.impact.z);
      const s = 1 + 2.6 * k;
      impactRing.scale.set(s, s, s);
      impactRing.material.opacity = 0.8 * (1 - k);
    } else {
      impactRing.visible = false;
    }

    renderer.render(scene, camera);
  }

  // ---------------------------------------------------------------- 交互
  function arcPos(fr, fc, tr, tc, flip, k) {
    const a = cellToWorld(fr, fc, flip);
    const b = cellToWorld(tr, tc, flip);
    return {
      x: a.x + (b.x - a.x) * k,
      z: a.z + (b.z - a.z) * k,
      y: PIECE_H / 2 + 0.12 + Math.sin(Math.PI * Math.min(1, Math.max(0, k))) * 1.05,
    };
  }

  function pick(ev) {
    if (!ready) return null;
    const canvas = renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const ndc = {
      x: ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((ev.clientY - rect.top) / rect.height) * 2 + 1,
    };
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(pickPlane, false);
    if (!hit.length) return null;
    const p = hit[0].point;
    const c = Math.round(p.x / CELL + (COLS - 1) / 2);
    const r = Math.round(p.z / CELL + (ROWS - 1) / 2);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    return [curFlip ? ROWS - 1 - r : r, curFlip ? COLS - 1 - c : c];
  }

  function destroy() {
    if (!ready) return;
    renderer.dispose();
    ready = false;
  }

  global.XQ3D = {
    init, frame, cellToWorld, arcPos, pick, destroy,
    isReady: function () { return ready; },
    PIECE_H, PIECE_R, BOARD_W, BOARD_H,
  };
})(window);




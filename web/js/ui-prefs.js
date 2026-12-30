// 0.15.0 界面偏好：左右侧栏显隐 + 卡片折叠，按账号保存。
// 登录用户存后端 /api/prefs（换台电脑还是自己的布局），游客只存本机 localStorage。
// 窄屏（手机）自动单栏，卡片默认折叠，点标题展开。

import { isLoggedIn, getUser, remote } from "./account.js";

const GUEST_KEY = "xq_ui_guest";
const userKey = (id) => "xq_ui_u" + id;
const NARROW = "(max-width: 900px)";

// 手机首屏空间紧张：这些卡片默认收起，点标题再展开
const MOBILE_COLLAPSED = {
  moves: true,
  history: true,
  review: true,
  coach: true,
  eval: false,
  settings: false,
  puzzles: false,
  rules: true,
};

const DEFAULTS = { left: true, right: true, collapsed: {} };

let prefs = { left: true, right: true, collapsed: {} };
let storeKey = GUEST_KEY;
let saveTimer = null;

function narrow() {
  return window.matchMedia(NARROW).matches;
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function sanitize(raw) {
  const out = clone(DEFAULTS);
  if (!raw || typeof raw !== "object") return out;
  out.left = raw.left !== false;
  out.right = raw.right !== false;
  const c = raw.collapsed && typeof raw.collapsed === "object" ? raw.collapsed : {};
  Object.keys(c).forEach((k) => { out.collapsed[k] = !!c[k]; });
  return out;
}

function readStore() {
  const u = getUser();
  storeKey = isLoggedIn() && u ? userKey(u.id) : GUEST_KEY;
  try {
    const raw = localStorage.getItem(storeKey);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function writeStore() {
  try { localStorage.setItem(storeKey, JSON.stringify(prefs)); } catch (e) { /* 隐私模式忽略 */ }
  if (!isLoggedIn()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    remote("POST", "/api/prefs", { prefs }).catch(() => { /* 离线时只留本地 */ });
  }, 500);
}

function apply() {
  const layout = document.getElementById("layout");
  if (!layout) return;
  layout.classList.toggle("hide-left", !prefs.left);
  layout.classList.toggle("hide-right", !prefs.right);

  document.querySelectorAll("[data-card]").forEach((card) => {
    const on = !!prefs.collapsed[card.dataset.card];
    card.classList.toggle("collapsed", on);
    const head = card.querySelector(".card-head");
    if (head) head.setAttribute("aria-expanded", on ? "false" : "true");
  });
}

function toggleCard(id) {
  prefs.collapsed[id] = !prefs.collapsed[id];
  apply();
  writeStore();
}

/* ---------------- 设置面板 ---------------- */
function panelHtml() {
  return '<div class="prefs-pop" id="prefsPop" hidden>' +
    '<div class="prefs-head"><span>界面设置</span>' +
      '<button class="prefs-x" type="button" data-prefs-close aria-label="关闭">×</button></div>' +
    '<label class="prefs-row"><input type="checkbox" data-pref="left" /> 左侧栏（设置 / 胜率 / 讲棋）</label>' +
    '<label class="prefs-row"><input type="checkbox" data-pref="right" /> 右侧栏（棋谱 / 复盘 / 历史）</label>' +
    '<p class="prefs-tip">窄屏（手机）自动单栏；侧栏开关只在电脑宽屏生效。卡片点标题可以折叠。</p>' +
    '<button class="btn tiny" type="button" data-prefs-reset>恢复默认</button>' +
    "</div>";
}

function syncPanel() {
  const pop = document.getElementById("prefsPop");
  if (!pop) return;
  pop.querySelectorAll("[data-pref]").forEach((el) => {
    el.checked = !!prefs[el.dataset.pref];
    el.disabled = narrow();        // 窄屏侧栏开关无意义，灰掉避免误解
  });
}

function openPanel(open) {
  const pop = document.getElementById("prefsPop");
  if (!pop) return;
  pop.hidden = !open;
  if (open) syncPanel();
}

function buildSettings() {
  const right = document.querySelector(".topbar-right");
  if (right && !document.getElementById("btnPrefs")) {
    const btn = document.createElement("button");
    btn.id = "btnPrefs";
    btn.className = "icon-btn";
    btn.type = "button";
    btn.title = "界面设置：左右侧栏、卡片折叠";
    btn.setAttribute("aria-label", "界面设置");
    btn.textContent = "⚙";
    right.appendChild(btn);
  }
  if (!document.getElementById("prefsPop")) {
    const wrap = document.createElement("div");
    wrap.innerHTML = panelHtml();
    document.body.appendChild(wrap.firstElementChild);
  }
}

function bind() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("#btnPrefs");
    if (btn) {
      const pop = document.getElementById("prefsPop");
      openPanel(pop.hidden);
      return;
    }
    if (e.target.closest("[data-prefs-close]")) { openPanel(false); return; }
    if (e.target.closest("[data-prefs-reset]")) {
      prefs = clone(DEFAULTS);
      apply();
      writeStore();
      syncPanel();
      return;
    }
    const pop = document.getElementById("prefsPop");
    if (pop && !pop.hidden && !e.target.closest("#prefsPop") && !e.target.closest("#btnPrefs")) {
      openPanel(false);
    }

    // 卡片折叠：点标题栏即可，标题栏里的功能按钮（刷新 / 复盘翻页）不触发
    const head = e.target.closest(".card-head");
    if (!head) return;
    if (e.target.closest("button:not(.card-toggle-btn),a,input,select")) return;
    const card = head.closest("[data-card]");
    if (card) toggleCard(card.dataset.card);
  });

  document.addEventListener("change", (e) => {
    const key = e.target.dataset && e.target.dataset.pref;
    if (!key) return;
    prefs[key] = !!e.target.checked;
    apply();
    writeStore();
  });

  // 窗口从宽变窄（或反过来）时，只重算布局，不改用户已存的折叠状态
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      apply();
      syncPanel();
    }, 150);
  });

  // 登录 / 退出后换一套偏好
  window.addEventListener("xq-auth-change", () => {
    loadPrefs();
  });
}

async function loadPrefs() {
  const local = readStore();
  // 只有真的有存过的偏好才覆盖：否则手机上第一次进来会被重置成「全部展开」
  if (local) {
    prefs = sanitize(local);
    apply();
  }

  if (isLoggedIn()) {
    try {
      const data = await remote("GET", "/api/prefs");
      const server = data && data.prefs;
      if (server && Object.keys(server).length) {
        prefs = sanitize(server);
        try { localStorage.setItem(storeKey, JSON.stringify(prefs)); } catch (e) {}
        apply();
      }
    } catch (e) { /* 后端没开就用本地 */ }
  }
  syncPanel();
}

function init() {
  buildSettings();
  bind();
  const local = readStore();
  if (local) {
    prefs = sanitize(local);
  } else {
    // 第一次进来：手机上先把次要卡片收起来，桌面全展开
    prefs = clone(DEFAULTS);
    if (narrow()) prefs.collapsed = Object.assign({}, MOBILE_COLLAPSED);
  }
  apply();
  syncPanel();
  loadPrefs(false);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

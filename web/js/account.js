// 账号前端：登录/注册/游客入口、用户搜索、修改密码、管理员用户列表。
// 只在 FastAPI 同源托管时可用；纯静态/GitHub Pages 探测不到 /api/health，
// 自动显示游客模式，不影响下棋。

const TOKEN_KEY = "xq_token";
const USER_KEY = "xq_user";
const GUEST_KEY = "xq_guest_chosen";

let online = null; // null=探测中, true/false
let view = "auth";
let authMode = "login";

// 0.14.0 好友与消息
let unreadTotal = 0;
let chatPeer = null;      // {id, username}
let chatMsgs = [];        // 当前会话已渲染的消息
let chatLastId = 0;
let chatTimer = null;
let unreadTimer = null;

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; }
}

export function getUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch (e) { return null; }
}

export function isLoggedIn() {
  return !!getToken() && !!getUser();
}

export function isOnline() {
  return online === true;
}

function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.removeItem(GUEST_KEY);
  emitAuthChange();
  startUnreadPoll();
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  emitAuthChange();
}

function emitAuthChange() {
  try {
    renderChip();
    window.dispatchEvent(new CustomEvent("xq-auth-change"));
    window.dispatchEvent(new Event("xq-games-changed"));
  } catch (e) { /* 非浏览器环境或 DOM 尚未就绪 */ }
}

export async function remote(method, path, body) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = "Bearer " + token;

  let resp;
  try {
    resp = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    online = false;
    renderChip();
    throw new Error("无法连接本机账号服务");
  }

  let data = {};
  try { data = await resp.json(); } catch (e) { /* 非 JSON 错误页 */ }

  if (!resp.ok) {
    if (resp.status === 401 && token) {
      // Token 过期/账号被删：清理本地登录态，页面自动回到游客
      clearSession();
    }
    throw new Error(data.detail || ("请求失败（" + resp.status + "）"));
  }
  return data;
}

async function detectBackend() {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    online = r.ok;
  } catch (e) {
    online = false;
  }

  if (online && getToken()) {
    try {
      const me = await remote("GET", "/api/auth/me");
      localStorage.setItem(USER_KEY, JSON.stringify(me.user));
    } catch (e) {
      clearSession();
    }
  }
  renderChip();
  if (isLoggedIn()) startUnreadPoll();

  if (online && !isLoggedIn() && !localStorage.getItem(GUEST_KEY)) {
    openModal("auth");
  }
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function chipHtml() {
  const u = getUser();
  if (isLoggedIn() && u) {
    return '<button class="xq-chip xq-chip-msg" data-act="messages" type="button" title="好友与消息">' +
      "消息" + (unreadTotal > 0 ? '<span class="xq-msg-dot">' + (unreadTotal > 99 ? "99+" : unreadTotal) + "</span>" : "") +
      "</button>" +
      '<button class="xq-chip" data-act="menu" type="button">' +
      '<span class="xq-chip-name">' + esc(u.username) + "</span>" +
      (u.is_admin ? '<span class="xq-chip-badge">管理员</span>' : "") +
      "</button>";
  }
  if (online === false) {
    return '<span class="xq-chip xq-chip-guest" title="启动 python run.py 后可注册登录">游客模式</span>';
  }
  return '<button class="xq-chip" data-act="auth" type="button">登录 / 注册</button>';
}

function renderChip() {
  const area = document.getElementById("xqAccountArea");
  if (area) area.innerHTML = chipHtml();
}

function modalShell(inner) {
  return '<div class="xq-dialog">' +
    '<button class="xq-close" data-act="close" type="button" aria-label="关闭">×</button>' +
    inner + "</div>";
}

function authHtml() {
  const register = authMode === "register";
  return modalShell(
    '<div class="xq-tabs">' +
      '<button type="button" class="' + (!register ? "on" : "") + '" data-tab="login">登录</button>' +
      '<button type="button" class="' + (register ? "on" : "") + '" data-tab="register">注册</button>' +
    "</div>" +
    '<form id="xqAuthForm" class="xq-form">' +
      "<label>用户名<input name=\"username\" autocomplete=\"username\" maxlength=\"20\" required></label>" +
      '<label>密码<input name="password" type="password" autocomplete="' +
        (register ? "new-password" : "current-password") + '" minlength="6" required></label>' +
      '<div class="xq-err" id="xqErr"></div>' +
      '<button class="xq-primary" type="submit">' + (register ? "注册并登录" : "登录") + "</button>" +
    "</form>" +
    '<button class="xq-link-btn" data-act="guest" type="button">游客先逛逛（可下棋，不保存云棋谱）</button>' +
    (register ? '<p class="xq-tip">第一个注册的账号自动成为本机管理员。</p>' : "")
  );
}

function menuHtml() {
  const u = getUser() || {};
  return modalShell(
    "<h3>账号中心</h3>" +
    '<p class="xq-hello">当前用户：<b>' + esc(u.username) + "</b>" +
      (u.is_admin ? ' <span class="xq-chip-badge">管理员</span>' : "") + "</p>" +
    '<div class="xq-grid">' +
      '<button type="button" data-view="friends">好友与消息' +
        (unreadTotal > 0 ? '<span class="xq-msg-dot">' + unreadTotal + "</span>" : "") + "</button>" +
      '<button type="button" data-view="search">搜索用户</button>' +
      '<button type="button" data-view="password">修改密码</button>' +
      (u.is_admin ? '<button type="button" data-view="admin">用户管理</button>' : "") +
      '<button type="button" data-act="logout">退出登录</button>' +
      '<button type="button" class="xq-danger" data-view="delete">注销账号</button>' +
    "</div>" +
    '<p class="xq-tip">对弈过程中也可以随时点顶栏「消息」和朋友聊天，页面会自动收新消息。</p>'
  );
}

function searchHtml() {
  return modalShell(
    '<button class="xq-back" data-view="menu" type="button">← 返回</button>' +
    "<h3>搜索用户</h3>" +
    '<form id="xqSearchForm" class="xq-inline">' +
      '<input name="q" placeholder="输入用户名关键词" maxlength="20" required>' +
      '<button class="xq-primary" type="submit">搜索</button>' +
    "</form>" +
    '<div id="xqSearchResult" class="xq-result"></div>'
  );
}

function passwordHtml() {
  return modalShell(
    '<button class="xq-back" data-view="menu" type="button">← 返回</button>' +
    "<h3>修改密码</h3>" +
    '<form id="xqPwForm" class="xq-form">' +
      '<label>原密码<input name="old_password" type="password" required></label>' +
      '<label>新密码（至少 6 位）<input name="new_password" type="password" minlength="6" required></label>' +
      '<div class="xq-err" id="xqPwErr"></div>' +
      '<button class="xq-primary" type="submit">保存修改</button>' +
    "</form>"
  );
}

function deleteHtml() {
  return modalShell(
    '<button class="xq-back" data-view="menu" type="button">← 返回</button>' +
    "<h3>注销账号</h3>" +
    '<p class="xq-warn">注销后账号和你保存的云端棋谱会一起删除，且不能恢复。</p>' +
    '<form id="xqDelForm" class="xq-form">' +
      '<label>输入密码确认<input name="password" type="password" required></label>' +
      '<div class="xq-err" id="xqDelErr"></div>' +
      '<button class="xq-danger xq-primary" type="submit">确认注销</button>' +
    "</form>"
  );
}

function adminHtml() {
  return modalShell(
    '<button class="xq-back" data-view="menu" type="button">← 返回</button>' +
    "<h3>用户管理</h3>" +
    '<div id="xqAdminBox" class="xq-result">加载中…</div>'
  );
}

function friendsHtml() {
  return modalShell(
    '<button class="xq-back" data-view="menu" type="button">← 返回</button>' +
    "<h3>好友与消息</h3>" +
    '<form id="xqAddFriendForm" class="xq-inline">' +
      '<input name="username" placeholder="输入用户名加好友" maxlength="20" autocomplete="off" required>' +
      '<button class="xq-primary" type="submit">加好友</button>' +
    "</form>" +
    '<div id="xqFriendErr" class="xq-err"></div>' +
    '<div id="xqFriendBox" class="xq-result">加载中…</div>'
  );
}

function chatHtml() {
  const peer = chatPeer || { username: "…" };
  return modalShell(
    '<button class="xq-back" data-view="friends" type="button">← 好友列表</button>' +
    "<h3>与 " + esc(peer.username) + " 聊天</h3>" +
    '<div id="xqChatLog" class="xq-chat-log"></div>' +
    '<div id="xqChatErr" class="xq-err"></div>' +
    '<form id="xqChatForm" class="xq-inline">' +
      '<input name="body" placeholder="说点什么…" maxlength="500" autocomplete="off" required>' +
      '<button class="xq-primary" type="submit">发送</button>' +
    "</form>"
  );
}

/* ---------------- 好友列表 ---------------- */
async function loadFriends() {
  const box = document.getElementById("xqFriendBox");
  if (!box) return;
  try {
    const data = await remote("GET", "/api/friends");
    let html = "";

    if (data.requests.length) {
      html += '<div class="xq-section-title">收到的申请</div>' +
        data.requests.map((r) =>
          '<div class="xq-user-row"><span><b>' + esc(r.from.username) + "</b>" +
          '</span><span class="xq-user-ops">' +
          '<button class="xq-small xq-primary" data-accept-req="' + r.id + '">同意</button>' +
          '<button class="xq-small" data-reject-req="' + r.id + '">拒绝</button>' +
          "</span></div>"
        ).join("");
    }

    html += '<div class="xq-section-title">我的好友（' + data.friends.length + "）</div>";
    if (!data.friends.length) {
      html += '<p class="xq-tip">还没有好友。在上面输入对方用户名申请加好友。</p>';
    } else {
      html += data.friends.map((f) =>
        '<div class="xq-user-row"><span><b>' + esc(f.username) + "</b>" +
        (f.unread > 0 ? '<span class="xq-msg-dot">' + f.unread + "</span>" : "") +
        '<span class="xq-tip xq-friend-sub">' + (f.last_at ? "最近消息 " + esc(String(f.last_at).slice(5, 16)) : "还没聊过") + "</span>" +
        '</span><span class="xq-user-ops">' +
        '<button class="xq-small xq-primary" data-chat="' + f.id + '" data-chat-name="' + esc(f.username) + '">聊天</button>' +
        '<button class="xq-small xq-danger" data-unfriend="' + f.id + '" data-unfriend-name="' + esc(f.username) + '">删除</button>' +
        "</span></div>"
      ).join("");
    }

    if (data.sent.length) {
      html += '<div class="xq-section-title">已发出、待对方同意</div>' +
        data.sent.map((s) =>
          '<div class="xq-user-row"><span><b>' + esc(s.to.username) + "</b></span>" +
          '<span class="xq-user-ops xq-tip">等待回应</span></div>'
        ).join("");
    }

    box.innerHTML = html;
  } catch (e) {
    box.innerHTML = '<p class="xq-err">' + esc(e.message) + "</p>";
  }
}

async function submitAddFriend(form) {
  showError("xqFriendErr", "");
  const username = String(form.username.value || "").trim();
  if (!username) return;
  try {
    const data = await remote("POST", "/api/friends/request", { username });
    form.username.value = "";
    const msg = data.status === "friends" ? "对方之前也申请过你，已直接成为好友。" :
      data.message || "好友申请已发出，等对方同意。";
    const box = document.getElementById("xqFriendBox");
    if (box) box.innerHTML = '<p class="xq-ok">' + esc(msg) + "</p>";
    setTimeout(loadFriends, 900);
  } catch (e) {
    showError("xqFriendErr", e.message);
  }
}

/* ---------------- 聊天 ---------------- */
function openChat(id, username) {
  chatPeer = { id: Number(id), username: username || "好友" };
  chatMsgs = [];
  chatLastId = 0;
  view = "chat";
  renderModal();
}

function chatItemHtml(m) {
  const time = esc(String(m.created_at || "").slice(11, 16));
  return '<div class="xq-bubble ' + (m.from_me ? "me" : "him") + '">' +
    '<div class="xq-bubble-body">' + esc(m.body) + "</div>" +
    '<div class="xq-bubble-time">' + time + "</div></div>";
}

function renderChatLog() {
  const log = document.getElementById("xqChatLog");
  if (!log) return;
  log.innerHTML = chatMsgs.length ? chatMsgs.map(chatItemHtml).join("") :
    '<p class="xq-tip">还没有消息，打个招呼吧。</p>';
  log.scrollTop = log.scrollHeight;
}

async function loadMessages() {
  if (!chatPeer) return;
  try {
    const data = await remote("GET", "/api/messages/" + chatPeer.id + (chatLastId ? "?after=" + chatLastId : ""));
    if (!data.messages.length) return;
    data.messages.forEach((m) => {
      chatMsgs.push(m);
      chatLastId = Math.max(chatLastId, m.id);
    });
    renderChatLog();
    refreshUnread();
    loadFriends();  // 更新列表里的未读与最近时间（不在好友页时无副作用）
  } catch (e) {
    showError("xqChatErr", e.message);
  }
}

function startChatPoll() {
  stopChatPoll();
  chatTimer = setInterval(loadMessages, 3000);
}

function stopChatPoll() {
  if (chatTimer) { clearInterval(chatTimer); chatTimer = null; }
}

async function submitChat(form) {
  if (!chatPeer) return;
  showError("xqChatErr", "");
  const body = String(form.body.value || "").trim();
  if (!body) return;
  try {
    const data = await remote("POST", "/api/messages", { to: chatPeer.id, body });
    form.body.value = "";
    if (data.message) {
      chatMsgs.push(data.message);
      chatLastId = Math.max(chatLastId, data.message.id);
      renderChatLog();
    }
  } catch (e) {
    showError("xqChatErr", e.message);
  }
}

/* ---------------- 未读数轮询 ---------------- */
async function refreshUnread() {
  if (!isLoggedIn()) { unreadTotal = 0; return; }
  try {
    // 0.15.0：total 里同时包含「未读私信」和「待处理好友申请」，
    // 有人加好友时顶栏红点也会亮，不再只在好友页里才能看见。
    const data = await remote("GET", "/api/messages/unread");
    const next = data.total || 0;
    const changed = next !== unreadTotal;
    unreadTotal = next;
    if (changed) {
      renderChip();
      if (view === "menu") renderModal();
    }
    if (view === "friends") await loadFriends();
  } catch (e) { /* 网络抖动时忽略 */ }
}

function startUnreadPoll() {
  stopUnreadPoll();
  refreshUnread();
  unreadTimer = setInterval(refreshUnread, 5000);
}

function stopUnreadPoll() {
  if (unreadTimer) { clearInterval(unreadTimer); unreadTimer = null; }
}

function renderModal() {
  const mask = document.getElementById("xqMask");
  const body = document.getElementById("xqBody");
  if (!mask || !body) return;

  if (!isLoggedIn() && view !== "auth") view = "auth";
  if (isLoggedIn() && view === "auth") view = "menu";

  if (view === "menu") body.innerHTML = menuHtml();
  else if (view === "search") body.innerHTML = searchHtml();
  else if (view === "password") body.innerHTML = passwordHtml();
  else if (view === "delete") body.innerHTML = deleteHtml();
  else if (view === "admin") body.innerHTML = adminHtml();
  else if (view === "friends") body.innerHTML = friendsHtml();
  else if (view === "chat") body.innerHTML = chatHtml();
  else { view = "auth"; body.innerHTML = authHtml(); }

  mask.hidden = false;

  if (view === "admin") loadAdminUsers();
  if (view === "friends") loadFriends();
  if (view === "chat") { renderChatLog(); loadMessages(); startChatPoll(); }
  setTimeout(() => {
    const input = body.querySelector("input[name=username],input[name=q],input[name=old_password],input[name=body]");
    if (input) input.focus();
  }, 30);
}

function openModal(nextView) {
  if (nextView) view = nextView;
  if (!isLoggedIn()) view = "auth";
  renderModal();
}

function closeModal() {
  const mask = document.getElementById("xqMask");
  if (mask) mask.hidden = true;
  stopChatPoll();
  localStorage.setItem(GUEST_KEY, "1");
}

function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg || "";
}

async function submitAuth(form) {
  const errId = "xqErr";
  showError(errId, "");
  const username = String(form.username.value || "").trim();
  const password = String(form.password.value || "");
  const path = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
  try {
    const data = await remote("POST", path, { username, password });
    setSession(data.token, data.user);
    view = "menu";
    renderModal();
    closeModal();
  } catch (e) {
    showError(errId, e.message);
  }
}

async function submitSearch(form) {
  const box = document.getElementById("xqSearchResult");
  const q = String(form.q.value || "").trim();
  if (!q) return;
  box.innerHTML = "搜索中…";
  try {
    const data = await remote("GET", "/api/users/search?q=" + encodeURIComponent(q));
    if (!data.users.length) {
      box.innerHTML = '<p class="xq-tip">没有找到其他用户。</p>';
      return;
    }
    box.innerHTML = data.users.map((u) =>
      '<div class="xq-user-row"><span><b>' + esc(u.username) + "</b>" +
      (u.is_admin ? ' <span class="xq-chip-badge">管理员</span>' : "") +
      '</span><span class="xq-user-ops"><span class="xq-tip">' + esc((u.created_at || "").slice(0, 10)) +
      '</span><button class="xq-small" data-add-friend="' + esc(u.username) + '">加好友</button></span></div>'
    ).join("");
  } catch (e) {
    box.innerHTML = '<p class="xq-err">' + esc(e.message) + "</p>";
  }
}

async function submitPassword(form) {
  showError("xqPwErr", "");
  try {
    await remote("POST", "/api/auth/change-password", {
      old_password: form.old_password.value,
      new_password: form.new_password.value,
    });
    alert("密码已修改，请用新密码重新登录。");
    clearSession();
    authMode = "login";
    view = "auth";
    renderModal();
  } catch (e) {
    showError("xqPwErr", e.message);
  }
}

async function submitDelete(form) {
  showError("xqDelErr", "");
  if (!confirm("最后确认：真的要注销并删除全部云端棋谱吗？")) return;
  try {
    await remote("POST", "/api/auth/delete", { password: form.password.value });
    clearSession();
    view = "auth";
    renderModal();
  } catch (e) {
    showError("xqDelErr", e.message);
  }
}

async function loadAdminUsers() {
  const box = document.getElementById("xqAdminBox");
  if (!box) return;
  try {
    const data = await remote("GET", "/api/admin/users");
    box.innerHTML =
      '<table class="xq-table"><thead><tr><th>ID</th><th>用户名</th><th>棋谱</th><th>注册时间</th><th>操作</th></tr></thead><tbody>' +
      data.users.map((u) =>
        "<tr><td>" + u.id + "</td><td>" + esc(u.username) +
        (u.is_admin ? ' <span class="xq-chip-badge">管理员</span>' : "") +
        '</td><td>' + u.game_count + "</td><td>" + esc((u.created_at || "").slice(0, 16)) + "</td>" +
        '<td>' + (u.is_admin ? "—" :
          '<button class="xq-danger xq-small" data-admin-del="' + u.id +
          '" data-name="' + esc(u.username) + '">删除</button>') +
        "</td></tr>"
      ).join("") + "</tbody></table>";
  } catch (e) {
    box.innerHTML = '<p class="xq-err">' + esc(e.message) + "</p>";
  }
}

async function onModalClick(e) {
  const actEl = e.target.closest("[data-act],[data-view],[data-tab],[data-admin-del]," +
    "[data-add-friend],[data-accept-req],[data-reject-req],[data-chat],[data-unfriend]");
  if (!actEl) return;

  if (actEl.dataset.tab) {
    authMode = actEl.dataset.tab;
    renderModal();
    return;
  }
  if (actEl.dataset.view) {
    const next = actEl.dataset.view;
    if (next === "chat" && !chatPeer) return;
    view = next;
    renderModal();
    return;
  }
  if (actEl.dataset.addFriend) {
    await submitAddFriend({ username: { value: actEl.dataset.addFriend } });
    return;
  }
  if (actEl.dataset.acceptReq || actEl.dataset.rejectReq) {
    const accept = !!actEl.dataset.acceptReq;
    const rid = actEl.dataset.acceptReq || actEl.dataset.rejectReq;
    actEl.disabled = true;
    try {
      await remote("POST", "/api/friends/respond", { request_id: Number(rid), accept });
      await loadFriends();
    } catch (err) {
      alert(err.message);
      actEl.disabled = false;
    }
    return;
  }
  if (actEl.dataset.chat) {
    openChat(actEl.dataset.chat, actEl.dataset.chatName);
    return;
  }
  if (actEl.dataset.unfriend) {
    const name = actEl.dataset.unfriendName || "该好友";
    if (!confirm("确定删除好友「" + name + "」？删除后互相不能发消息。")) return;
    try {
      await remote("DELETE", "/api/friends/" + actEl.dataset.unfriend);
      if (chatPeer && chatPeer.id === Number(actEl.dataset.unfriend)) chatPeer = null;
      await loadFriends();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  if (actEl.dataset.adminDel) {
    const id = actEl.dataset.adminDel;
    const name = actEl.dataset.name || "该用户";
    if (!confirm("确定删除用户「" + name + "」及其全部棋谱？")) return;
    try {
      await remote("DELETE", "/api/admin/users/" + id);
      await loadAdminUsers();
    } catch (err) {
      alert(err.message);
    }
    return;
  }

  const act = actEl.dataset.act;
  if (act === "close") closeModal();
  else if (act === "guest") closeModal();
  else if (act === "auth") { authMode = "login"; openModal("auth"); }
  else if (act === "menu") openModal("menu");
  else if (act === "messages") openModal("friends");
  else if (act === "logout") {
    clearSession();
    stopUnreadPoll();
    stopChatPoll();
    unreadTotal = 0;
    chatPeer = null;
    authMode = "login";
    view = "auth";
    closeModal();
    renderChip();
  }
}

function onModalSubmit(e) {
  const form = e.target;
  if (form.id === "xqAuthForm") { e.preventDefault(); submitAuth(form); }
  if (form.id === "xqSearchForm") { e.preventDefault(); submitSearch(form); }
  if (form.id === "xqPwForm") { e.preventDefault(); submitPassword(form); }
  if (form.id === "xqDelForm") { e.preventDefault(); submitDelete(form); }
  if (form.id === "xqAddFriendForm") { e.preventDefault(); submitAddFriend(form); }
  if (form.id === "xqChatForm") { e.preventDefault(); submitChat(form); }
}

function buildDom() {
  const topRight = document.querySelector(".topbar-right");
  if (topRight && !document.getElementById("xqAccountArea")) {
    const area = document.createElement("div");
    area.id = "xqAccountArea";
    area.className = "xq-account-area";
    topRight.insertBefore(area, topRight.firstChild);
  }

  if (!document.getElementById("xqMask")) {
    const mask = document.createElement("div");
    mask.id = "xqMask";
    mask.className = "xq-mask";
    mask.hidden = true;
    mask.innerHTML = '<div id="xqBody"></div>';
    document.body.appendChild(mask);

    mask.addEventListener("click", (e) => {
      if (e.target === mask) closeModal();
    });
    document.addEventListener("click", onModalClick);
    document.addEventListener("submit", onModalSubmit);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !mask.hidden) closeModal();
    });
  }
  renderChip();
}

export function initAccountUI() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { buildDom(); detectBackend(); });
  } else {
    buildDom();
    detectBackend();
  }
}

initAccountUI();

// 棋谱存储（对照 app/store.py）：静态版用 localStorage，清除浏览器数据即清空

const KEY = "xq.games.v1";
const LIMIT = 60;

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function writeAll(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, LIMIT)));
  } catch (e) {
    /* 隐私模式/空间满：静默失败，不影响对局 */
  }
}

// 存一盘棋（结束时调用）
export function save(record) {
  if (!record || !record.id) return;
  const list = readAll().filter((g) => g.id !== record.id);
  list.unshift(record);
  writeAll(list);
}

// 列表（新在前）：只给前端要用的字段
export function listGames() {
  return readAll().map((g) => ({
    id: g.id,
    created: g.created || "",
    player_side: g.player_side,
    level: g.level,
    status: g.status,
    reason: g.reason || "",
    result_text: g.result_text || "进行中",
    moves: Array.isArray(g.moves) ? g.moves.length : 0,
    ai_engine: g.ai_engine || "builtin",
  }));
}

export function load(id) {
  const found = readAll().find((g) => g.id === id);
  if (!found) throw new Error("棋谱不存在");
  return found;
}

// 删除一盘本地棋谱（游客模式/未连后端时使用）
export function remove(id) {
  writeAll(readAll().filter((g) => g.id !== id));
}

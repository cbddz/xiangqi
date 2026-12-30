# -*- coding: utf-8 -*-
"""0.13.0 后端接口冒烟测试：python tools/check_api.py

使用临时 SQLite 库，不会动 data/xiangqi.db。
"""

import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

_fd, db_path = tempfile.mkstemp(prefix="xq-api-", suffix=".db")
os.close(_fd)
os.environ["XQ_DB"] = db_path

from fastapi.testclient import TestClient  # noqa: E402

from webapp import app  # noqa: E402

c = TestClient(app)


def must(resp, code=200):
    assert resp.status_code == code, (resp.status_code, resp.text)
    return resp.json()


def auth(token):
    return {"Authorization": "Bearer " + token}


# 健康检查
assert must(c.get("/api/health"))["ok"] is True

# 注册：第一个用户是管理员
a = must(c.post("/api/auth/register", json={"username": "alice", "password": "abc123"}))
assert a["user"]["is_admin"] is True
at = a["token"]

b = must(c.post("/api/auth/register", json={"username": "bob", "password": "abc123"}))
assert b["user"]["is_admin"] is False
bt = b["token"]

# 重复注册 / 错误密码
assert c.post("/api/auth/register", json={"username": "alice", "password": "abc123"}).status_code == 409
assert c.post("/api/auth/login", json={"username": "alice", "password": "badpwd"}).status_code == 401

# me / 搜索
assert must(c.get("/api/auth/me", headers=auth(at)))["user"]["username"] == "alice"
found = must(c.get("/api/users/search?q=bo", headers=auth(at)))["users"]
assert any(u["username"] == "bob" for u in found)
assert all(u["username"] != "alice" for u in found)

# 棋谱 CRUD
record = {
    "id": "g-test-1",
    "created": "2026-12-30 10:00:00",
    "player_side": "r",
    "level": 3,
    "status": "over",
    "reason": "checkmate",
    "result_text": "红方胜·绝杀",
    "moves": ["h2e2", "b9c7"],
    "fen": "start",
    "ai_engine": "pikafish",
}
must(c.post("/api/records", json=record, headers=auth(bt)))
lst = must(c.get("/api/records", headers=auth(bt)))["records"]
assert len(lst) == 1 and lst[0]["moves"] == 2 and lst[0]["result_text"] == "红方胜·绝杀"

detail = must(c.get("/api/records/g-test-1", headers=auth(bt)))
assert detail["moves"] == ["h2e2", "b9c7"]

must(c.put("/api/records/g-test-1", json={"note": "精彩开局"}, headers=auth(bt)))
assert must(c.get("/api/records", headers=auth(bt)))["records"][0]["note"] == "精彩开局"

# 越权：alice 看不到 bob 的棋谱
assert c.get("/api/records/g-test-1", headers=auth(at)).status_code == 404

# 普通用户不能进后台
assert c.get("/api/admin/users", headers=auth(bt)).status_code == 403

# 改密后新密码可登录
must(c.post("/api/auth/change-password",
            json={"old_password": "abc123", "new_password": "xyz789"},
            headers=auth(bt)))
assert c.post("/api/auth/login", json={"username": "bob", "password": "abc123"}).status_code == 401
must(c.post("/api/auth/login", json={"username": "bob", "password": "xyz789"}))

# 管理员列表 / 删除用户（级联删棋谱）
users = must(c.get("/api/admin/users", headers=auth(at)))["users"]
assert any(u["username"] == "bob" and u["game_count"] == 1 for u in users)
assert c.delete("/api/admin/users/%d" % a["user"]["id"], headers=auth(at)).status_code == 400
must(c.delete("/api/admin/users/%d" % b["user"]["id"], headers=auth(at)))
assert c.get("/api/records", headers=auth(bt)).status_code == 401

# 用户自助注销
carol = must(c.post("/api/auth/register", json={"username": "carol", "password": "abc123"}))
assert c.post("/api/auth/delete", json={"password": "wrong"}, headers=auth(carol["token"])).status_code == 400
must(c.post("/api/auth/delete", json={"password": "abc123"}, headers=auth(carol["token"])))
assert c.get("/api/auth/me", headers=auth(carol["token"])).status_code == 401

# ---- 0.14.0 好友与私信 ----
dave = must(c.post("/api/auth/register", json={"username": "dave", "password": "abc123"}))
erin = must(c.post("/api/auth/register", json={"username": "erin", "password": "abc123"}))
dt, et = dave["token"], erin["token"]
did, eid = dave["user"]["id"], erin["user"]["id"]

# 未加好友不能发消息
assert c.post("/api/messages", json={"to": eid, "body": "hi"}, headers=auth(dt)).status_code == 403
assert c.get("/api/messages/%d" % did, headers=auth(et)).status_code == 403

# 申请 -> 对方可见 -> 同意 -> 双向好友
must(c.post("/api/friends/request", json={"username": "erin"}, headers=auth(dt)))
reqs = must(c.get("/api/friends", headers=auth(et)))["requests"]
assert len(reqs) == 1 and reqs[0]["from"]["username"] == "dave"
assert must(c.get("/api/friends", headers=auth(dt)))["sent"][0]["to"]["username"] == "erin"
must(c.post("/api/friends/respond",
            json={"request_id": reqs[0]["id"], "accept": True}, headers=auth(et)))
assert any(f["username"] == "erin" for f in must(c.get("/api/friends", headers=auth(dt)))["friends"])
assert any(f["username"] == "dave" for f in must(c.get("/api/friends", headers=auth(et)))["friends"])

# 已经是好友再申请：409
assert c.post("/api/friends/request", json={"username": "erin"}, headers=auth(dt)).status_code == 409
# 加自己：400，不存在的人：404
assert c.post("/api/friends/request", json={"username": "dave"}, headers=auth(dt)).status_code == 400
assert c.post("/api/friends/request", json={"username": "nobody"}, headers=auth(dt)).status_code == 404

# 发消息 -> 对方未读 1 -> 打开会话后已读 0
must(c.post("/api/messages", json={"to": eid, "body": "约一盘？"}, headers=auth(dt)))
un = must(c.get("/api/messages/unread", headers=auth(et)))
assert un["total"] == 1 and un["by_friend"][str(did)] == 1
conv = must(c.get("/api/messages/%d" % did, headers=auth(et)))
assert conv["friend"]["username"] == "dave"
assert conv["messages"][-1]["body"] == "约一盘？" and conv["messages"][-1]["from_me"] is False
assert must(c.get("/api/messages/unread", headers=auth(et)))["total"] == 0

# 空消息拒绝；超长截断上线是 500 字
assert c.post("/api/messages", json={"to": eid, "body": "   "}, headers=auth(dt)).status_code == 400
assert c.post("/api/messages", json={"to": eid, "body": "x" * 501}, headers=auth(dt)).status_code == 422

# 反向申请自动成为好友（frank 申请 dave 前，dave 先申请 frank？这里测：frank 申请 erin，
# erin 再申请 frank → 应直接成为好友）
frank = must(c.post("/api/auth/register", json={"username": "frank", "password": "abc123"}))
ft = frank["token"]
assert c.post("/api/friends/request", json={"username": "erin"}, headers=auth(ft)).status_code == 200
res = must(c.post("/api/friends/request", json={"username": "frank"}, headers=auth(et)))
assert res["status"] == "friends"
assert any(f["username"] == "frank" for f in must(c.get("/api/friends", headers=auth(et)))["friends"])

# 删好友后不能发消息
must(c.delete("/api/friends/%d" % eid, headers=auth(dt)))
assert c.post("/api/messages", json={"to": eid, "body": "x"}, headers=auth(dt)).status_code == 403

# ---- 0.15.0 未读数含待处理好友申请 ----
gina = must(c.post("/api/auth/register", json={"username": "gina", "password": "abc123"}))
gt = gina["token"]
assert must(c.get("/api/messages/unread", headers=auth(dt)))["total"] == 0
must(c.post("/api/friends/request", json={"username": "dave"}, headers=auth(gt)))
un = must(c.get("/api/messages/unread", headers=auth(dt)))
assert un["requests"] == 1 and un["messages"] == 0 and un["total"] == 1
assert c.get("/api/messages/unread").status_code == 401

# ---- 0.15.0 界面偏好：按账号存取 ----
assert must(c.get("/api/prefs", headers=auth(dt)))["prefs"] == {}
must(c.post("/api/prefs", json={"prefs": {"left": False, "right": True,
                                         "collapsed": {"moves": True}}}, headers=auth(dt)))
saved = must(c.get("/api/prefs", headers=auth(dt)))["prefs"]
assert saved["left"] is False and saved["collapsed"]["moves"] is True
# 另一个账号拿不到别人的偏好
assert must(c.get("/api/prefs", headers=auth(gt)))["prefs"] == {}
assert c.post("/api/prefs", json={"prefs": {"x": "y" * 5000}}, headers=auth(dt)).status_code == 413
# 覆盖写入（同一账号只留一份）
must(c.post("/api/prefs", json={"prefs": {"left": True}}, headers=auth(dt)))
assert must(c.get("/api/prefs", headers=auth(dt)))["prefs"] == {"left": True}

os.remove(db_path)
for suffix in ("-wal", "-shm"):
    p = db_path + suffix
    if os.path.exists(p):
        os.remove(p)

print("OK: auth/search/admin/records/cascade/friends/messages/prefs 全部通过")

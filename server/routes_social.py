# -*- coding: utf-8 -*-
"""0.14.0 好友与私信接口。

好友关系是双向的：A 加 B 成功后，friendships 里会同时写入 (A,B) 与 (B,A)，
查好友列表只需要一条 user_id = 我的查询，不用 UNION。

好友申请用 from_id + to_id 唯一约束防止重复刷申请；对方已申请过我时，
再点一次“加好友”就直接互为好友（免去双方都卡在待处理）。
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .deps import current_user, db, user_public

router = APIRouter(tags=["social"])

MAX_BODY = 500


class RequestIn(BaseModel):
    username: str = Field(min_length=1, max_length=20)


class RespondIn(BaseModel):
    request_id: int
    accept: bool = True


class MessageIn(BaseModel):
    to: int
    body: str = Field(min_length=1, max_length=MAX_BODY)


def _are_friends(conn, a: int, b: int) -> bool:
    row = conn.execute(
        "SELECT 1 FROM friendships WHERE user_id=? AND friend_id=?", (a, b)
    ).fetchone()
    return row is not None


def _make_friends(conn, a: int, b: int):
    conn.execute(
        "INSERT OR IGNORE INTO friendships(user_id, friend_id) VALUES(?,?)", (a, b)
    )
    conn.execute(
        "INSERT OR IGNORE INTO friendships(user_id, friend_id) VALUES(?,?)", (b, a)
    )


def _friend_brief(row) -> dict:
    return user_public(row)


@router.get("/api/friends")
def list_friends(user=Depends(current_user), conn=Depends(db)):
    me = user["id"]

    friends = conn.execute(
        """
        SELECT u.id, u.username, u.is_admin, u.created_at,
               (SELECT MAX(m.created_at) FROM messages m
                 WHERE (m.from_id = u.id AND m.to_id = ?)
                    OR (m.from_id = ? AND m.to_id = u.id)) AS last_at,
               (SELECT COUNT(*) FROM messages m
                 WHERE m.from_id = u.id AND m.to_id = ? AND m.read_at IS NULL) AS unread
        FROM friendships f
        JOIN users u ON u.id = f.friend_id
        WHERE f.user_id = ?
        ORDER BY unread DESC, last_at DESC, u.username ASC
        """,
        (me, me, me, me),
    ).fetchall()

    incoming = conn.execute(
        """
        SELECT r.id, r.created_at, u.id AS uid, u.username, u.is_admin
        FROM friend_requests r
        JOIN users u ON u.id = r.from_id
        WHERE r.to_id = ? AND r.status = 'pending'
        ORDER BY r.id DESC
        """,
        (me,),
    ).fetchall()

    outgoing = conn.execute(
        """
        SELECT r.id, r.created_at, u.id AS uid, u.username
        FROM friend_requests r
        JOIN users u ON u.id = r.to_id
        WHERE r.from_id = ? AND r.status = 'pending'
        ORDER BY r.id DESC
        """,
        (me,),
    ).fetchall()

    return {
        "friends": [
            {
                "id": r["id"],
                "username": r["username"],
                "is_admin": bool(r["is_admin"]),
                "created_at": r["created_at"],
                "last_at": r["last_at"] or "",
                "unread": r["unread"],
            }
            for r in friends
        ],
        "requests": [
            {
                "id": r["id"],
                "created_at": r["created_at"],
                "from": {"id": r["uid"], "username": r["username"],
                         "is_admin": bool(r["is_admin"])},
            }
            for r in incoming
        ],
        "sent": [
            {
                "id": r["id"],
                "created_at": r["created_at"],
                "to": {"id": r["uid"], "username": r["username"]},
            }
            for r in outgoing
        ],
    }


@router.post("/api/friends/request")
def request_friend(body: RequestIn, user=Depends(current_user), conn=Depends(db)):
    me = user["id"]
    target = conn.execute(
        "SELECT id, username FROM users WHERE username=?", (body.username.strip(),)
    ).fetchone()
    if target is None:
        raise HTTPException(status_code=404, detail="没有这个用户")
    tid = target["id"]
    if tid == me:
        raise HTTPException(status_code=400, detail="不能加自己为好友")
    if _are_friends(conn, me, tid):
        raise HTTPException(status_code=409, detail="你们已经是好友了")

    # 对方已经申请过我：直接互相成为好友
    reverse = conn.execute(
        "SELECT id FROM friend_requests WHERE from_id=? AND to_id=? AND status='pending'",
        (tid, me),
    ).fetchone()
    if reverse is not None:
        conn.execute(
            "UPDATE friend_requests SET status='accepted', handled_at=datetime('now','localtime') WHERE id=?",
            (reverse["id"],),
        )
        _make_friends(conn, me, tid)
        return {"ok": True, "status": "friends", "message": "对方之前也申请过你，已直接成为好友"}

    existing = conn.execute(
        "SELECT id, status FROM friend_requests WHERE from_id=? AND to_id=?", (me, tid)
    ).fetchone()
    if existing is not None:
        if existing["status"] == "pending":
            return {"ok": True, "status": "pending", "message": "申请已发出，等待对方确认"}
        # 之前被拒过：改回 pending 允许再申请一次
        conn.execute(
            "UPDATE friend_requests SET status='pending', created_at=datetime('now','localtime'), handled_at=NULL WHERE id=?",
            (existing["id"],),
        )
        return {"ok": True, "status": "pending", "message": "已重新发出好友申请"}

    conn.execute("INSERT INTO friend_requests(from_id, to_id) VALUES(?,?)", (me, tid))
    return {"ok": True, "status": "pending", "message": "好友申请已发出"}


@router.post("/api/friends/respond")
def respond_friend(body: RespondIn, user=Depends(current_user), conn=Depends(db)):
    row = conn.execute(
        "SELECT id, from_id, to_id, status FROM friend_requests WHERE id=?",
        (body.request_id,),
    ).fetchone()
    if row is None or row["to_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="申请不存在")
    if row["status"] != "pending":
        raise HTTPException(status_code=409, detail="这条申请已经处理过了")

    status = "accepted" if body.accept else "rejected"
    conn.execute(
        "UPDATE friend_requests SET status=?, handled_at=datetime('now','localtime') WHERE id=?",
        (status, row["id"]),
    )
    if body.accept:
        _make_friends(conn, row["from_id"], row["to_id"])
        return {"ok": True, "message": "已同意，你们现在是好友"}
    return {"ok": True, "message": "已拒绝这条申请"}


@router.delete("/api/friends/{uid}")
def remove_friend(uid: int, user=Depends(current_user), conn=Depends(db)):
    me = user["id"]
    if not _are_friends(conn, me, uid):
        raise HTTPException(status_code=404, detail="对方不是你的好友")
    conn.execute(
        "DELETE FROM friendships WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)",
        (me, uid, uid, me),
    )
    return {"ok": True, "message": "已删除好友"}


@router.get("/api/messages/unread")
def unread_summary(user=Depends(current_user), conn=Depends(db)):
    rows = conn.execute(
        """
        SELECT from_id AS uid, COUNT(*) AS n
        FROM messages WHERE to_id=? AND read_at IS NULL
        GROUP BY from_id
        """,
        (user["id"],),
    ).fetchall()
    by_friend = {str(r["uid"]): r["n"] for r in rows}
    msgs = sum(by_friend.values())
    # 0.15.0：待处理的好友申请也算「有新消息」，否则有人加好友时顶栏一点提示都没有
    req = conn.execute(
        "SELECT COUNT(*) AS n FROM friend_requests WHERE to_id=? AND status='pending'",
        (user["id"],),
    ).fetchone()
    requests = req["n"] if req else 0
    return {
        "total": msgs + requests,
        "messages": msgs,
        "requests": requests,
        "by_friend": by_friend,
    }


@router.get("/api/messages/{uid}")
def conversation(uid: int, after: int = 0, user=Depends(current_user), conn=Depends(db)):
    me = user["id"]
    if not _are_friends(conn, me, uid):
        raise HTTPException(status_code=403, detail="只能和好友聊天")
    peer = conn.execute(
        "SELECT id, username, is_admin, created_at FROM users WHERE id=?", (uid,)
    ).fetchone()
    if peer is None:
        raise HTTPException(status_code=404, detail="用户不存在")

    rows = conn.execute(
        """
        SELECT id, from_id, to_id, body, created_at, read_at
        FROM messages
        WHERE ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) AND id > ?
        ORDER BY id ASC
        LIMIT 200
        """,
        (me, uid, uid, me, max(0, int(after))),
    ).fetchall()

    # 打开会话即把对方发给我的未读标为已读
    conn.execute(
        "UPDATE messages SET read_at=datetime('now','localtime') "
        "WHERE from_id=? AND to_id=? AND read_at IS NULL",
        (uid, me),
    )

    return {
        "friend": user_public(peer),
        "messages": [
            {
                "id": r["id"],
                "from_me": r["from_id"] == me,
                "body": r["body"],
                "created_at": r["created_at"],
            }
            for r in rows
        ],
    }


@router.post("/api/messages")
def send_message(body: MessageIn, user=Depends(current_user), conn=Depends(db)):
    me = user["id"]
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="消息不能为空")
    if not _are_friends(conn, me, body.to):
        raise HTTPException(status_code=403, detail="只能给好友发消息")
    cur = conn.execute(
        "INSERT INTO messages(from_id, to_id, body) VALUES(?,?,?)", (me, body.to, text)
    )
    row = conn.execute(
        "SELECT id, body, created_at FROM messages WHERE id=?", (cur.lastrowid,)
    ).fetchone()
    return {
        "ok": True,
        "id": row["id"],
        "message": {
            "id": row["id"],
            "from_me": True,
            "body": row["body"],
            "created_at": row["created_at"],
        },
    }

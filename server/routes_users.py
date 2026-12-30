# -*- coding: utf-8 -*-
"""用户查询与管理员接口。"""

from fastapi import APIRouter, Depends, HTTPException

from .deps import admin_user, current_user, db, user_public

router = APIRouter(tags=["users"])


@router.get("/api/users/search")
def search_users(q: str = "", user=Depends(current_user), conn=Depends(db)):
    """按用户名前缀/模糊搜索（不返回密码等敏感字段）。"""
    keyword = (q or "").strip()
    if not keyword:
        return {"users": []}
    if len(keyword) > 20:
        raise HTTPException(status_code=400, detail="搜索关键词过长")
    like = "%" + keyword.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = conn.execute(
        """
        SELECT id, username, is_admin, created_at
        FROM users
        WHERE id != ? AND username LIKE ? ESCAPE '\\'
        ORDER BY is_admin DESC, id ASC
        LIMIT 20
        """,
        (user["id"], like),
    ).fetchall()
    return {"users": [user_public(r) for r in rows]}


@router.get("/api/admin/users")
def admin_list_users(_admin=Depends(admin_user), conn=Depends(db)):
    rows = conn.execute(
        """
        SELECT u.id, u.username, u.is_admin, u.created_at,
               (SELECT COUNT(*) FROM games g WHERE g.user_id = u.id) AS game_count
        FROM users u
        ORDER BY u.id ASC
        """
    ).fetchall()
    return {
        "users": [
            {
                "id": r["id"],
                "username": r["username"],
                "is_admin": bool(r["is_admin"]),
                "created_at": r["created_at"],
                "game_count": r["game_count"],
            }
            for r in rows
        ]
    }


@router.delete("/api/admin/users/{uid}")
def admin_delete_user(uid: int, admin=Depends(admin_user), conn=Depends(db)):
    if uid == admin["id"]:
        raise HTTPException(status_code=400, detail="不能删除当前登录的管理员账号")
    row = conn.execute("SELECT id, is_admin FROM users WHERE id=?", (uid,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    conn.execute("DELETE FROM users WHERE id=?", (uid,))
    return {"ok": True, "message": "用户及其棋谱已删除"}

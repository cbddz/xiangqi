# -*- coding: utf-8 -*-
"""FastAPI 公共依赖：数据库连接、当前登录用户、管理员校验。"""

from fastapi import Depends, Header, HTTPException

from .db import get_conn
from .security import parse_token


def db():
    conn = get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _user_from_header(authorization: str, conn):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="请先登录")
    token = authorization.split(" ", 1)[1].strip()
    uid = parse_token(token)
    if uid is None:
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    row = conn.execute(
        "SELECT id, username, is_admin, created_at FROM users WHERE id=?",
        (uid,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="账号不存在或已注销")
    return row


def current_user(authorization: str = Header(default=""), conn=Depends(db)):
    return _user_from_header(authorization, conn)


def admin_user(user=Depends(current_user)):
    if not user["is_admin"]:
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user


def user_public(row) -> dict:
    return {
        "id": row["id"],
        "username": row["username"],
        "is_admin": bool(row["is_admin"]),
        "created_at": row["created_at"],
    }

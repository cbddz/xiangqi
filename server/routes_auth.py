# -*- coding: utf-8 -*-
"""账号接口：注册、登录、当前用户、改密、注销。"""

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .deps import current_user, db, user_public
from .security import hash_password, make_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

USERNAME_RE = re.compile(r"^[\w\u4e00-\u9fa5]{3,20}$", re.UNICODE)


class AuthIn(BaseModel):
    username: str = Field(min_length=3, max_length=20)
    password: str = Field(min_length=6, max_length=64)


class PasswordChangeIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=64)


class DeleteIn(BaseModel):
    password: str


def _validate_username(username: str):
    if not USERNAME_RE.match(username):
        raise HTTPException(
            status_code=400,
            detail="用户名需为 3-20 位中英文、数字或下划线",
        )


def _issue(user_row):
    return {"token": make_token(user_row["id"]), "user": user_public(user_row)}


@router.post("/register")
def register(body: AuthIn, conn=Depends(db)):
    username = body.username.strip()
    _validate_username(username)

    exists = conn.execute(
        "SELECT 1 FROM users WHERE username=?", (username,)
    ).fetchone()
    if exists:
        raise HTTPException(status_code=409, detail="用户名已被注册")

    # 第一个注册的账号自动成为管理员，方便毕设演示后台；之后均为普通用户
    user_count = conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
    is_admin = 1 if user_count == 0 else 0

    cur = conn.execute(
        "INSERT INTO users(username, password_hash, is_admin) VALUES(?,?,?)",
        (username, hash_password(body.password), is_admin),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, username, is_admin, created_at FROM users WHERE id=?",
        (cur.lastrowid,),
    ).fetchone()
    return _issue(row)


@router.post("/login")
def login(body: AuthIn, conn=Depends(db)):
    username = body.username.strip()
    row = conn.execute(
        "SELECT * FROM users WHERE username=?", (username,)
    ).fetchone()
    # 用户名和密码错误返回同一句，避免被用来枚举已注册用户
    if row is None or not verify_password(body.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    safe = {k: row[k] for k in ("id", "username", "is_admin", "created_at")}
    return _issue(safe)


@router.get("/me")
def me(user=Depends(current_user)):
    return {"user": user_public(user)}


@router.post("/change-password")
def change_password(body: PasswordChangeIn, user=Depends(current_user), conn=Depends(db)):
    full = conn.execute(
        "SELECT password_hash FROM users WHERE id=?", (user["id"],)
    ).fetchone()
    if not verify_password(body.old_password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="原密码不正确")
    if body.old_password == body.new_password:
        raise HTTPException(status_code=400, detail="新密码不能与原密码相同")
    conn.execute(
        "UPDATE users SET password_hash=? WHERE id=?",
        (hash_password(body.new_password), user["id"]),
    )
    return {"ok": True, "message": "密码已修改，请重新登录"}


@router.post("/delete")
def delete_account(body: DeleteIn, user=Depends(current_user), conn=Depends(db)):
    full = conn.execute(
        "SELECT password_hash FROM users WHERE id=?", (user["id"],)
    ).fetchone()
    if not verify_password(body.password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="密码不正确，无法注销")
    # games 表外键 ON DELETE CASCADE，会一并删除该用户的棋谱
    conn.execute("DELETE FROM users WHERE id=?", (user["id"],))
    return {"ok": True, "message": "账号已注销"}

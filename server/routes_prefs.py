# -*- coding: utf-8 -*-
"""0.15.0 界面偏好：左右侧栏显隐、卡片折叠状态。

后端只存一个 JSON 字符串，不解释里面的 key——界面怎么变都在前端，
换布局不用改表结构。按账号存，所以换台电脑登录同一个账号还是自己的样子；
游客只用浏览器 localStorage。
"""

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .deps import current_user, db

router = APIRouter(tags=["prefs"])

MAX_BYTES = 4000


class PrefsIn(BaseModel):
    prefs: dict


@router.get("/api/prefs")
def get_prefs(user=Depends(current_user), conn=Depends(db)):
    row = conn.execute(
        "SELECT data, updated_at FROM user_prefs WHERE user_id=?", (user["id"],)
    ).fetchone()
    if row is None:
        return {"prefs": {}, "updated_at": ""}
    try:
        data = json.loads(row["data"] or "{}")
    except ValueError:
        data = {}
    return {"prefs": data, "updated_at": row["updated_at"]}


@router.post("/api/prefs")
def save_prefs(body: PrefsIn, user=Depends(current_user), conn=Depends(db)):
    text = json.dumps(body.prefs, ensure_ascii=False, separators=(",", ":"))
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="设置内容过大")
    conn.execute(
        """
        INSERT INTO user_prefs(user_id, data, updated_at)
        VALUES(?, ?, datetime('now','localtime'))
        ON CONFLICT(user_id) DO UPDATE SET
            data = excluded.data,
            updated_at = excluded.updated_at
        """,
        (user["id"], text),
    )
    return {"ok": True}

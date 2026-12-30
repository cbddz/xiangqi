# -*- coding: utf-8 -*-
"""登录用户的云端棋谱：增（保存/更新）、查（列表/详情）、改（备注）、删。"""

import json

from fastapi import APIRouter, Depends, HTTPException

from .deps import current_user, db

router = APIRouter(prefix="/api/records", tags=["records"])


def _moves_count(raw: str) -> int:
    try:
        return len(json.loads(raw or "[]"))
    except (ValueError, TypeError):
        return 0


def _list_item(r) -> dict:
    return {
        "id": r["id"],
        "created": r["created"] or "",
        "player_side": r["player_side"] or "r",
        "level": r["level"],
        "status": r["status"] or "",
        "reason": r["reason"] or "",
        "result_text": r["result_text"] or "",
        # 与前端 localStorage 版一致：列表里的 moves 是步数（数字）
        "moves": _moves_count(r["moves_json"]),
        "ai_engine": r["ai_engine"] or "builtin",
        "note": r["note"] or "",
    }


def _detail(r) -> dict:
    item = _list_item(r)
    try:
        item["moves"] = json.loads(r["moves_json"] or "[]")
    except (ValueError, TypeError):
        item["moves"] = []
    item["fen"] = r["fen"] or ""
    return item


@router.post("")
def upsert_record(record: dict, user=Depends(current_user), conn=Depends(db)):
    gid = str(record.get("id") or "").strip()
    if not gid:
        raise HTTPException(status_code=400, detail="缺少棋谱 id")
    moves = record.get("moves") if isinstance(record.get("moves"), list) else []
    moves_json = json.dumps(moves, ensure_ascii=False)

    conn.execute(
        """
        INSERT INTO games
          (id, user_id, created, player_side, level, status, reason,
           result_text, moves_json, fen, ai_engine, note, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?, datetime('now','localtime'))
        ON CONFLICT(user_id, id) DO UPDATE SET
          created=excluded.created,
          player_side=excluded.player_side,
          level=excluded.level,
          status=excluded.status,
          reason=excluded.reason,
          result_text=excluded.result_text,
          moves_json=excluded.moves_json,
          fen=excluded.fen,
          ai_engine=excluded.ai_engine,
          updated_at=datetime('now','localtime')
        """,
        (
            gid, user["id"], record.get("created", ""),
            record.get("player_side", "r"), int(record.get("level") or 2),
            record.get("status", ""), record.get("reason", ""),
            record.get("result_text", ""), moves_json,
            record.get("fen", ""), record.get("ai_engine", "builtin"),
            record.get("note", ""),
        ),
    )
    return {"ok": True, "id": gid}


@router.get("")
def list_records(user=Depends(current_user), conn=Depends(db)):
    rows = conn.execute(
        "SELECT * FROM games WHERE user_id=? ORDER BY updated_at DESC, id DESC LIMIT 200",
        (user["id"],),
    ).fetchall()
    return {"records": [_list_item(r) for r in rows]}


@router.get("/{gid}")
def get_record(gid: str, user=Depends(current_user), conn=Depends(db)):
    r = conn.execute(
        "SELECT * FROM games WHERE user_id=? AND id=?", (user["id"], gid)
    ).fetchone()
    if r is None:
        raise HTTPException(status_code=404, detail="棋谱不存在")
    return _detail(r)


@router.put("/{gid}")
def update_note(gid: str, body: dict, user=Depends(current_user), conn=Depends(db)):
    note = str(body.get("note", ""))[:200]
    cur = conn.execute(
        "UPDATE games SET note=?, updated_at=datetime('now','localtime') "
        "WHERE user_id=? AND id=?",
        (note, user["id"], gid),
    )
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="棋谱不存在")
    return {"ok": True, "note": note}


@router.delete("/{gid}")
def delete_record(gid: str, user=Depends(current_user), conn=Depends(db)):
    cur = conn.execute(
        "DELETE FROM games WHERE user_id=? AND id=?", (user["id"], gid)
    )
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="棋谱不存在")
    return {"ok": True}

# -*- coding: utf-8 -*-
"""棋谱持久化：先落 JSON 文件，后续换 MySQL 时只需替换本模块。"""

import json
import os
import time

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data", "games")


def now_str():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def _ensure_dir():
    os.makedirs(DATA_DIR, exist_ok=True)


def save(record):
    _ensure_dir()
    path = os.path.join(DATA_DIR, record["id"] + ".json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(record, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)
    return path


def list_games(limit=30):
    _ensure_dir()
    items = []
    for name in os.listdir(DATA_DIR):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(DATA_DIR, name), encoding="utf-8") as f:
                rec = json.load(f)
        except Exception:
            continue
        items.append({
            "id": rec.get("id"),
            "created": rec.get("created", ""),
            "result_text": rec.get("result_text", ""),
            "moves": len(rec.get("moves", [])),
            "level": rec.get("level"),
        })
    items.sort(key=lambda x: x["created"], reverse=True)
    return items[:limit]


def load(gid):
    if any(ch in gid for ch in "/\\.."):
        raise ValueError("非法 id")
    path = os.path.join(DATA_DIR, gid + ".json")
    if not os.path.isfile(path):
        raise KeyError("棋谱不存在")
    with open(path, encoding="utf-8") as f:
        return json.load(f)

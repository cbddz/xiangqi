# -*- coding: utf-8 -*-
"""SQLite 数据库连接与初始化。

毕设第一期刻意不引入 SQLAlchemy/MySQL 驱动：只用 Python 自带的 sqlite3，
Windows 上 `pip install -r requirements.txt` 后即可运行；以后要换 MySQL，
只需把本模块的连接与占位符（?）换成对应驱动，上层 SQL 基本不用动。
"""

import os
import sqlite3
import threading

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
# 测试时可用环境变量 XQ_DB 指向临时库，避免污染正式数据
DB_PATH = os.environ.get("XQ_DB") or os.path.join(DATA_DIR, "xiangqi.db")

_lock = threading.Lock()


def _ensure_dir():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)


def get_conn():
    """每个请求一个连接（FastAPI 依赖里用完即关）。"""
    _ensure_dir()
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db():
    """建表（已存在则跳过）。"""
    _ensure_dir()
    with _lock, get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                username      TEXT    NOT NULL UNIQUE,
                password_hash TEXT    NOT NULL,
                is_admin      INTEGER NOT NULL DEFAULT 0,
                created_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS games (
                id           TEXT    NOT NULL,
                user_id      INTEGER NOT NULL,
                created      TEXT    DEFAULT '',
                player_side  TEXT    DEFAULT 'r',
                level        INTEGER DEFAULT 2,
                status       TEXT    DEFAULT 'playing',
                reason       TEXT    DEFAULT '',
                result_text  TEXT    DEFAULT '',
                moves_json   TEXT    NOT NULL DEFAULT '[]',
                fen          TEXT    DEFAULT '',
                ai_engine    TEXT    DEFAULT 'builtin',
                note         TEXT    NOT NULL DEFAULT '',
                updated_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                PRIMARY KEY (user_id, id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_games_user_time
                ON games(user_id, updated_at DESC);

            -- 0.14.0 好友与私信
            CREATE TABLE IF NOT EXISTS friendships (
                user_id    INTEGER NOT NULL,
                friend_id  INTEGER NOT NULL,
                created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                PRIMARY KEY (user_id, friend_id),
                FOREIGN KEY (user_id)   REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS friend_requests (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                from_id    INTEGER NOT NULL,
                to_id      INTEGER NOT NULL,
                status     TEXT    NOT NULL DEFAULT 'pending',
                created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                handled_at TEXT,
                UNIQUE (from_id, to_id),
                FOREIGN KEY (from_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (to_id)   REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS messages (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                from_id    INTEGER NOT NULL,
                to_id      INTEGER NOT NULL,
                body       TEXT    NOT NULL,
                created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                read_at    TEXT,
                FOREIGN KEY (from_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (to_id)   REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_messages_to_unread
                ON messages(to_id, read_at);
            CREATE INDEX IF NOT EXISTS idx_messages_pair
                ON messages(from_id, to_id, id);

            -- 0.15.0 界面偏好（左右侧栏显隐、卡片折叠），按账号存一份
            CREATE TABLE IF NOT EXISTS user_prefs (
                user_id    INTEGER PRIMARY KEY,
                data       TEXT    NOT NULL DEFAULT '{}',
                updated_at TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        conn.commit()


# 模块导入即确保表存在，uvicorn 启动时不用额外调用
init_db()

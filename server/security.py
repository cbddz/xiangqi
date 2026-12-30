# -*- coding: utf-8 -*-
"""密码哈希与登录 Token（全部用标准库实现，避免在 Windows 上编译 bcrypt）。

- 密码：PBKDF2-HMAC-SHA256 + 每用户随机盐，迭代 20 万次；数据库里不存明文。
- Token：HMAC-SHA256 签名的轻量令牌（base64(payload).sign），带过期时间。
  毕设演示足够；生产环境可换成 JWT 或服务端 Session。
"""

import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from .db import DATA_DIR

ITERATIONS = 200_000
TOKEN_TTL = 7 * 24 * 3600
_SECRET_FILE = os.path.join(DATA_DIR, "secret.key")


def _load_secret():
    os.makedirs(DATA_DIR, exist_ok=True)
    if os.path.exists(_SECRET_FILE):
        with open(_SECRET_FILE, "rb") as f:
            key = f.read().strip()
            if key:
                return key
    key = secrets.token_bytes(32)
    with open(_SECRET_FILE, "wb") as f:
        f.write(key)
    try:
        os.chmod(_SECRET_FILE, 0o600)
    except OSError:
        # Windows 上 chmod 语义有限，忽略
        pass
    return key


SECRET = _load_secret()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"),
                             bytes.fromhex(salt), ITERATIONS)
    return "pbkdf2$%d$%s$%s" % (ITERATIONS, salt, dk.hex())


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"),
            bytes.fromhex(salt_hex), int(iters),
        )
        return hmac.compare_digest(dk.hex(), hash_hex)
    except (ValueError, TypeError):
        return False


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64decode(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def make_token(user_id: int) -> str:
    payload = {"uid": user_id, "exp": int(time.time()) + TOKEN_TTL}
    body = _b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(SECRET, body.encode("ascii"), hashlib.sha256).hexdigest()
    return body + "." + sig


def parse_token(token: str):
    """返回 user_id；无效/过期返回 None。"""
    if not token or "." not in token:
        return None
    body, sig = token.rsplit(".", 1)
    expect = hmac.new(SECRET, body.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expect):
        return None
    try:
        payload = json.loads(_b64decode(body))
    except Exception:
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    return payload.get("uid")

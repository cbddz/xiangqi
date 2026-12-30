# -*- coding: utf-8 -*-
"""0.13.0 本地全栈入口：同一端口同时提供象棋静态页面和账号/棋谱 API。

运行：
    python run.py
然后浏览器打开 http://127.0.0.1:8000

- 未启动本服务时，web/ 仍是纯静态象棋（游客模式），但不能注册/云存档。
- 局域网手机演示用 http://本机局域网IP:8000 。
"""

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from server import routes_auth, routes_prefs, routes_records, routes_social, routes_users

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")

app = FastAPI(title="中国象棋网站 - 本地全栈版", version="0.16.0")

# 账号用 Authorization 头传 Token，不依赖 Cookie；放开本机/局域网跨域便于调试
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"ok": True, "version": "0.16.0", "auth": True}


app.include_router(routes_auth.router)
app.include_router(routes_users.router)
app.include_router(routes_social.router)
app.include_router(routes_prefs.router)
app.include_router(routes_records.router)

# 静态页面必须最后挂载，否则会吃掉 /api 路由
if os.path.isdir(WEB_DIR):
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")

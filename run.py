# -*- coding: utf-8 -*-
"""启动脚本：python run.py

默认只给本机用（http://127.0.0.1:8000）。
要让同一局域网的其他电脑/手机访问，加上 --host 0.0.0.0（见 README「局域网访问」）：
    python run.py --host 0.0.0.0
"""

import argparse
import os
import socket

import uvicorn


def lan_ip():
    """取本机在局域网里的地址（连一个外部地址但不真的发包，用来看默认出口网卡）"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("223.5.5.5", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    parser = argparse.ArgumentParser(description="象棋 AI 助教")
    # 云平台（Render / Hugging Face Spaces / Railway…）会注入 PORT 环境变量，
    # 且要求监听 0.0.0.0，所以这里优先吃环境变量，本地不加任何参数还是 127.0.0.1:8000
    env_port = os.environ.get("PORT")
    parser.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0" if env_port else "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(env_port) if env_port else 8000)
    parser.add_argument("--reload", action="store_true", help="开发模式热重载")
    args = parser.parse_args()

    print("=" * 56)
    print("  象棋 0.13.0 · 游客对弈 + 账号/云棋谱")
    if args.host in ("0.0.0.0", "::"):
        print("  本机访问： http://127.0.0.1:%d" % args.port)
        print("  局域网访问： http://%s:%d" % (lan_ip(), args.port))
        print("  （其他电脑要能连上，需同网段 + Windows 防火墙放行 %d 端口）" % args.port)
    else:
        print("  打开浏览器访问： http://%s:%d" % (args.host, args.port))
        print("  想让别的电脑访问： python run.py --host 0.0.0.0")
    print("=" * 56)
    uvicorn.run("webapp:app", host=args.host, port=args.port, reload=args.reload)


if __name__ == "__main__":
    main()

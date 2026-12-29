# 象棋 · AI 对弈与助教 —— 云服务器部署镜像
#
# 构建（在项目根目录执行）：
#   docker build -f deploy/Dockerfile -t xiangqi:0.9.0 .
# 运行：
#   docker run -d --name xiangqi -p 127.0.0.1:8000:8000 -v /srv/xiangqi-data:/app/data xiangqi:0.9.0
#   注意 -p 只绑 127.0.0.1：外网通过 Nginx / 平台反代进来，容器端口不直接暴露。
#
# 引擎说明：engine/ 里默认是 Windows 的 pikafish.exe，Linux 容器里跑不起来，
# 会自动退回「内置简易 AI」（功能全在，棋力明显弱）。想用真引擎就把 Linux 版
# pikafish + pikafish.nnue 覆盖进 engine/ 再构建，细节见 deploy/DEPLOY.md。

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY app ./app
COPY static ./static
COPY run.py VERSION ./
# 引擎与题库数据：有就用，没有也能跑
COPY engine ./engine

# 棋谱落盘目录（建议挂 volume，容器删了数据还在）
RUN mkdir -p /app/data/games
VOLUME ["/app/data"]

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/meta', timeout=4).status==200 else 1)"

CMD ["python", "run.py", "--host", "0.0.0.0", "--port", "8000"]

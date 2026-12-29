# 部署到公网（电脑关机也能访问）

> **先明确一件事**：网站是由你自己的电脑在"服务"的。电脑一关机，进程没了，再怎么配域名、端口映射都没用。
> 所以"别人随时能访问 + 我电脑可以随便关机"这俩要求同时成立，只有一个办法：
> **把站点搬到一台 7×24 在线的机器上（云服务器），你自己的电脑退回"只写代码"的角色。**
> 这也正好满足你"保证本机安全"的要求——本机不对外开任何端口、不做端口映射、不暴露家庭 IP。

## 一、选哪台机器

| 方案 | 成本 | 优点 | 坑 |
|---|---|---|---|
| **Oracle Cloud 永久免费 ARM 实例**（推荐先试） | 0 元 | 4 核 24G / 200G，永久免费，够跑引擎 | 注册要信用卡验证；热门区域常"容量不足"，换个区域或重试 |
| **阿里云/腾讯云 学生机**（2 核 2G，Ubuntu 22.04） | 约 10~15 元/月 | 国内延迟低，答辩现场最稳；同一家云有"轻量应用服务器"更省事 | 用域名 + 80/443 需要 **ICP 备案**；不想备案就别绑域名，用「IP:端口」或选香港/新加坡地域 |
| **Render / Hugging Face Spaces**（Docker 免费层） | 0 元 | 上传仓库就出公网地址，自带 HTTPS | 免费层会休眠（首次打开等 30s+）；内存小，Pikafish 可能跑不动，会退回内置 AI；答辩当天别指望它稳 |

结论：**答辩/长期展示走「便宜 VPS + 域名 + HTTPS」**；只是自己玩玩、给同学看看，先用 Oracle 免费机。

## 二、服务器通用步骤（Ubuntu 22.04 为例，已包含本项目的 `deploy/` 物料）

```bash
# 1) 传代码（在你自己电脑上执行；把 IP / 路径换成你的）
scp -r xiangqi ubuntu@服务器IP:/tmp/xiangqi

# 2) 服务器上：建普通用户，别用 root 跑服务
sudo useradd -m -s /bin/bash xiangqi
sudo mv /tmp/xiangqi /opt/xiangqi && sudo chown -R xiangqi:xiangqi /opt/xiangqi

# 3) 装依赖（用 venv，别污染系统 Python）
sudo apt update && sudo apt install -y python3-venv python3-pip nginx
sudo -u xiangqi python3 -m venv /opt/xiangqi/.venv
sudo -u xiangqi /opt/xiangqi/.venv/bin/pip install -r /opt/xiangqi/requirements.txt

# 4) 交给 systemd 守护（模板见 deploy/xiangqi.service，已只监听 127.0.0.1）
sudo cp /opt/xiangqi/deploy/xiangqi.service /etc/systemd/system/xiangqi.service
sudo systemctl daemon-reload && sudo systemctl enable --now xiangqi
systemctl status xiangqi --no-pager          # 看到 active (running) 就对了
curl -s http://127.0.0.1:8000/api/meta       # 应返回 {"version":"..."} 

# 5) Nginx 反代（模板见 deploy/nginx-xiangqi.conf，把域名换成你的）
sudo cp /opt/xiangqi/deploy/nginx-xiangqi.conf /etc/nginx/sites-available/xiangqi
sudo ln -s /etc/nginx/sites-available/xiangqi /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 6) 免费 HTTPS（域名已解析到这台机器，且 80 端口能通）
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d xiangqi.example.com
```

不想用域名就跳过 5、6 两步，直接让同学访问 `http://服务器公网IP:8000`——但那样 8000 就必须对公网开放，
安全性差一档（见第五节）。

### 用 Docker 的话（更省事，镜像和反向代理都写好了）

```bash
cd /opt/xiangqi
sudo docker build -f deploy/Dockerfile -t xiangqi:latest .
sudo docker run -d --name xiangqi --restart=always \
  -p 127.0.0.1:8000:8000 -v /srv/xiangqi-data:/app/data xiangqi:latest
# 注意 -p 写的是 127.0.0.1:8000:8000：容器端口只在机器内部可用，外网照样走 Nginx
```

## 三、引擎（决定棋力，不影响功能）

项目里的 `engine/pikafish.exe` 是 **Windows 版**，Linux 服务器上跑不起来，程序会自动退回
`app/ai_builtin.py` 的内置简易 AI —— 所有功能（对弈、胜率、复盘、闯关、讲棋）都在，只是棋力弱。

要用真引擎，在服务器上换成 Linux 版：

```bash
cd /opt/xiangqi/engine
# GitHub 直连常被墙，加 gh-proxy 前缀（在国内机器上已验证可用）
wget -O pikafish https://gh-proxy.com/https://github.com/official-pikafish/Pikafish/releases/latest/download/Pikafish-Linux-x86-64-universal
chmod +x pikafish
# 权重文件（约 40MB+，跟 Windows 版同一个 .nnue，也可以直接从本机 scp 上去）
# 放好 engine/pikafish.nnue 后重启：sudo systemctl restart xiangqi
curl -s http://127.0.0.1:8000/api/meta     # ai 字段变成 pikafish 就成功了
```

也可以不改目录，用环境变量指定：`Environment=PIKAFISH_PATH=/opt/pikafish/pikafish`。

## 四、数据与备份

- 棋谱落在 `data/games/*.json`；Docker 部署挂 `-v /srv/xiangqi-data:/app/data`。
- 闯关进度 `SOLVED_PUZZLES` 现在只在内存里，重启清空（后续接数据库时一并解决）。
- 备份就一条 cron：`0 4 * * * tar czf /srv/backup/xiangqi-$(date +\%F).tgz /srv/xiangqi-data`。

## 五、安全清单（对应"保证我电脑自身安全"）

**你自己这台电脑**
1. 保持默认 `python run.py`（只监听 `127.0.0.1`），**不要在路由器上做端口映射 / UPnP / DMZ**，
   也不要装"内网穿透"把 8000 直接抛到公网——那等于把家/宿舍的机器挂到互联网上被扫描。
2. 需要给同宿舍同学看时，用 `启动局域网.bat`（`--host 0.0.0.0`）+ 防火墙只放行"专用网络"，
   看完就关掉；用完把 Windows 网络配置文件保持在「专用」，不要为图方便切「公用 + 全放行」。
3. 公网演示一律用云服务器，本机只负责 `git push` / `scp`。

**云服务器**
1. 安全组 / 防火墙**只开 22、80、443**；8000 只在机器内部（`127.0.0.1`），不对外。
2. 用普通用户跑服务（`User=xiangqi`），别用 root；SSH 改成密钥登录并关掉密码登录。
3. `sudo apt install -y fail2ban` 挡 SSH 爆破；系统每周 `unattended-upgrades` 自动打补丁。
4. 数据库/后台管理这类东西将来要加，也别直接暴露到公网，一律走 Nginx + 鉴权。
5. 不用时直接关机/释放实例，别留着一个"没人管但开着公网端口"的机器。

## 六、答辩当天的建议

1. 提前一天把站点跑通，`curl -I https://你的域名` 看到 200 再睡。
2. 现场网络不确定时，本机留一份 `启动局域网.bat` 兜底：连手机热点，让评委用同一热点访问
   `http://<本机IP>:8000`，一样能演示。
3. 投影演示优先用域名 + HTTPS，比"IP:端口"体面，也顺便在论文里体现"部署上线"这一环。

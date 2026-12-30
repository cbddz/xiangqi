@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PY_CMD=python"
python --version >nul 2>nul
if errorlevel 1 set "PY_CMD=py -3"
echo ============================================================
echo   象棋 0.13.0 · 局域网模式
echo   同一 WiFi / 同一交换机的电脑、手机可通过局域网 IP 访问
echo   首次弹出 Windows 防火墙提示时，请勾选“专用网络”
echo ============================================================
%PY_CMD% -m pip install -r requirements.txt
if errorlevel 1 (
  echo.
  echo 依赖安装失败，请把本窗口里的红色报错截图发回。
  pause
  exit /b 1
)
%PY_CMD% run.py --host 0.0.0.0 --port 8000
pause

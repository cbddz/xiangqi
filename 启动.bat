@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PY_CMD=python"
python --version >nul 2>nul
if errorlevel 1 set "PY_CMD=py -3"
echo ============================================
echo   象棋 0.13.0 · 游客对弈 + 账号/云棋谱
echo   启动后请用浏览器打开 http://127.0.0.1:8000
echo   关闭本窗口即停止账号服务；游客象棋页面仍可单独部署
echo ============================================
%PY_CMD% -m pip install -r requirements.txt
if errorlevel 1 (
  echo.
  echo 依赖安装失败，请把本窗口里的红色报错截图发回。
  pause
  exit /b 1
)
%PY_CMD% run.py
pause

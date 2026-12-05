@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

title Gargantua - 公式黑洞一键启动

cd /d "%~dp0"

echo ==================================================
echo   Gargantua — Singularity of Equations
echo   正在准备启动本地预览服务...
echo ==================================================
echo.

:: 检查 Node.js 环境
where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js (https://nodejs.org/^) 后重试。
    echo.
    pause
    exit /b 1
)

:: 如缺少依赖则自动安装
if not exist "node_modules" (
    echo [1/2] 检测到尚未安装依赖，正在执行 npm install ...
    call npm install
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装失败，请检查网络或 npm 配置。
        pause
        exit /b 1
    )
    echo.
)

set "URL=http://127.0.0.1:5173/"

:: 若 5173 端口已在运行，直接打开浏览器即可
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul 2>nul
if %errorlevel%==0 (
    echo [提示] 检测到本地服务已在运行，正在为你打开浏览器...
    start "" "%URL%"
    timeout /t 2 >nul
    exit /b 0
)

echo [启动] 正在启动 Vite 开发服务器，稍后将自动打开浏览器...
echo [地址] %URL%
echo [提示] 按 Ctrl + C 可停止服务。
echo.

:: 延迟 2 秒后自动打开默认浏览器
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start "" "%URL%""

call npm run dev

if errorlevel 1 (
    echo.
    echo [错误] 服务异常退出。
    pause
)
endlocal

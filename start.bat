@echo off
setlocal
set "APP_DIR=%~dp0"
if exist "%APP_DIR%\BiliLocalDesk.exe" (
  start "" "%APP_DIR%\BiliLocalDesk.exe" --open-workbench
  exit /b 0
)
if exist "%LOCALAPPDATA%\Programs\BiliLocalDesk\BiliLocalDesk.exe" (
  start "" "%LOCALAPPDATA%\Programs\BiliLocalDesk\BiliLocalDesk.exe" --open-workbench
  exit /b 0
)
if exist "%LOCALAPPDATA%\Programs\bili-local-desk\BiliLocalDesk.exe" (
  start "" "%LOCALAPPDATA%\Programs\bili-local-desk\BiliLocalDesk.exe" --open-workbench
  exit /b 0
)
if exist "%APP_DIR%\node_modules\.bin\electron.cmd" (
  call npm run start
  exit /b %errorlevel%
)
echo 找不到 BiliLocalDesk.exe 或开发依赖，请先运行安装器，或在项目目录执行 npm install。
pause

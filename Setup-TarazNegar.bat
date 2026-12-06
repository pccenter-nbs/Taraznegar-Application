@echo off
setlocal
pushd "%~dp0"
chcp 65001 > nul
title TarazNegar Accounting - Windows Setup

echo ============================================================
echo        TarazNegar Accounting - Windows Setup Wizard
echo ============================================================
echo Working folder: "%CD%"
echo.

where node > nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is NOT installed on this Windows PC.
  echo Please install Node.js 22 LTS from https://nodejs.org and run Setup-TarazNegar.bat again.
  pause
  exit /b 1
)

echo Choose installation mode:
echo   [1] Quick Install on Windows (Creates Desktop Shortcut + Standalone App Window)
echo   [2] Build Windows Setup.exe Installer (Requires Electron Builder)
echo.
set /p MODE="Enter 1 or 2: "

if "%MODE%"=="2" goto build_exe

:quick_install
echo.
echo [1/3] Installing runtime dependencies...
call npm install --omit=dev --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] npm install failed! Check internet connection.
  pause
  exit /b 1
)

if not exist dist (
  echo [2/3] Building frontend...
  call npm install --legacy-peer-deps
  call npm run build
)
if not exist dist-server\server.mjs (
  call npm install --legacy-peer-deps
  call npm run build:server
)

echo [3/3] Creating Desktop Shortcut and silent launcher...
set "APP_DIR=%CD%"
set "DATA_DIR=%LOCALAPPDATA%\TarazNegarData"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"

(
  echo Set WshShell = CreateObject("WScript.Shell"^)
  echo WshShell.CurrentDirectory = "%APP_DIR%"
  echo Set Env = WshShell.Environment("PROCESS"^)
  echo Env("NODE_ENV"^) = "production"
  echo Env("PORT"^) = "38420"
  echo Env("TARAZNEGAR_DATA_DIR"^) = "%DATA_DIR%"
  echo WshShell.Run "cmd /c node dist-server\server.mjs", 0, False
  echo WScript.Sleep 1800
  echo On Error Resume Next
  echo WshShell.Run "msedge.exe --app=http://127.0.0.1:38420", 1, False
  echo If Err.Number ^<^> 0 Then
  echo   Err.Clear
  echo   WshShell.Run "chrome.exe --app=http://127.0.0.1:38420", 1, False
  echo   If Err.Number ^<^> 0 Then
  echo     WshShell.Run "http://127.0.0.1:38420", 1, False
  echo   End If
  echo End If
) > "%APP_DIR%\Launch-TarazNegar.vbs"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\TarazNegar.lnk'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%APP_DIR%\Launch-TarazNegar.vbs\"'; $s.WorkingDirectory = '%APP_DIR%'; $s.Description = 'TarazNegar Accounting'; $s.Save()"

echo.
echo Installation complete! A "TarazNegar" shortcut has been added to your Desktop.
echo Launching TarazNegar now...
start "" wscript.exe "%APP_DIR%\Launch-TarazNegar.vbs"
pause
exit /b 0

:build_exe
call "%CD%\build-windows-exe.bat"
exit /b %errorlevel%

@echo off
setlocal
pushd "%~dp0"
chcp 65001 > nul
title TarazNegar Accounting - Windows EXE Builder

echo ============================================================
echo   TarazNegar Accounting - Windows Setup EXE Builder
echo ============================================================
echo Working folder: "%CD%"
echo.

where node > nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is NOT installed on this system!
  echo Please download and install Node.js 22 LTS from: https://nodejs.org
  echo Then run build-windows-exe.bat again.
  pause
  exit /b 1
)

where npm > nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH!
  echo Please reinstall Node.js 22 LTS from https://nodejs.org and restart your PC.
  pause
  exit /b 1
)

echo [1/4] Installing project dependencies...
call npm install --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] npm install failed! Check your internet connection and try again.
  pause
  exit /b 1
)

echo.
echo [2/4] Installing Electron 35 and Electron Builder (downloading ~110MB)...
call npm install --no-save --legacy-peer-deps electron@^35.0.0 electron-builder@^25.1.8
if errorlevel 1 (
  echo [ERROR] Failed to install electron / electron-builder.
  pause
  exit /b 1
)

echo.
echo [3/4] Building frontend and backend production bundles...
call npm run build
if errorlevel 1 (
  echo [ERROR] Frontend build failed!
  pause
  exit /b 1
)
call npm run build:server
if errorlevel 1 (
  echo [ERROR] Backend server build failed!
  pause
  exit /b 1
)

echo.
echo [4/4] Packaging Windows Installer (.exe) and Portable (.exe)...
call npx electron-builder --config electron-builder.yml --win
if errorlevel 1 (
  echo [ERROR] electron-builder failed! See error output above.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   SUCCESS! Your .exe files are ready in "release-win":
echo ============================================================
dir /b release-win\*.exe 2>nul
start "" explorer.exe "%CD%\release-win"
pause

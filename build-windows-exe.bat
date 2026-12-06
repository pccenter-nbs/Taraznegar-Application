@echo off
chcp 65001 > nul
echo ====================================================
echo   TarazNegar Accounting - Windows EXE Builder
echo ====================================================
echo.
echo [1/3] Installing dependencies and Electron builder...
call npm install
call npm install --no-save electron electron-builder
echo.
echo [2/3] Building frontend production bundle...
call npm run build
echo.
echo [3/3] Packaging Windows Installer and Portable EXE...
call npx electron-builder --config electron-builder.yml --win
echo.
echo Done! Check the "release-win" folder for your .exe files.
pause

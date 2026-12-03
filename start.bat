@echo off
setlocal
title Lakeview DOT Launcher
set "ROOT=%~dp0"
cd /d "%ROOT%" || goto :failed

echo.
echo ========================================
echo   Lakeview DOT - Local Service Launcher
echo ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js is not installed or is not on PATH.
  goto :failed
)

where npm >nul 2>&1
if errorlevel 1 (
  echo ERROR: npm is not installed or is not on PATH.
  goto :failed
)

if not exist "%ROOT%backend\node_modules\express\package.json" (
  echo ERROR: Backend dependencies are missing.
  echo Run: npm install --prefix backend
  goto :failed
)

if not exist "%ROOT%bot\node_modules\discord.js\package.json" (
  echo ERROR: Bot dependencies are missing.
  echo Run: npm install --prefix bot
  goto :failed
)

if not exist "%ROOT%frontend\node_modules\vite\package.json" (
  echo ERROR: Frontend dependencies are missing.
  echo Run: npm install --prefix frontend
  goto :failed
)

powershell -NoProfile -Command "foreach ($port in 3001,3002,5173) { if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { exit 1 } }"
if errorlevel 1 (
  echo.
  echo ERROR: A default LKDOT port is already in use.
  echo Close the terminal running that service, or free ports 3001, 3002, and 5173.
  echo No existing processes were stopped.
  goto :failed
)

echo Starting backend on http://localhost:3001 ...
start "LKDOT Backend" /D "%ROOT%backend" cmd /k "npm start"

echo Starting Discord bot and sync API on port 3002 ...
start "LKDOT Bot" /D "%ROOT%bot" cmd /k "npm start"

echo Starting website on http://localhost:5173 ...
start "LKDOT Website" /D "%ROOT%frontend" cmd /k "npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo All local services were launched in separate terminal windows.
echo Website: http://localhost:5173
echo Backend: http://localhost:3001
echo Bot sync health: http://localhost:3002/health
echo.
echo Leave the service windows open while using the local website.
echo Close each service window to stop only that service.
echo.
pause
exit /b 0

:failed
echo.
pause
exit /b 1

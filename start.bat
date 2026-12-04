@echo off
setlocal
title Lakeview DOT Launcher
set "ROOT=%~dp0"
cd /d "%ROOT%" || goto :failed
if not defined MAIN_WEBSITE_URL set "MAIN_WEBSITE_URL=https://lakeview-dot-sage.vercel.app/"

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

powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\restart-local-services.ps1"
if errorlevel 1 (
  echo.
  echo ERROR: Could not safely restart the LKDOT services.
  echo Ports occupied by unrecognized processes were left untouched.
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
if defined MAIN_WEBSITE_URL start "" "%MAIN_WEBSITE_URL%"

echo.
echo All local services were launched in separate terminal windows.
echo Website: http://localhost:5173
if defined MAIN_WEBSITE_URL echo Main website: %MAIN_WEBSITE_URL%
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

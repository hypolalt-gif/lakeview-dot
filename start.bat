@echo off
title Lakeview DOT Launcher
echo Cleaning up old processes...
taskkill /F /IM node.exe >nul 2>&1
timeout /t 2 /nobreak >nul

echo Starting Backend...
start cmd /k "title LKDOT Backend && cd backend && node server.js"

echo Starting Discord Bot...
start cmd /k "title LKDOT Bot && cd bot && node bot.js"

echo Starting Frontend Website...
start cmd /k "title LKDOT Website && cd frontend && npm run dev"
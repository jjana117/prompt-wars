@echo off
rem Double-click to host Prompt Wars: starts the server, the tunnel for phones, and the host screen.
title Prompt Wars
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Prompt Wars needs Node.js 22.18 or newer. Opening the download page...
  echo   Install it, then double-click this file again.
  start "" https://nodejs.org/
  echo.
  pause
  exit /b 1
)
node scripts\host.mjs
echo.
echo   Prompt Wars has stopped.
pause

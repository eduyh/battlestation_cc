@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Error: Node.js is not installed or not in PATH.
  pause
  exit /b 1
)
node server/index.js --open
pause

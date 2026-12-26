@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js ist nicht im PATH. Starte vorschau.cjs im Codex-Terminal mit: node vorschau.cjs
  pause
  exit /b 1
)
echo Oeffne http://127.0.0.1:4173/ im Browser. Dieses Fenster laesst die Vorschau laufen.
node vorschau.cjs
pause

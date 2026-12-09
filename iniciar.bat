@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Instala Node.js desde https://nodejs.org y vuelve a abrir este archivo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando...
  node --use-system-ca "%ProgramFiles%\nodejs\node_modules\npm\bin\npm-cli.js" install
  if errorlevel 1 call npm install
)
node server.js
pause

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
echo.
echo Abriendo el salon en el puerto 42000.
echo Deja esta ventana abierta mientras jugais.
echo Abre el puerto 42000 en el router para que entren los moviles.
echo Si Windows pregunta, permite Node.js en redes privadas.
echo.
node server.js
pause

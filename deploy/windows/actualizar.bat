@echo off
REM ============================================================
REM  Hilara - instala la ultima version que subiste a GitHub.
REM  Uso: doble clic, o en una terminal:  C:\Hilara\app\deploy\windows\actualizar.bat
REM ============================================================
setlocal
REM se ejecuta desde una copia temporal: git pull puede cambiar este mismo archivo
if /i not "%~1"=="--copia" (
  copy /y "%~f0" "%TEMP%\hilara-actualizar.bat" >nul
  "%TEMP%\hilara-actualizar.bat" --copia "%~dp0"
  exit /b
)
set "SCRIPTS=%~2"
cd /d "%SCRIPTS%..\.."

echo.
echo  1/6  Deteniendo Hilara...
call "%SCRIPTS%detener.bat"

echo  2/6  Copia de la base antes de actualizar...
if exist "..\datos\hilara.db" copy /y "..\datos\hilara.db" "..\datos\hilara.antes-de-actualizar.db" >nul

echo  3/6  Descargando cambios de GitHub...
git pull --ff-only || goto error

echo  4/6  Instalando dependencias...
call npm ci || goto error

echo  5/6  Actualizando base de datos y compilando...
call npm run db:push || goto error
call npm run build || goto error

echo  6/6  Iniciando Hilara...
schtasks /run /tn "Hilara" >nul
echo.
echo  Listo. Hilara ya corre con la version nueva.
pause
exit /b 0

:error
echo.
echo  ERROR: la actualizacion no termino. Hilara sigue detenida.
echo  Revisa el mensaje de arriba. Para volver a encenderla:  schtasks /run /tn Hilara
pause
exit /b 1

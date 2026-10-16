@echo off
REM ============================================================
REM  Hilara - arranca la app en esta PC y la reinicia sola si se cae.
REM  Lo ejecuta la tarea programada "Hilara" al iniciar sesion.
REM  Registro: C:\Hilara\logs\hilara.log
REM ============================================================
cd /d "%~dp0..\.."
if not exist "..\logs" mkdir "..\logs"

:loop
REM si el registro pasa de 10 MB, se guarda como hilara.log.1
for %%F in ("..\logs\hilara.log") do if %%~zF GTR 10485760 move /y "..\logs\hilara.log" "..\logs\hilara.log.1" >nul
echo [%date% %time%] Iniciando Hilara >> "..\logs\hilara.log"
call npm run start:prod >> "..\logs\hilara.log" 2>&1
echo [%date% %time%] Hilara se detuvo. Reinicio en 10 segundos >> "..\logs\hilara.log"
timeout /t 10 /nobreak >nul
goto loop

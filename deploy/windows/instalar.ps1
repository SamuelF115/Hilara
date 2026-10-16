# ============================================================
#  Hilara - instalacion en esta PC (se hace una sola vez).
#  Antes:  git clone https://github.com/SamuelF115/Hilara.git C:\Hilara\app
#  Luego, en PowerShell como administrador:
#     powershell -ExecutionPolicy Bypass -File C:\Hilara\app\deploy\windows\instalar.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

$App   = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # C:\Hilara\app
$Root  = Split-Path -Parent $App                                 # C:\Hilara
$Datos = Join-Path $Root 'datos'
$Logs  = Join-Path $Root 'logs'
$Copias = if ($env:OneDrive) { Join-Path $env:OneDrive 'Hilara-copias' } else { Join-Path $Root 'copias' }
$fwd = { param($p) $p -replace '\\', '/' }

function Paso($n, $texto) { Write-Host "`n [$n] $texto" -ForegroundColor Yellow }
function Revisar($que) { if ($LASTEXITCODE -ne 0) { throw "Fallo: $que" } }

Paso 1 'Revisando Node.js y Git'
node --version; Revisar 'Node.js no esta instalado'
git --version;  Revisar 'Git no esta instalado'

Paso 2 "Carpetas de datos ($Datos) y copias ($Copias)"
New-Item -ItemType Directory -Force (Join-Path $Datos 'uploads'), $Logs, $Copias | Out-Null

Paso 3 'Archivo de configuracion .env'
$envFile = Join-Path $App '.env'
if (Test-Path $envFile) {
  Write-Host '   Ya existe: no se toca.'
} else {
  $contenido = @"
# Hilara en esta PC (produccion). Este archivo NO se sube a GitHub.
DATABASE_URL="file:$(& $fwd (Join-Path $Datos 'hilara.db'))"
UPLOADS_DIR="$(& $fwd (Join-Path $Datos 'uploads'))"

# Copias diarias a las 3 a. m. En OneDrive quedan tambien fuera de esta PC.
BACKUP_DIR="$(& $fwd $Copias)"
BACKUP_HOUR="3"
BACKUP_KEEP="14"

# Direccion publica (publicar.ps1 la cambia por la de Tailscale)
APP_URL="http://127.0.0.1:3100"
APP_TIMEZONE="America/Bogota"
REMINDER_HOUR="7"

# Correo (opcional). Ejemplo con Gmail y una "contrasena de aplicacion":
# SMTP_HOST="smtp.gmail.com"
# SMTP_PORT="465"
# SMTP_USER="tucorreo@gmail.com"
# SMTP_PASS="xxxx xxxx xxxx xxxx"
# MAIL_FROM="Hilara <tucorreo@gmail.com>"
"@
  [IO.File]::WriteAllText($envFile, $contenido)
  Write-Host "   Creado: $envFile"
}

Set-Location $App
Paso 4 'Instalando dependencias (tarda unos minutos)'
npm ci; Revisar 'npm ci'

Paso 5 'Creando la base de datos'
npm run db:push; Revisar 'db:push'

Paso 6 'Compilando la version de produccion'
npm run build; Revisar 'build'

Paso 7 'Tarea programada "Hilara" (arranca sola al iniciar sesion)'
$bat = Join-Path $PSScriptRoot 'iniciar.bat'
$action   = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless cmd.exe /c `"$bat`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'Hilara' -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Servidor de Hilara (puerto 3100)' -Force | Out-Null

Paso 8 'Evitar que la PC se suspenda mientras esta conectada a la corriente'
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Paso 9 'Encendiendo Hilara'
Start-ScheduledTask -TaskName 'Hilara'
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Seconds 2
  try { Invoke-WebRequest 'http://127.0.0.1:3100/login' -UseBasicParsing -TimeoutSec 5 | Out-Null; $ok = $true } catch {}
}
if ($ok) {
  Write-Host "`n Hilara esta corriendo en esta PC: http://127.0.0.1:3100" -ForegroundColor Green
  Write-Host ' Siguiente paso: abre http://127.0.0.1:3100/setup y crea tu cuenta de lider.'
  Write-Host ' Despues: instala Tailscale y ejecuta publicar.ps1 (ver docs\PUBLICAR-WINDOWS.md).'
} else {
  Write-Host "`n Hilara no respondio. Revisa el registro: $Logs\hilara.log" -ForegroundColor Red
}

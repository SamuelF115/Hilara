# ============================================================
#  Hilara - publicar en internet con Tailscale Funnel (gratis).
#  Requisitos: Tailscale instalado y con sesion iniciada; Hilara ya instalada (instalar.ps1).
#  Uso:  powershell -ExecutionPolicy Bypass -File C:\Hilara\app\deploy\windows\publicar.ps1
#  Para dejar de publicar:  tailscale funnel --https=443 off
# ============================================================
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$envFile = Join-Path $App '.env'

$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = 'C:\Program Files\Tailscale\tailscale.exe' }
if (-not (Test-Path $ts)) { throw 'No encuentro Tailscale. Instalalo desde https://tailscale.com/download/windows' }

Write-Host "`n [1] Direccion de esta PC en Tailscale" -ForegroundColor Yellow
$status = & $ts status --json | ConvertFrom-Json
if ($status.BackendState -ne 'Running') { throw 'Tailscale no esta conectado: abre Tailscale e inicia sesion.' }
$dns = $status.Self.DNSName.TrimEnd('.')
$url = "https://$dns"
Write-Host "   $url"

Write-Host "`n [2] Publicando (si es la primera vez, abre el enlace que aparece y aprueba Funnel)" -ForegroundColor Yellow
& $ts funnel --bg http://127.0.0.1:3100
if ($LASTEXITCODE -ne 0) { throw 'Funnel no se activo. Aprueba Funnel en el enlace y vuelve a ejecutar este script.' }

Write-Host "`n [3] Guardando APP_URL en .env" -ForegroundColor Yellow
$lineas = Get-Content $envFile
if ($lineas -match '^APP_URL=') { $lineas = $lineas -replace '^APP_URL=.*', "APP_URL=`"$url`"" }
else { $lineas += "APP_URL=`"$url`"" }
[IO.File]::WriteAllLines($envFile, $lineas)

Write-Host "`n [4] Reiniciando Hilara para usar la direccion nueva" -ForegroundColor Yellow
& (Join-Path $PSScriptRoot 'detener.bat') | Out-Null
Start-ScheduledTask -TaskName 'Hilara'

Write-Host "`n Listo. Tu equipo entra en: $url" -ForegroundColor Green
Write-Host ' (la primera vez el certificado HTTPS puede tardar 1 o 2 minutos)'

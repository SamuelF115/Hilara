# Publicar Hilara desde tu PC con Windows (gratis)

Hilara corre en tu PC y **Tailscale Funnel** la publica en internet con una dirección fija y HTTPS,
por ejemplo `https://mi-pc.tail1234.ts.net`. No hay que abrir puertos del router.

```
C:\Hilara\
  app\      ← copia de GitHub (aquí se compila y corre)
  datos\    ← hilara.db y adjuntos (uploads)
  logs\     ← hilara.log
OneDrive\Hilara-copias\  ← copias diarias (quedan también en la nube)
```

> La carpeta de desarrollo (Piloto) sigue igual: ahí programas y pruebas con `npm run dev` (puerto 3000).
> La de producción usa el puerto 3100, así que las dos pueden estar encendidas a la vez.
> Los datos de producción quedan **fuera de OneDrive**: OneDrive puede dañar una base de datos que se está usando.

## 1. Instalar (una sola vez)

Requisitos: Node.js 22 o más reciente y Git (los mismos que ya usas).

Abre **PowerShell como administrador** y ejecuta:

```powershell
git clone https://github.com/SamuelF115/Hilara.git C:\Hilara\app
powershell -ExecutionPolicy Bypass -File C:\Hilara\app\deploy\windows\instalar.ps1
```

El script:
1. Crea las carpetas y el archivo `C:\Hilara\app\.env`.
2. Instala, crea la base y compila.
3. Crea la tarea programada **Hilara**, que arranca sola al iniciar sesión y se reinicia si se cae.
4. Evita que la PC se suspenda mientras está conectada a la corriente.

Al terminar, abre **http://127.0.0.1:3100/setup** y crea tu cuenta de líder.
Hazlo **antes** de publicar, para que nadie más pueda crearla.

### ¿Quieres pasar los datos que ya tienes en Piloto?

Con las dos apps apagadas, ejecuta `C:\Hilara\app\deploy\windows\detener.bat`.

Copia estos archivos:

- `Piloto\dev.db` → `C:\Hilara\datos\hilara.db`
- `Piloto\uploads\*` → `C:\Hilara\datos\uploads\`

Después vuelve a encenderla con `schtasks /run /tn Hilara`.

## 2. Publicar en internet

1. Instala Tailscale desde https://tailscale.com/download/windows e inicia sesión. Puedes usar tu cuenta de Google.
2. En PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\Hilara\app\deploy\windows\publicar.ps1
   ```
3. La primera vez aparece un enlace para **aprobar Funnel**. Ábrelo, acepta y espera a que el script siga solo.

El script:
- Muestra la dirección pública.
- La guarda como `APP_URL` en `.env`, que se usa para los enlaces de los correos.
- Reinicia Hilara.

Esa dirección no cambia. Compártela con tu equipo y ya pueden entrar desde cualquier lugar.

Para dejar de publicar: `tailscale funnel --https=443 off`.

## 3. Uso diario

| Quiero… | Hago… |
|---|---|
| Subir una versión nueva | `git push` desde Piloto (como siempre) y luego doble clic en `C:\Hilara\app\deploy\windows\actualizar.bat` |
| Apagar Hilara | `C:\Hilara\app\deploy\windows\detener.bat` |
| Encender Hilara | `schtasks /run /tn Hilara` (o reinicia sesión) |
| Ver qué pasó | `C:\Hilara\logs\hilara.log` |
| Activar correos | Edita `C:\Hilara\app\.env` (sección Correo), y después detén y enciende Hilara |

`actualizar.bat` guarda una copia de la base (`hilara.antes-de-actualizar.db`) antes de cada actualización.

## Ten en cuenta

- Si la PC se apaga, se suspende o se va el internet, Hilara no está disponible hasta que vuelva.
- Funnel está en beta y tiene un límite de tráfico que Tailscale no publica. Para un equipo pequeño alcanza.
- Cuando tengas clientes que paguen, se migra a un VPS con una copia de seguridad y la app no cambia.

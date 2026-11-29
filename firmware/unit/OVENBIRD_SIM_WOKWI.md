# Unidad Wokwi con subida de telemetria a Ovenbird

Este modo agrega una ruta de prueba: Collar simulado → UART RFC2217 → Unidad ESP32 simulada → Wi‑Fi de Wokwi → `POST /v1/ingest` de Ovenbird. No reemplaza el perfil BLE ni cambia `UNIT_TARGET=placa`.

La UART sigue transportando bytes binarios del collar. Por eso el modo no imprime logs en Serial; el estado de Wi‑Fi y Ovenbird se ve en la linea `Cloud:` del OLED. `serial_bridge.py` solo muestra el trafico collar↔unidad, no las peticiones HTTPS.

## Configuracion local

Desde la raiz del repositorio, copiar la plantilla:

```powershell
Copy-Item firmware/unit/OvenbirdSim.local.h.example firmware/unit/OvenbirdSim.local.h
```

Editar `firmware/unit/OvenbirdSim.local.h` y completar:

| Macro | Valor |
|---|---|
| `OB_SIM_BASE_URL` | URL base de la instancia Ovenbird; la plantilla trae la instancia usada por el ejemplo del grupo. |
| `OB_SIM_WIFI_SSID` | En Wokwi usar `Wokwi-GUEST`. |
| `OB_SIM_WIFI_PASS` | En `Wokwi-GUEST`, cadena vacia. |
| `OB_SIM_WIFI_CHANNEL` | Canal 6 para `Wokwi-GUEST`. |
| `OB_SIM_BRIDGE_TOKEN` | `bridgeToken` del dispositivo asociado en Ovenbird. No pegarlo en un archivo versionado ni en capturas/logs. |

El `bridgeToken` se obtiene al asociar/registrar un dispositivo para el producto `ob.lora.unit` mediante el flujo de pairing de Ovenbird. El ejemplo de pairing del otro grupo usa `POST /v1/app/pair` con `{ "code": "...", "productId": "ob.lora.unit", "uid": "g2-gps-quality-wokwi-01", "name": "Unidad G2 GPS Quality Wokwi" }`; se copia el `bridgeToken` devuelto a la macro. El UID debe ser unico para este dispositivo y el codigo de pairing debe ser vigente. Si ya tienen el token, no hace falta volver a emparejar.

`OvenbirdSim.local.h` esta ignorado por Git. No se debe versionar ni compartir el token. La verificacion TLS esta desactivada (`setInsecure`) en este prototipo de simulacion y debe reemplazarse por validacion de certificado antes de cualquier uso fuera de Wokwi.

## Compilar y correr

1. En la terminal de VS Code, desde la raiz:

   ```powershell
   cd firmware/unit
   $env:UNIT_TARGET = "wokwi-ovenbird"
   bash build.sh
   ```

   El target ya fuerza RadioSim binario, desactiva BLE en Wokwi y mantiene la subida HTTPS en una tarea separada para no frenar la recepcion del collar.

2. Abrir/arrancar la simulacion de unidad en Wokwi para VS Code y la simulacion del collar, cada una en su ventana. `wokwi.toml` de la unidad y el collar exponen los puertos 4001 y 4000.

3. Desde otra terminal, en la raiz del repo, arrancar el puente:

   ```powershell
   py firmware/tools/serial_bridge.py --collar rfc2217://localhost:4000 --unit rfc2217://localhost:4001 --capture trafico.txt
   ```

4. Esperar a que el OLED muestre `Cloud: Ovenbird OK`. Al llegar telemetria nueva, la unidad envia un reporte con `location` (`lat`, `lon`, `fix`, `hdop`) si el fix supero los filtros, y los DPs de bateria, enlace, collar y firmware. La hora UTC del reporte se calcula a partir del reloj sincronizado y `FIX_AGE`; `location` no incluye campos extra porque el catalogo de ese DP es cerrado.

## Diagnostico en el OLED

- `sin token`: el valor sigue siendo el placeholder; editar la configuracion local y recompilar.
- `WiFi...` / `WiFi error`: revisar gateway de Wokwi y la configuracion SSID/canal.
- `hora UTC...`: espera NTP y, si no responde, intenta obtener la hora del encabezado HTTP `Date` de Ovenbird; sin hora valida no manda reportes.
- `hora lista`: reloj UTC sincronizado; espera telemetria para publicar.
- `subiendo...`: envio HTTPS en curso.
- `HTTP <código>`: revisar URL, token, permisos del dispositivo, pairing y disponibilidad de Ovenbird. Los códigos negativos son errores de transporte reportados por `HTTPClient`; `-100` significa que no se pudo iniciar HTTPS. Los códigos HTTP `4xx` apuntan a URL, token/permisos o payload; los `5xx`, a un problema de servicio.
- `Ovenbird OK`: el ultimo POST devolvio HTTP 2xx.

Para volver al modo de simulacion anterior: `$env:UNIT_TARGET = "wokwi"; bash build.sh`. Para placa, usar `UNIT_TARGET=placa`; ese modo no incluye este uploader.

## Seguridad del token en Wokwi

Wokwi puede sacar el ESP32 simulado a Internet por su gateway. El gateway publico monitorea el trafico, por eso no usar un token real con el gateway publico; usar un token de prueba revocable o el gateway privado de Wokwi. La guia oficial describe ambas opciones y sus diferencias: https://docs.wokwi.com/guides/esp32-wifi.


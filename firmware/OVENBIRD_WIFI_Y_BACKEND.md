# Unidad por Wi‑Fi y responsabilidades del backend

Este documento describe el modo `wokwi-ovenbird` de la unidad y cómo se relaciona con el backend que ya está en el repositorio. El envío directo desde la unidad es una **ruta de simulación para probar la integración**; no reemplaza el flujo normal de interoperabilidad BLE ni cambia la arquitectura documentada para el producto.

## 1. Flujo que ejecuta hoy la unidad simulada

```text
Collar (trama binaria)
    │ UART / RadioSim, 115200 8N1
    ▼
Unidad ESP32 (valida trama, filtra el fix y actualiza estado)
    │ Wi‑Fi Wokwi-GUEST + HTTPS POST /v1/ingest
    ▼
Ovenbird Cloud
    │ SDK @ovenbird/node (status e history)
    ▼
Backend NestJS → API REST → Frontend
```

1. El collar transmite telemetría binaria `AA 55` por la simulación serie. La unidad valida la trama y su CRC, descarta secuencias duplicadas y aplica los filtros de GPS de la variante.
2. En el target `wokwi-ovenbird`, la unidad conserva la UART para el collar y ejecuta la red en una tarea separada. Se conecta a `Wokwi-GUEST`, sincroniza la hora por NTP y espera telemetría nueva para enviar un reporte HTTPS a Ovenbird.
3. El reporte lleva una secuencia propia de nube, un timestamp UTC, y los DPs `battery_pct`, `link_rssi_dbm`, `link_snr_db`, `collar_online` y `fw_version`. Agrega `location` (`lat`, `lon`, `fix`, `hdop`) **solo cuando el fix fue aceptado por la unidad**. La hora del fix se obtiene restando `FIX_AGE` a la hora actual.
4. La unidad autentica ese `POST /v1/ingest` con el `bridgeToken` del dispositivo. El `bridgeToken` del dispositivo es distinto a las credenciales OAuth del backend.

El Monitor Serie no puede usarse para logs en ese modo porque sus bytes son el enlace con el collar. El OLED muestra el estado general (`WiFi...`, `hora UTC...`, `subiendo...`, `Ovenbird OK` o `HTTP error`). El puente `serial_bridge.py` solo decodifica el tráfico entre las dos simulaciones; no observa el HTTP.

## 2. Qué tiene que hacer el backend

Con este modo, **el backend no recibe directamente tramas desde la unidad y no tiene que recibir ni guardar el `bridgeToken`**. La unidad entrega el reporte a Ovenbird; el backend consulta los datos desde Ovenbird usando el SDK `@ovenbird/node`, como establece `docs/API_Calidad_GPS.md`.

Para que eso funcione, el backend debe:

1. Tener configurados `OVENBIRD_URL`, `OVENBIRD_CLIENT_ID` y `OVENBIRD_CLIENT_SECRET` en su entorno privado (`backend/.env`). Son las credenciales de servidor del SDK, no el `bridgeToken` de la unidad.
2. Consultar `devices.status(deviceId)` para la lectura más reciente y `devices.history(deviceId, { dp: 'location', ... })` para el recorrido. El backend actual ya encapsula estas llamadas en `OvenbirdGateway` y las usa en las rutas de calidad GPS.
3. Tener el `deviceId` de Ovenbird asociado a la mascota correspondiente en la base de datos. El backend resuelve esa relación antes de responder a las rutas de la mascota.
4. Mantener las rutas existentes: `GET /api/v1/pets/{petId}/gps-quality` para clasificar la ubicación actual y `GET /api/v1/pets/{petId}/gps-track` para consultar y clasificar el historial. No debe inventar un endpoint paralelo de ingestión para esta ruta de simulación.
5. Entregar al frontend la respuesta de calidad; para el mapa en vivo, el frontend sigue usando el flujo de Ovenbird con el token de embebido de corta duración emitido por `POST /api/v1/embed-token`.

En síntesis: el **uploader de prueba** publica en la nube y el **backend** lee de la nube. No se debe duplicar el mismo reporte haciendo que la unidad lo mande también al backend.

## 3. Límite de los datos de calidad GPS

El catálogo de `location` es cerrado: solo permite `lat`, `lon`, `hdop` y `fix`. La unidad usa satélites, edad del fix, altitud y `qflags` para filtrar, pero este modo no los publica como campos adicionales de `location`.

Además, cuando la unidad rechaza una lectura, no envía un DP `location` para esa telemetría. Por lo tanto:

- El backend puede clasificar los puntos `location` recibidos por `fix`, `hdop` y los saltos observables entre puntos del historial.
- El backend **no puede contar ni explicar todos los rechazos que hizo la unidad** (por ejemplo, pocos satélites o `salto imposible`) a partir de `devices.status/history`, porque esos rechazos no se suben como puntos y el motivo `qflags` no forma parte del DP permitido.
- Si el requisito es mostrar también esos rechazos en `filteredCount` o en una explicación al usuario, primero hay que acordar un canal/modelo adicional permitido. No agregues `satellites`, `qflags` ni otros campos al DP `location` sin ampliar el contrato de Ovenbird.

Esto también aplica al contrato actual del backend: su `filteredCount` se calcula sobre el historial de ubicaciones disponible en Ovenbird; no representa rechazos que nunca llegaron a la nube.

## 4. Simulación frente al flujo de producto

El flujo de producto documentado es:

```text
Collar ─LoRa→ Unidad ─BLE→ App ─HTTPS→ Ovenbird Cloud ←SDK─ Backend
```

El modo `wokwi-ovenbird` salta la app y hace que **la unidad simulada** publique a Ovenbird, para poder probar la ruta sin placas físicas ni Bluetooth simulado. Es una ayuda de integración; no demuestra la ruta BLE/App ni debe copiarse sin cambios a una unidad real.

La unidad no debe contener claves reales ni identificadores reales en el proyecto Wokwi. Para la simulación, usar valores de prueba y un token revocable; mantener también el secreto del SDK del backend exclusivamente en el entorno privado del backend. La pauta del proyecto prohíbe claves e identificadores reales en código/Wokwi.

## 5. Cómo comprobar la ruta

1. Crear localmente `firmware/unit/OvenbirdSim.local.h` desde la plantilla y cargar solo valores de prueba. La guía de target y compilación está en `firmware/unit/OVENBIRD_SIM_WOKWI.md`.
2. Compilar con `UNIT_TARGET=wokwi-ovenbird`, arrancar las simulaciones de unidad y collar, y correr `serial_bridge.py` con los puertos RFC2217 `4000` y `4001`.
3. Confirmar en el OLED `Cloud: Ovenbird OK` y que el puente muestra telemetría collar→unidad. El puente confirma UART y el OLED confirma que el último POST devolvió 2xx; ninguno reemplaza la comprobación de datos en Ovenbird.
4. Confirmar en Ovenbird que el dispositivo de prueba recibió `location` cuando hubo fix aceptado y los DPs de estado. Después probar `GET .../gps-quality` y `GET .../gps-track` para verificar lo que ve el backend.
5. Probar una lectura rechazada: no debería aparecer como un nuevo `location` en Ovenbird. Esto confirma el límite descrito en la sección 3.


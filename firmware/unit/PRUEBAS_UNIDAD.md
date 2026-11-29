# Unidad (ESP32) · Cómo probarla y qué falta · Grupo 2

Pasos para probar la unidad del usuario, de lo más simple a lo más completo, y lista de lo que falta para cumplir la consigna.
Todos los comandos son para **Git Bash** y se corren desde la raíz del repositorio, salvo que se indique otra cosa.

---

## 0. Requisitos (una sola vez)

```bash
arduino-cli core install esp32:esp32           # unidad (ESP32)
arduino-cli core install arduino:avr           # collar (Nano)
arduino-cli lib install "NimBLE-Arduino" "LoRa" "Adafruit SSD1306" "Adafruit GFX Library" "TinyGPSPlus"
```
- Para las pruebas en PC hace falta `g++`. `make` es opcional: más abajo están los comandos sin `make`.
- Para Wokwi hace falta la extensión **Wokwi for VS Code** con su licencia gratuita.
- Para la placa: en el celular, **nRF Connect** (gratis) y la app **Ovenbird Smart** (APK de la cátedra).
- La lista exacta de bibliotecas está en `unit/libraries.txt` y `collar/libraries.txt`.

---

## 1. Pruebas automáticas en la PC

```bash
cd firmware/test
make test-unit      # unidad: BLE (93), LoRa (124) y flujo (38)
make test           # collar (67). Hay que correrlo también, porque Protocol.h es común
```
Sin `make`:
```bash
g++ -std=c++11 -Wall -Wextra -I../unit -I../common test_unit_ble.cpp   -o test_unit_ble   && ./test_unit_ble
g++ -std=c++11 -Wall -Wextra -I../unit -I../common test_unit_radio.cpp -o test_unit_radio && ./test_unit_radio
g++ -std=c++11 -Wall -Wextra -I../unit -I../common test_unit_flow.cpp  -o test_unit_flow  && ./test_unit_flow
```
**Esperado:** todas las verificaciones OK y `0 fallas`.

Qué cubren:
- los vectores oficiales del perfil BLE v1 y de la trama LoRa;
- la validación de tramas, los TLVs, los duplicados y `collar_online`;
- RSSI y SNR;
- la cola de comandos;
- el filtro de saltos;
- FW_VERSION;
- el **flujo completo** (`test_unit_flow.cpp`, contra `UnitCore.h` y `BleNotifier.h` con puertos simulados):
  - evaluación de campos (batería fuera de rango, FW_VERSION, salto imposible);
  - cuándo se notifica por BLE (1 por segundo, LOCATION primero, ACK sin límite, `STATUS.seq`);
  - duplicados (no republica, pero mantiene `collar_online`; la trama corrupta no entra al historial);
  - RSSI/SNR (un ACK también actualiza, RadioSim no pisa el último valor).

---

## 2. Compilar

```bash
cd firmware/unit
./build.sh                      # Wokwi: RadioSim en hex, sin BLE (por defecto)
UNIT_TARGET=placa ./build.sh    # placa: LoRa real + BLE -> build-placa/ (no pisa el build/ de Wokwi)
UNIT_RADIOSIM_HEX=0 ./build.sh  # Wokwi en bytes crudos (para un puente serie)
```
No hace falta editar `Config.h`.
- **Wokwi:** ≈ 26 % de flash.
- **Placa:** ≈ 51 % de flash.

---

## 3. Unidad sola en Wokwi

1. `cd firmware/unit && ./build.sh`.
2. Abrir la carpeta `firmware/unit` en VS Code y elegir `F1` → **Wokwi: Start Simulator**.
3. **Al arrancar** tiene que sonar el bip y el OLED tiene que mostrar `BLE: off` y el collar offline. Por Serial sale:
   - `# unidad G2 - radio ok`;
   - la trama `AA 55 01 02 0C 02 01 .. 03 00 .. ..` (`REQUEST_TELEMETRY`) 4 veces;
   - `# cmd N codigo 0x03 sin respuesta del collar`.
4. **Telemetría válida:** pegar en el Monitor Serie una línea `AA 55 01 01 ...` de `firmware/test/salida_esperada_collar.txt`, **de la línea 8 en adelante** (SEQ 3, 4, …), y apretar Enter.
   - Por Serial: `# telemetria seq X fix Y bat Z` y `# collar online`.
   - En el OLED: `online`, fix, HDOP y satélites.
5. **Duplicada:** pegar la misma línea otra vez → `# telemetria duplicada seq X`.
   > Las líneas 2, 4 y 6 (SEQ 0, 1 y 2) son las tramas de arranque del collar y traen **REINICIO = 1** (`FLAGS 0x16`). Repetidas **se aceptan**, y es lo esperado: la spec (Parte I, Reglas 3) manda limpiar el historial de `SEQ` cuando llega REINICIO = 1.
   >
   > Una línea con REINICIO = 0 también se acepta si entre las dos pegadas hubo una con REINICIO = 1 o 4 telemetrías distintas, porque se recuerdan solo los últimos 4 `SEQ`.
6. **Corrupta:** cambiar un byte → `# telemetria descartada (motivo 4)` (CRC).
7. **Enlace caído:** no pegar nada durante 60 s → `# collar offline`.

Los vectores de la especificación común usan `DEV_ID 0x0401`. Para probarlos tal cual, cambiar por un rato `LINKED_COLLAR_DEV_ID` en `Config.h`.

---

## 4. Collar y unidad en Wokwi, pasando las tramas a mano

1. Compilar:
   ```bash
   cd firmware/collar && ./build.sh
   cd ../unit && ./build.sh
   ```
2. Abrir **dos ventanas** de VS Code, una con `firmware/collar` y otra con `firmware/unit`, y arrancar Wokwi en cada una.
3. **Del collar a la unidad:**
   - Copiar una línea `AA 55 01 01 ...` del collar y pegarla en la unidad.
   - Tiene que salir lo mismo que en la sección 3, paso 4.
   - Repetirlo seguido, en menos de 60 s entre pegadas, para que no pase a offline.
   - Para probar duplicados, usar una telemetría de la cuarta en adelante. Las 3 primeras después de arrancar el collar traen REINICIO = 1, y repetidas se aceptan (ver sección 3, paso 5).
4. **De la unidad al collar:**
   - Reiniciar la unidad, copiar su trama `AA 55 01 02 ...` y pegarla en el collar.
   - El collar responde con un ACK `AA 55 01 03 ...` y, enseguida, una telemetría con FW.
   - Pegar esa telemetría en la unidad. Si la FW del collar es distinta de `1.0.0`, sale `# collar fw x.y.z`.

> ⚠️ Pegar solo las líneas que empiezan con `AA 55`. Las líneas `#` tienen letras y números que la RadioSim lee como hex.
>
> El ACK no se puede probar a mano: la unidad da el comando por perdido a los 4 s (4 envíos, uno por segundo), y el ACK pegado se ignora. El ACK se prueba en la placa (sección 6) o con el puente serie (pendiente).

---

## 5. Placa sola con nRF Connect (BLE, sin collar)

1. Compilar y cargar (`COMy` es el puerto de la placa; se ve con `arduino-cli board list`):
   ```bash
   cd firmware/unit && UNIT_TARGET=placa ./build.sh
   arduino-cli upload  -p COMy --fqbn esp32:esp32:esp32 --input-dir build-placa
   arduino-cli monitor -p COMy -c baudrate=115200
   ```
2. Por Serial tiene que salir `# unidad G2 - radio ok` (o `ERROR (se reintenta)` si no hay módulo LoRa) y `# BLE anunciando`.
3. En nRF Connect: escanear, tiene que aparecer **`OB-XXXX`**. Conectarse y abrir el service `6f76656e-6269-7264-0001-000000000000`.
4. **Leer** las 4 fijas:
   - PRODUCT_ID = `ob.lora.unit`;
   - DEVICE_UID = 6 bytes, la MAC de la placa;
   - PROTO_VERSION = `01`;
   - FW_VERSION = `1.0.0`.
5. **Notificaciones de STATUS:** tienen que llegar con `seq` (bytes 4 y 5) creciendo.
6. **Comandos:** activar las notificaciones de COMMAND_ACK (`…-0021-…`) y escribir en COMMAND (`…-0020-…`). Los valores van en little-endian: `cmd_id` (2 bytes), `opcode` (1 byte) y `arg` (2 bytes).

| Escribir | Qué prueba | ACK esperado |
|---|---|---|
| `07 00 01 0A 00` | FIND_ME 10 s sin collar | A los ~4 s, `07 00 03` (sin respuesta del collar) |
| `07 00 01 0A 00` otra vez | Mismo `cmd_id` | `07 00 03` enseguida, sin volver a mandarlo por LoRa |
| `08 00 09 00 00` | Opcode desconocido | `08 00 02` (no soportado) |
| `09 00 02 02 00` | SET_INTERVAL 2 s (mínimo 5) | `09 00 02` |
| `0A 00 01 0A` | Solo 4 bytes | No pasa nada |

7. Desconectarse: la unidad tiene que volver a aparecer en el escaneo. Conectarse y desconectarse varias veces seguidas: no se tiene que trabar ni reiniciar.

---

## 6. Placa + collar real por LoRa

### 6.1 Cableado
Los dos módulos Ra-01 van a **3,3 V** y con la **antena puesta antes de transmitir**.

| Ra-01 | Unidad (D1 R32, GPIO) | Collar (Nano) |
|---|---|---|
| SCK | 18 | D13 |
| MISO | 19 | D12 |
| MOSI | 23 | D11 |
| NSS | 5 | D10 |
| RST | 14 | D9 |
| DIO0 | 26 | D2 |
| VCC / GND | 3V3 / GND | 3,3 V / GND |

- **Nano:** las señales son de 5 V, así que hace falta un adaptador de nivel. El 3,3 V de los Nano clon suele no alcanzar para transmitir: conviene un regulador aparte.
- **D1 R32:** guiarse por los números de GPIO, no por las etiquetas tipo Uno de la placa.

### 6.2 Cargar
```bash
cd firmware/collar && COLLAR_RADIO=lora ./build.sh
arduino-cli upload -p COMx --fqbn arduino:avr:nano --input-dir build
#   Nano clon con bootloader viejo: --fqbn arduino:avr:nano:cpu=atmega328old

cd ../unit && UNIT_TARGET=placa ./build.sh
arduino-cli upload  -p COMy --fqbn esp32:esp32:esp32 --input-dir build-placa
arduino-cli monitor -p COMy -c baudrate=115200
```

### 6.3 Qué tiene que pasar
- **Al arrancar:**
  - `# cmd N codigo 0x03 envio 1/4` y después `# ACK cmd N codigo 0x03 resultado 0`;
  - cada 5 s, `# telemetria seq X fix Y bat Z`, y una vez `# collar online`.
- **OLED:** `online`, con RSSI y SNR reales.

| Prueba (nRF Connect) | Escribir | Esperado |
|---|---|---|
| FIND_ME 5 s | `01 00 01 05 00` | Suena el collar; Serial `# ACK ... codigo 0x02 resultado 0`; notify `01 00 00` |
| SET_INTERVAL 15 s | `02 00 02 0F 00` | Notify `02 00 00`; la telemetría pasa a llegar cada 15 s |
| Collar apagado + FIND_ME | `03 00 01 05 00` | `envio 1/4` … `4/4`, `sin respuesta del collar`; notify `03 00 03`; a los 60 s, `# collar offline` |
| Reiniciar el collar | — | Vuelve `# collar online`; las telemetrías se aceptan aunque el `seq` empiece de nuevo |
| Reconectar el celular | — | Nuevo `REQUEST_TELEMETRY` (como mucho uno cada 10 s), con su ACK y la telemetría |

### 6.4 Si algo falla
- **No llega ninguna telemetría:** revisar el cableado, la antena y que el collar se haya compilado con `COLLAR_RADIO=lora`.
- **Llega la telemetría pero no los ACK:** el `RadioLoRa` del collar recibe en modo *single* (aviso en `LORA_UNIDAD.md` §10). Reenviar el comando y avisar a quien mantiene el collar.

---

## 7. Con la app Ovenbird Smart (emparejamiento y nube)

> ⚠️ **El primer emparejamiento** de la unidad real tiene que hacerse con un código del **frontend del grupo** (pantalla "Emparejar collar"), dentro de los 10 minutos. Si se usa otro código, ningún usuario la va a ver y hay que borrarla del proyecto en Ovenbird.

1. Generar el código desde el frontend del grupo.
2. En la app, ingresar el código y elegir `OB-XXXX`. La app lee PRODUCT_ID y DEVICE_UID y activa la unidad. La unidad no hace nada especial: no recibe ningún token.
3. Comprobar que la unidad aparezca en el proyecto de Ovenbird con producto `ob.lora.unit`, y que la app muestre la posición, la batería y la conexión del collar.
4. Desde la app, hacer sonar el collar y cambiar el intervalo: los ACK tienen que llegar a la app.

## 8. De punta a punta
Collar → unidad → app → nube → backend → mapa del frontend.
- La mascota tiene que aparecer en el mapa con su batería, su conexión y la calidad de GPS.
- Las lecturas malas tienen que verse con fix 0 o como calidad baja.

---

## 9. Qué falta para terminar la unidad

### Pruebas
- [ ] Unidad sola en Wokwi (sección 3).
- [ ] Collar + unidad en Wokwi pasando las tramas a mano (sección 4).
- [ ] Placa con nRF Connect (sección 5).
- [ ] Placa + collar LoRa real, incluidos los ACK (sección 6).
- [ ] Primer emparejamiento con la app y un código del frontend del grupo (sección 7). Depende del backend (B5) y del frontend (F4).
- [ ] De punta a punta hasta el mapa (sección 8).
- [ ] Prueba cruzada con el collar de otro grupo: sin TLV `0x20`, la calidad tiene que salir "desconocida".

### Tests automáticos que faltan (para el grupo)
Ya existen `UnitCore.h` y `BleNotifier.h`, así que se escriben en `firmware/test/test_unit_flow.cpp`, con el mismo `FakePorts`.
- [ ] **Conexión del collar:**
  - A1: la primera telemetría válida publica STATUS con `collar_online = 1`.
  - A2: 60 s sin tramas publica `collar_online = 0`, y los comandos en cola terminan con ACK `3`.
  - A3: un ACK solo, sin telemetría, también mantiene `collar_online`.
  - A4: con ACK OK de SET_INTERVAL 60, el collar pasa a offline a los 150 s; con una telemetría con REINICIO, vuelve a 60 s.
- [ ] **Recepción:**
  - A5: con CRC malo, otro `DEV_ID` o TYPE desconocido, LOCATION y STATUS no cambian.
  - El log dice el motivo, salvo para otro `DEV_ID`, que se descarta en silencio.
- [ ] **Conexión BLE:**
  - A9: `onConnect` hace que `takeConnectEvent()` dé true una sola vez.
  - A10: al conectarse la app sale `REQUEST_TELEMETRY`. No sale otro si se reconecta antes de 10 s ni si ya hay uno en curso.
  - A11: `onSubscribe` notifica el último valor.
  - A12: desconectado, no se notifica nada.
- [ ] **Comandos de punta a punta:**
  - A17: COMMAND `07 00 01 0A 00` → trama FIND_ME byte a byte → ACK del collar → COMMAND_ACK `07 00 00`.
  - A18: sin respuesta, salen 4 tramas y después `… 03`.
  - A19: un `cmd_id` repetido recibe el mismo ACK, sin tráfico de radio.
  - A20: un opcode o argumento inválido recibe `2` y no sale nada por radio.
  - A21: el ACK de `REQUEST_TELEMETRY` no llega a la app.
  - A22: si no hay lugar, la respuesta es `1` (ocupado).

### Herramientas (opcionales, ayudan a probar sin hardware)
- [ ] Script del puente serie entre las dos simulaciones (`rfc2217://localhost:4000` ↔ `:4001`). Antes, preguntar si la cátedra entrega uno.
- [ ] `tools/frames.py`: agregar el subcomando `ack` y el motivo de `qflags` 7 (`REJ_FIX_DIM`).
- [ ] `build.sh`: opción para cargar la placa, en lugar de usar `arduino-cli upload` a mano.

### Decisiones con el grupo
- [ ] TLV `0x22` (hora del fix). Hasta que se defina, `LOCATION.ts` va en `0`.
- [ ] Traducción de resultados: INVALID_PARAM → 2 y FAILED → 3.
- [ ] Incongruencias L1 a L4 de `LORA_UNIDAD.md` §10:
  - RSSI suavizado o del último paquete;
  - `collar_online` sin intervalo conocido;
  - "3 reintentos";
  - reintentos con `ESCUCHA_CONTINUA = 0`.
- [ ] Confirmar con la cátedra que quien sube los datos a `/v1/ingest` con el `bridgeToken` es la app y no la unidad.
- [ ] Avisar sobre el collar:
  - el `RadioLoRa` recibe en modo *single*;
  - la GUÍA está desactualizada (fix 2D y motivo 7);
  - `test_pc.exe` y `.deps/TinyGPSPlus` están versionados.

### Entregables
- [ ] **Documentación en el repo:** `firmware/unit/.gitignore` ignora `BLE_UNIDAD.md`, `LORA_UNIDAD.md` y `ESTADO_UNIDAD.md`. Hay que sacarlos del `.gitignore` o pasar lo esencial a la sección "Firmware" del README. Esa sección tiene que tener cómo compilar y cargar, la configuración, las tablas de traducción BLE ↔ LoRa y la justificación de los requisitos no funcionales.
- [ ] Enlace al proyecto de Wokwi de la unidad, sin claves ni identificadores reales.
- [ ] Commit de los cambios de LoRa pendientes.

### Opcional
- [ ] OLED: precisión estimada y antigüedad del fix.

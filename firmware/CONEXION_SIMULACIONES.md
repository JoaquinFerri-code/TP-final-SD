# Conectar collar y unidad simulados en Wokwi

Esta guía conecta el collar Arduino Nano y la unidad ESP32 ejecutados en dos simulaciones Wokwi distintas. El programa `tools/serial_bridge.py` enlaza sus puertos serie RFC2217 y reenvía los bytes en ambas direcciones.

## Requisitos

- VS Code con la extensión **Wokwi for VS Code**.
- Los cores de Arduino que usan ambos firmwares, y las librerías instaladas según `collar/libraries.txt` y `unit/libraries.txt`.
- Python 3 y PySerial.
- Los puertos locales `4000` y `4001` disponibles.

Instalá PySerial una sola vez desde PowerShell:

```powershell
py -m pip install pyserial
```

Los puertos RFC2217 ya están declarados en `collar/wokwi.toml` y `unit/wokwi.toml`: el collar usa `4000` y la unidad `4001`.

## 1. Compilar ambos firmwares para el puente

Ejecutá estos comandos en **Git Bash**, desde la raíz del repositorio:

```bash
cd firmware/collar
COLLAR_RADIOSIM_HEX=0 ./build.sh
cd ../unit
UNIT_RADIOSIM_HEX=0 ./build.sh
cd ../..
```

El modo `*_RADIOSIM_HEX=0` es necesario: el puente transmite bytes binarios crudos. No compiles en modo hexadecimal para esta conexión.

## 2. Iniciar las dos simulaciones

1. Abrí `firmware/collar` en una ventana de VS Code e iniciá Wokwi.
2. Abrí `firmware/unit` en otra ventana de VS Code e iniciá Wokwi.
3. Dejá ambas simulaciones corriendo y visibles.

Los monitores serie integrados pueden mostrar caracteres ilegibles porque reciben bytes binarios. Es normal en este modo; la terminal del puente muestra las tramas decodificadas. No uses esos monitores como salida de diagnóstico mientras esté activa la conexión binaria.

## 3. Iniciar el puente desde PowerShell

Abrí una terminal de PowerShell en la raíz del repositorio y ejecutá el comando en **una sola línea**:

```powershell
py firmware/tools/serial_bridge.py --collar rfc2217://localhost:4000 --unit rfc2217://localhost:4001 --capture trafico.txt
```

Para poder enviar comandos de prueba al collar desde esta misma terminal, agregá `--interactive`:

```powershell
py firmware/tools/serial_bridge.py --collar rfc2217://localhost:4000 --unit rfc2217://localhost:4001 --capture trafico.txt --interactive
```

El puente espera hasta 60 segundos a que estén disponibles los dos puertos. Cuando se conecte, mostrará `Puente activo; Ctrl+C para terminar.` y empezará a imprimir las tramas recibidas.

No agregues una barra invertida (`\`) al final del comando en PowerShell: esa continuación de línea es de Bash. Si querés escribir el comando en varias líneas en PowerShell, usá el acento grave (`` ` ``), aunque se recomienda pegarlo en una sola línea.

## 4. Confirmar el intercambio

Al arrancar, la unidad solicita telemetría. La terminal debería mostrar tráfico en ambos sentidos, en este orden:

1. `unidad -> collar`: un comando `REQUEST_TELEMETRY` (`TYPE=0x02`).
2. `collar -> unidad`: un ACK (`TYPE=0x03`) con resultado `OK`.
3. `collar -> unidad`: telemetría inmediata (`TYPE=0x01`), con la versión de firmware.
4. Después, telemetrías periódicas con las lecturas aceptadas y rechazadas de la ruta GPS simulada.

Si solo aparecen líneas `collar -> unidad`, mantené el puente en ejecución y reiniciá la simulación de la unidad desde Wokwi. La unidad solicita telemetría al arrancar; si ya había arrancado antes de conectar el puente, pudo haber enviado y agotado sus reintentos antes de que el collar recibiera la solicitud.

Para terminar el puente, presioná `Ctrl+C` en PowerShell.

## 5. Revisar la captura

Al usar `--capture trafico.txt`, el puente guarda las tramas en hexadecimal en el directorio actual. Desde la raíz del repositorio podés decodificarlas así:

```powershell
py firmware/tools/frames.py decode trafico.txt
```

El decodificador debe terminar con `0 invalidas` si todas las tramas capturadas tienen longitud y CRC correctos.

## 6. Enviar comandos de prueba al collar

Con el puente iniciado con `--interactive`, escribí en la terminal de Python uno de estos comandos y presioná Enter:

```text
find_me 10
set_interval 15
request_telemetry
```

- `find_me 10`: activa el buzzer y el LED del collar durante 10 segundos. Se admite de 0 a 60.
- `set_interval 15`: cambia el intervalo de telemetría a 15 segundos. Se admite de 5 a 3600.
- `request_telemetry`: solicita una telemetría inmediata con ACK.

El puente genera automáticamente un `CMD_ID` nuevo y calcula el CRC. Vas a ver la trama de comando como `host -> collar` y la respuesta como `collar -> unidad`. Para salir del modo interactivo, escribí `quit`; también podés terminar el puente con `Ctrl+C`.

Estos comandos de prueba se inyectan directamente en el puerto serie del collar. Sirven para probar el receptor del collar, los actuadores, el cambio de intervalo, el ACK y el retorno de telemetría. No prueban la ruta BLE ni la cola de comandos de la unidad: Wokwi tiene BLE desactivado en este firmware simulado.

## Problemas frecuentes

- **`No se pudo abrir ...:4000` o `:4001`:** confirmá que la simulación correspondiente está corriendo, que su `wokwi.toml` tiene el puerto correcto y que otra aplicación no lo está usando.
- **`No module named serial`:** instalá PySerial con `py -m pip install pyserial`.
- **Solo ves caracteres extraños en los monitores Wokwi:** esperado en modo binario; revisá la terminal del puente.
- **Solo hay tráfico del collar:** reiniciá la unidad mientras el puente sigue activo; debería volver a solicitar telemetría.
- **`write_timeout is currently not supported`:** usá la versión actual de `serial_bridge.py`, que no configura esa opción para RFC2217.

Esta conexión prueba la comunicación simulada Collar ↔ Unidad. Wokwi no simula BLE, así que no reemplaza las pruebas del perfil BLE ni de la app.

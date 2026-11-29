#!/usr/bin/env bash
# Compila la unidad (ESP32) con arduino-cli.
# arduino-cli exige que el .ino se llame como su carpeta; Wokwi usa sketch.ino.
# Por eso se copian los fuentes (y ../common/*.h) a build/sketch/ y se compila ahi.
#
# Destino (igual idea que COLLAR_RADIO en collar/build.sh, sin editar Config.h):
#   ./build.sh                     -> Wokwi: RadioSim (hex) y sin BLE (por defecto)
#   UNIT_TARGET=wokwi-ovenbird ./build.sh -> Wokwi: RadioSim binario + subida HTTPS
#   UNIT_TARGET=placa ./build.sh   -> placa real: SX1278 (RadioLoRa) + BLE
#   UNIT_RADIOSIM_HEX=0 ./build.sh -> RadioSim en bytes crudos (puente con el collar)
#
# Requiere: core esp32:esp32 y las librerias de libraries.txt
# (para la placa tambien "NimBLE-Arduino" y "LoRa").
set -euo pipefail
cd "$(dirname "$0")"

command -v arduino-cli >/dev/null 2>&1 || { echo "ERROR: arduino-cli no esta en el PATH"; exit 1; }

FQBN="esp32:esp32:esp32"
TARGET="${UNIT_TARGET:-wokwi}"
HEX="${UNIT_RADIOSIM_HEX:-1}"

case "$TARGET" in
  wokwi) FLAGS="-DRADIO_USE_LORA=0 -DOB_BLE_ENABLED=0" ;;
  wokwi-ovenbird)
    if [[ ! -f OvenbirdSim.local.h ]]; then
      echo "ERROR: falta firmware/unit/OvenbirdSim.local.h (copia el .example y completa bridgeToken)" >&2
      exit 1
    fi
    FLAGS="-DRADIO_USE_LORA=0 -DOB_BLE_ENABLED=0 -DOB_OVENBIRD_SIM=1"
    HEX=0
    ;;
  placa) FLAGS="-DRADIO_USE_LORA=1 -DOB_BLE_ENABLED=1" ;;
  *) echo "ERROR: UNIT_TARGET debe ser 'wokwi', 'wokwi-ovenbird' o 'placa'" >&2; exit 1 ;;
esac
case "$HEX" in
  0|1) FLAGS="$FLAGS -DRADIOSIM_HEX_MONITOR=$HEX" ;;
  *) echo "ERROR: UNIT_RADIOSIM_HEX debe ser 0 o 1" >&2; exit 1 ;;
esac

rm -rf build/sketch
mkdir -p build/sketch
cp sketch.ino build/sketch/
cp *.h build/sketch/
cp ../common/*.h build/sketch/

echo "Destino: $TARGET ($FLAGS)"
arduino-cli compile --fqbn "$FQBN" --output-dir build \
  --build-property "compiler.cpp.extra_flags=$FLAGS" build/sketch

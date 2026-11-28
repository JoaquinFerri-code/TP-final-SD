#!/usr/bin/env bash
# Compila el collar (Arduino Nano) con arduino-cli para correrlo en Wokwi (VS Code).
# arduino-cli exige que el .ino se llame como su carpeta y solo ve los archivos de
# esa carpeta; por eso se copian los fuentes (y ../common/Protocol.h) a build/sketch/
# y se compila desde ahi.
#
# Requisitos (una sola vez, RadioSim/Wokwi):
#   arduino-cli core install arduino:avr
#   arduino-cli lib install "TinyGPSPlus"
# Para compilar el collar de hardware real, instalar tambien "LoRa" y usar:
#   COLLAR_RADIO=lora ./build.sh
set -euo pipefail
cd "$(dirname "$0")"

command -v arduino-cli >/dev/null 2>&1 || { echo "ERROR: arduino-cli no esta en el PATH"; exit 1; }

FQBN="arduino:avr:nano"

rm -rf build/sketch
mkdir -p build/sketch
cp sketch.ino build/sketch/
cp *.h build/sketch/
cp ../common/*.h build/sketch/

if [[ "${COLLAR_RADIO:-sim}" == "lora" ]]; then
  arduino-cli compile --fqbn "$FQBN" --output-dir build \
    --build-property compiler.cpp.extra_flags=-DCOLLAR_USE_LORA build/sketch
elif [[ "${COLLAR_RADIO:-sim}" == "sim" ]]; then
  arduino-cli compile --fqbn "$FQBN" --output-dir build build/sketch
else
  echo "ERROR: COLLAR_RADIO debe ser 'sim' o 'lora'" >&2
  exit 1
fi

echo
echo "Listo. Archivos generados:"
ls build | grep -E '\.(hex|elf)$' || true

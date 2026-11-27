#!/usr/bin/env bash
# Compila la unidad (ESP32) con arduino-cli para correrla en Wokwi (VS Code).
# arduino-cli exige que el .ino se llame como su carpeta; Wokwi usa sketch.ino.
# Por eso se copian los fuentes a build/sketch/ y se compila desde ahi.
# Requiere: core esp32:esp32 y las librerias de libraries.txt.
set -euo pipefail
cd "$(dirname "$0")"

FQBN="esp32:esp32:esp32"
rm -rf build/sketch
mkdir -p build/sketch
cp sketch.ino build/sketch/
cp *.h build/sketch/ 2>/dev/null || true
cp ../common/*.h build/sketch/ 2>/dev/null || true

arduino-cli compile --fqbn "$FQBN" --output-dir build build/sketch

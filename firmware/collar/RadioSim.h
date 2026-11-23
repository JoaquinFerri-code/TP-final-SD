#pragma once
#include <Arduino.h>
#include "Protocol.h"

// Dejar activo para probar a mano desde el Serial Monitor de Wokwi (hex).
// COMENTAR esta linea cuando el collar se conecte por puente binario con la Unidad:
// en modo binario NO se puede imprimir texto por Serial (corrompe el flujo).
#define RADIOSIM_HEX_MONITOR

class IRadio {
public:
  virtual bool begin() = 0;
  virtual bool send(const uint8_t* data, size_t len) = 0;
  // Devuelve el largo de UNA trama completa con CRC valido, o 0. Llamar en bucle.
  virtual size_t receive(uint8_t* buf, size_t maxLen) = 0;
};

class RadioSim : public IRadio {
public:
  bool begin() override { Serial.begin(115200); return true; }   // 115200 8N1 (acuerdo)

  bool send(const uint8_t* data, size_t len) override {
#ifdef RADIOSIM_HEX_MONITOR
    for (size_t i = 0; i < len; i++) {
      if (data[i] < 0x10) Serial.print('0');
      Serial.print(data[i], HEX);
      if (i + 1 < len) Serial.print(' ');
    }
    Serial.println();
#else
    Serial.write(data, len);            // bytes crudos, sin encabezados de texto
#endif
    return true;
  }

  size_t receive(uint8_t* buf, size_t maxLen) override {
    uint32_t now = millis();
    while (Serial.available()) {
      int c = Serial.read();
#ifdef RADIOSIM_HEX_MONITOR
      // Se escribe en hex: "AA 55 01 02 ..." + Enter. Sin String ni buffer de linea.
      int v = hexVal(c);
      if (v >= 0) {
        if (nib_ < 0) nib_ = v; else { asm_.push((uint8_t)((nib_ << 4) | v), now); nib_ = -1; }
      } else if (c == '\n' || c == '\r') {
        nib_ = -1;
      }
#else
      asm_.push((uint8_t)c, now);
#endif
    }
    return asm_.pop(buf, maxLen);
  }

private:
  static int hexVal(int c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
  }
  Proto::FrameAssembler asm_;
  int nib_ = -1;
};

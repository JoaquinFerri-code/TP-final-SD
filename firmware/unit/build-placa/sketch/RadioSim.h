#pragma once
#include <Arduino.h>
#include "Config.h"
#include "Radio.h"
#include "Protocol.h"

// =====================================================================
// RadioSim.h - Radio simulada por el puerto serie (UART0, 115200 8N1).
// Mismo comportamiento que la del collar (collar/RadioSim.h):
//  - RADIOSIM_HEX_MONITOR 1: se escribe y se ve en hexadecimal desde el Monitor
//    Serie de Wokwi ("AA 55 01 01 ..." + Enter). Admite lineas de diagnostico "#".
//  - RADIOSIM_HEX_MONITOR 0: bytes crudos (puente con el collar). No imprimir texto.
// El flujo serie se re-sincroniza con Proto::FrameAssembler (busca AA 55, LEN, CRC).
// No hay radio real: RxInfo.valid = false (sin RSSI/SNR).
// =====================================================================
class RadioSim : public IRadio {
public:
  bool begin() override { Serial.begin(115200); return true; }

  bool send(const uint8_t* data, size_t len) override {
#if RADIOSIM_HEX_MONITOR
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

  size_t receive(uint8_t* buf, size_t maxLen, RxInfo& info) override {
    info = RxInfo();
    uint32_t now = millis();
    while (Serial.available()) {
      int c = Serial.read();
#if RADIOSIM_HEX_MONITOR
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

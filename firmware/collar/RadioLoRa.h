#pragma once
#include <Arduino.h>
#include <LoRa.h>
#include "Config.h"
#include "Protocol.h"
#include "Radio.h"

// SX1278 Ra-01 configurado segun la especificacion comun de interoperabilidad.
// Se selecciona con COLLAR_USE_LORA; el modo Wokwi sigue usando RadioSim.
class RadioLoRa : public IRadio {
public:
  bool begin() override {
    LoRa.setPins(COLLAR_LORA_NSS, COLLAR_LORA_RESET, COLLAR_LORA_DIO0);
    if (!LoRa.begin(COLLAR_LORA_FREQUENCY_HZ)) return false;
    LoRa.setSignalBandwidth(125E3);
    LoRa.setSpreadingFactor(7);
    LoRa.setCodingRate4(5);
    LoRa.setSyncWord(0x12);
    LoRa.setTxPower(14);
    LoRa.setPreambleLength(8);
    LoRa.enableCrc();
    return true;
  }

  bool send(const uint8_t* data, size_t len) override {
    if (!validFrame(data, len) || !LoRa.beginPacket()) return false;
    if (LoRa.write(data, len) != len) {
      LoRa.endPacket();
      return false;
    }
    return LoRa.endPacket() == 1;
  }

  size_t receive(uint8_t* buf, size_t maxLen) override {
    if (buf == nullptr || maxLen == 0) return 0;
    int packetSize = LoRa.parsePacket();
    if (packetSize <= 0) return 0;
    if ((size_t)packetSize > maxLen || (size_t)packetSize > Proto::MAX_LEN) {
      drainPacket();
      return 0;
    }

    size_t n = 0;
    while (LoRa.available() && n < (size_t)packetSize) {
      int b = LoRa.read();
      if (b < 0) break;
      buf[n++] = (uint8_t)b;
    }
    // Descarta cualquier byte extra y acepta solo una trama completa e integra.
    drainPacket();
    return n == (size_t)packetSize && validFrame(buf, n) ? n : 0;
  }

private:
  static bool validFrame(const uint8_t* b, size_t n) {
    return b != nullptr && n >= Proto::MIN_LEN && n <= Proto::MAX_LEN &&
           b[0] == Proto::SYNC0 && b[1] == Proto::SYNC1 && b[2] == Proto::VER &&
           b[4] == n && Proto::frameCrc(b, n) == Proto::getU16(&b[n - 2]);
  }

  static void drainPacket() {
    while (LoRa.available()) LoRa.read();
  }
};

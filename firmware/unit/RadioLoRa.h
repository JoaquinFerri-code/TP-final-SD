#pragma once
#include <Arduino.h>
#include <SPI.h>
#include <LoRa.h>
#include <math.h>
#include "Config.h"
#include "Radio.h"

// =====================================================================
// RadioLoRa.h - SX1278 Ra-01 real (biblioteca "LoRa" de Sandeep Mistry, la que
// nombra el acuerdo: LoRa.enableCrc()). Es el UNICO archivo que la conoce.
// Wokwi no simula el SX1278: solo se usa en la placa (RADIO_USE_LORA 1).
//
// Parametros fisicos obligatorios (spec Parte I §1): 433.175 MHz, BW 125 kHz,
// SF7, CR 4/5, sync word 0x12, 14 dBm, preambulo 8 y CRC fisico activado.
//
// Recepcion por consulta (parsePacket en cada loop), sin interrupciones: no se
// hace SPI desde una ISR y el codigo queda simple. Un paquete LoRa = una trama.
// Un paquete con CRC fisico malo lo descarta la propia biblioteca.
// =====================================================================
class RadioLoRa : public IRadio {
public:
  bool begin() override {
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_NSS);
    LoRa.setPins(PIN_LORA_NSS, PIN_LORA_RST, PIN_LORA_DIO0);
    if (!LoRa.begin(LORA_FREQ_HZ)) return false;     // no responde el modulo
    LoRa.setSignalBandwidth(LORA_BW_HZ);
    LoRa.setSpreadingFactor(LORA_SF);
    LoRa.setCodingRate4(LORA_CR_DENOM);
    LoRa.setSyncWord(LORA_SYNC_WORD);
    LoRa.setTxPower(LORA_TX_DBM);                    // salida PA_BOOST (la del Ra-01)
    LoRa.setPreambleLength(LORA_PREAMBLE);
    LoRa.enableCrc();
    return true;
  }

  // Bloquea mientras transmite (unos 30-90 ms a SF7). Despues el modulo vuelve
  // a recibir en el proximo receive().
  bool send(const uint8_t* data, size_t len) override {
    if (!LoRa.beginPacket()) return false;
    LoRa.write(data, len);
    return LoRa.endPacket() == 1;
  }

  size_t receive(uint8_t* buf, size_t maxLen, RxInfo& info) override {
    info = RxInfo();
    int n = LoRa.parsePacket();
    if (n <= 0) return 0;
    if ((size_t)n > maxLen) {                         // mas largo que cualquier trama valida
      while (LoRa.available()) LoRa.read();
      return 0;
    }
    size_t i = 0;
    while (LoRa.available() && i < (size_t)n) buf[i++] = (uint8_t)LoRa.read();
    info.valid   = true;
    info.rssiDbm = (int16_t)LoRa.packetRssi();
    info.snrDb   = (int16_t)lroundf(LoRa.packetSnr());
    return i;
  }
};

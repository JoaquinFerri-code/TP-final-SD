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
// Recepcion CONTINUA (MODE_RX_CONTINUOUS), consultando el pin DIO0 (= RxDone)
// en cada loop(): sin interrupciones ni SPI en una ISR. El modulo queda
// escuchando siempre, tambien mientras la unidad dibuja el OLED o atiende BLE,
// y se vuelve a armar apenas termina de transmitir: el collar contesta el ACK
// (y la telemetria de REQUEST_TELEMETRY) pocos ms despues de recibir un comando,
// y en modo "single" ese paquete se podia perder.
// Un paquete LoRa = una trama. Uno con CRC fisico malo lo descarta la biblioteca.
// =====================================================================
class RadioLoRa : public IRadio {
public:
  bool begin() override {
    pinMode(PIN_LORA_DIO0, INPUT);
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
    LoRa.receive();                                  // RX continuo; DIO0 sube con cada paquete
    return true;
  }

  // Bloquea mientras transmite (unos 30-90 ms a SF7) y vuelve a escuchar enseguida.
  bool send(const uint8_t* data, size_t len) override {
    if (!LoRa.beginPacket()) { LoRa.receive(); return false; }
    bool ok = LoRa.write(data, len) == len;
    ok = (LoRa.endPacket() == 1) && ok;
    LoRa.receive();
    return ok;
  }

  size_t receive(uint8_t* buf, size_t maxLen, RxInfo& info) override {
    info = RxInfo();
    if (digitalRead(PIN_LORA_DIO0) == LOW) return 0;   // nada nuevo
    int n = LoRa.parsePacket();                        // 0 si el CRC fisico fallo
    size_t i = 0;
    if (n > 0 && (size_t)n <= maxLen) {
      while (LoRa.available() && i < (size_t)n) buf[i++] = (uint8_t)LoRa.read();
      info.valid   = true;
      info.rssiDbm = (int16_t)LoRa.packetRssi();
      info.snrDb   = (int16_t)lroundf(LoRa.packetSnr());
    }
    while (LoRa.available()) LoRa.read();              // mas largo que cualquier trama: se descarta
    LoRa.receive();                                    // SIEMPRE re-armar (parsePacket lo dejo en standby)
    return (n > 0 && i == (size_t)n) ? i : 0;
  }
};

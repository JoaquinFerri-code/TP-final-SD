#pragma once
#include <stdint.h>
#include <stddef.h>

// =====================================================================
// Radio.h - Interfaz de la radio de la unidad (consigna: "LoRa detras de una
// capa Radio con dos implementaciones: RadioLoRa y RadioSim").
// El resto del codigo no sabe si hay un SX1278 o un puerto serie.
//
// A diferencia de la del collar, receive() tambien devuelve RSSI y SNR: la
// variante del grupo 2 los publica (GUIA §7.2).
// =====================================================================
struct RxInfo {
  bool    valid = false;   // false: la radio no mide senal (RadioSim)
  int16_t rssiDbm = 0;
  int16_t snrDb = 0;
};

class IRadio {
public:
  virtual bool begin() = 0;
  virtual bool send(const uint8_t* data, size_t len) = 0;
  // Devuelve el largo de UN paquete/trama recibido, o 0. Llamar en bucle.
  // Lo que devuelve sigue siendo entrada NO confiable: se valida con Protocol.h.
  virtual size_t receive(uint8_t* buf, size_t maxLen, RxInfo& info) = 0;
  virtual ~IRadio() {}
};

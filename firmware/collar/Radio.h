#pragma once
#include <stddef.h>
#include <stdint.h>

// Interfaz comun para el transporte simulado y el modulo LoRa real.
class IRadio {
public:
  virtual bool begin() = 0;
  virtual bool send(const uint8_t* data, size_t len) = 0;
  // Devuelve una trama completa con CRC de protocolo valido, o 0.
  virtual size_t receive(uint8_t* buf, size_t maxLen) = 0;
};

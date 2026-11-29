#pragma once
#include <stdint.h>
#include "Config.h"

// =====================================================================
// CommandTracker.h - Seguimiento de los comandos que manda la app por BLE.
// Codigo PURO (sin Arduino ni NimBLE) -> se prueba en PC.
//
// Para que un comando repetido no se ejecute dos veces (idempotencia):
//  - si el cmd_id ya se resolvio hace poco, se reenvia el mismo ACK;
//  - si el cmd_id esta en curso, la repeticion se ignora.
// Todo es de tamano fijo: nada crece aunque la app mande basura.
//
// Ademas guarda, por cada comando en curso, el CMD_ID de LoRa (u8) que le
// asigna la unidad: el cmd_id de BLE es de 16 bits y el de LoRa de 8, asi
// que el ACK del collar se busca por ese numero propio (paso de radio).
// =====================================================================
class CommandTracker {
public:
  static constexpr uint8_t DONE_LEN    = 4;              // ultimos resultados recordados
  static constexpr uint8_t PENDING_LEN = CMD_QUEUE_LEN;  // comandos en curso a la vez

  enum Decision : uint8_t {
    NEW,          // ejecutarlo
    ALREADY_DONE, // reenviar el ACK guardado (resultOut)
    IN_PROGRESS,  // ignorar: ya se esta procesando
    FULL          // no hay lugar: contestar "ocupado"
  };

  // Llamar cuando llega un comando de la app.
  // Si devuelve NEW, el comando queda "en curso" y loraIdOut trae el CMD_ID para LoRa.
  Decision begin(uint16_t cmdId, uint8_t& resultOut, uint8_t& loraIdOut) {
    for (uint8_t i = 0; i < DONE_LEN; i++) {
      if (done_[i].used && done_[i].cmdId == cmdId) { resultOut = done_[i].result; return ALREADY_DONE; }
    }
    for (uint8_t i = 0; i < PENDING_LEN; i++) {
      if (pending_[i].used && pending_[i].cmdId == cmdId) return IN_PROGRESS;
    }
    for (uint8_t i = 0; i < PENDING_LEN; i++) {
      if (!pending_[i].used) {
        pending_[i].used = true;
        pending_[i].cmdId = cmdId;
        pending_[i].loraId = allocLoraId();
        loraIdOut = pending_[i].loraId;
        return NEW;
      }
    }
    return FULL;
  }

  // Busca el comando en curso que corresponde a un ACK de LoRa.
  bool findByLoraId(uint8_t loraId, uint16_t& cmdIdOut) const {
    for (uint8_t i = 0; i < PENDING_LEN; i++) {
      if (pending_[i].used && pending_[i].loraId == loraId) { cmdIdOut = pending_[i].cmdId; return true; }
    }
    return false;
  }

  // Llamar cuando el comando termina (con el resultado BLE que se le manda a la app).
  void finish(uint16_t cmdId, uint8_t result) {
    for (uint8_t i = 0; i < PENDING_LEN; i++) {
      if (pending_[i].used && pending_[i].cmdId == cmdId) pending_[i].used = false;
    }
    done_[doneNext_].used = true;                 // anillo: pisa el mas viejo
    done_[doneNext_].cmdId = cmdId;
    done_[doneNext_].result = result;
    doneNext_ = (uint8_t)((doneNext_ + 1) % DONE_LEN);
  }

  // UNICO contador de CMD_ID de LoRa de la unidad: lo usan los comandos de la app
  // (begin) y los que manda la unidad sola (REQUEST_TELEMETRY). Si dos comandos
  // compartieran CMD_ID, el collar contestaria el ACK viejo sin ejecutar el nuevo.
  uint8_t allocLoraId() { return nextLoraId_++; }   // u8: da la vuelta 255 -> 0

  // Valor inicial del contador. Se siembra al azar al arrancar: el collar recuerda
  // el ultimo CMD_ID, y si la unidad se reinicia y vuelve a empezar en el mismo
  // numero, el collar tomaria el comando nuevo como repetido y no lo ejecutaria.
  void seedLoraId(uint8_t first) { nextLoraId_ = first; }

  uint8_t pendingCount() const {
    uint8_t n = 0;
    for (uint8_t i = 0; i < PENDING_LEN; i++) if (pending_[i].used) n++;
    return n;
  }

private:
  struct Pending { bool used = false; uint16_t cmdId = 0; uint8_t loraId = 0; };
  struct Done    { bool used = false; uint16_t cmdId = 0; uint8_t result = 0; };
  Pending pending_[PENDING_LEN];
  Done    done_[DONE_LEN];
  uint8_t doneNext_ = 0;
  uint8_t nextLoraId_ = 1;
};

#pragma once
#include <stdint.h>
#include <string.h>
#include "Config.h"

// =====================================================================
// LoraCommandQueue.h - Comandos de la unidad hacia el collar (spec Parte I §4.1).
// Codigo PURO (sin radio) -> se prueba en PC. Solo decide CUANDO mandar cada
// comando; armar la trama y transmitirla lo hace sketch.ino.
//
//  ESCUCHA_CONTINUA = 1: se manda enseguida y se reintenta cada 1 s con el
//                        mismo CMD_ID, hasta CMD_MAX_SENDS envios en total.
//                        UN comando en vuelo a la vez, en orden de llegada: el
//                        collar solo recuerda el ultimo CMD_ID (spec §4.2), y si
//                        se intercalaran reintentos de dos comandos, re-ejecutaria
//                        el primero (por ejemplo, reiniciaria el buzzer).
//  ESCUCHA_CONTINUA = 0: el collar solo escucha 500 ms tras su telemetria. Los
//                        comandos esperan en la cola y se mandan dentro de los
//                        100 ms posteriores a recibir una telemetria (un envio
//                        por comando y por telemetria).
// Sin ACK despues del ultimo envio + CMD_RETRY_MS => "sin respuesta" (BLE 3).
// Tamano fijo: CMD_QUEUE_LEN comandos de la app + 1 de la unidad (REQUEST_TELEMETRY).
// =====================================================================
class LoraCommandQueue {
public:
  static constexpr uint8_t LEN = CMD_QUEUE_LEN + 1;
  static constexpr uint8_t MAX_PARAMS = 2;          // SET_INTERVAL u16; FIND_ME u8; REQUEST_TELEMETRY 0

  struct Entry {
    bool     used = false;
    uint8_t  loraId = 0, code = 0, plen = 0;
    uint8_t  params[MAX_PARAMS] = {0, 0};
    uint8_t  sends = 0;          // envios hechos
    uint32_t lastSendMs = 0;
    uint32_t window = 0;         // ultima ventana de telemetria en la que se mando (modo 0)
    uint32_t order = 0;          // orden de llegada
  };

  enum EventType : uint8_t { NONE, SEND, TIMEOUT };
  struct Event { EventType type = NONE; Entry entry; };

  // false si no hay lugar o los parametros son demasiado largos.
  bool add(uint8_t loraId, uint8_t code, const uint8_t* params, uint8_t plen) {
    if (plen > MAX_PARAMS) return false;
    for (uint8_t i = 0; i < LEN; i++) {
      if (!q_[i].used) {
        q_[i] = Entry();
        q_[i].used = true;
        q_[i].loraId = loraId; q_[i].code = code; q_[i].plen = plen;
        q_[i].order = nextOrder_++;
        if (plen) memcpy(q_[i].params, params, plen);
        return true;
      }
    }
    return false;
  }

  // Llamar al recibir una telemetria valida del collar: abre la ventana de envio
  // (solo importa si el collar tiene ESCUCHA_CONTINUA = 0).
  void onTelemetry(uint32_t nowMs) { windowSeq_++; windowStartMs_ = nowMs; windowOpen_ = true; }

  // Que hacer ahora. Devuelve un solo evento: llamar en bucle hasta NONE.
  //  SEND:    mandar e.entry por radio (ya quedo contado el envio).
  //  TIMEOUT: e.entry se quedo sin respuesta y salio de la cola.
  Event poll(uint32_t nowMs, bool continuousListen) {
    Event ev;
    if (windowOpen_ && (uint32_t)(nowMs - windowStartMs_) > CMD_WINDOW_MS) windowOpen_ = false;

    // 1) Vencidos: ultimo envio hecho y 1 s sin ACK (cualquier modo).
    for (uint8_t i = 0; i < LEN; i++) {
      Entry& e = q_[i];
      if (e.used && e.sends >= CMD_MAX_SENDS && waited(e, nowMs)) {
        ev.type = TIMEOUT; ev.entry = e; e.used = false; return ev;
      }
    }

    if (continuousListen) {
      // 2) Hay alguno en vuelo: solo se reintenta ese; los demas esperan su turno.
      bool inFlight = false;
      for (uint8_t i = 0; i < LEN; i++) {
        Entry& e = q_[i];
        if (!e.used || e.sends == 0) continue;
        inFlight = true;
        if (e.sends < CMD_MAX_SENDS && waited(e, nowMs)) return send(e, nowMs);
      }
      if (inFlight) return ev;
      // 3) Ninguno en vuelo: sale el mas viejo.
      Entry* oldest = nullptr;
      for (uint8_t i = 0; i < LEN; i++) {
        if (q_[i].used && (oldest == nullptr || (int32_t)(q_[i].order - oldest->order) < 0)) oldest = &q_[i];
      }
      return oldest ? send(*oldest, nowMs) : ev;
    }

    // ESCUCHA_CONTINUA = 0: todos los pendientes, una vez por ventana, en orden de llegada.
    if (!windowOpen_) return ev;
    Entry* next = nullptr;
    for (uint8_t i = 0; i < LEN; i++) {
      Entry& e = q_[i];
      if (!e.used || e.sends >= CMD_MAX_SENDS || e.window == windowSeq_) continue;
      if (next == nullptr || (int32_t)(e.order - next->order) < 0) next = &e;
    }
    return next ? send(*next, nowMs) : ev;
  }

  // ACK del collar. Coincide si CMD_ID y CMD_CODE son los de un comando en la cola;
  // entonces sale de la cola y se devuelve en out. Un ACK que no coincide (repetido
  // por un reintento, o de otro) devuelve false.
  bool onAck(uint8_t loraId, uint8_t code, Entry& out) {
    for (uint8_t i = 0; i < LEN; i++) {
      if (q_[i].used && q_[i].loraId == loraId && q_[i].code == code) {
        out = q_[i]; q_[i].used = false; return true;
      }
    }
    return false;
  }

  // Estado seguro: si el collar quedo offline, los comandos que esperan una ventana
  // (ESCUCHA_CONTINUA = 0) no se quedan para siempre. Todos pasan a TIMEOUT en el
  // proximo poll().
  void giveUpAll(uint32_t nowMs) {
    for (uint8_t i = 0; i < LEN; i++) {
      if (q_[i].used) { q_[i].sends = CMD_MAX_SENDS; q_[i].lastSendMs = nowMs - CMD_RETRY_MS; }
    }
  }

  uint8_t count() const {
    uint8_t n = 0;
    for (uint8_t i = 0; i < LEN; i++) if (q_[i].used) n++;
    return n;
  }

private:
  static bool waited(const Entry& e, uint32_t nowMs) { return (uint32_t)(nowMs - e.lastSendMs) >= CMD_RETRY_MS; }
  Event send(Entry& e, uint32_t nowMs) {
    e.sends++; e.lastSendMs = nowMs; e.window = windowSeq_;
    Event ev; ev.type = SEND; ev.entry = e;
    return ev;
  }

  Entry    q_[LEN];
  uint32_t nextOrder_ = 0;
  uint32_t windowSeq_ = 0;
  uint32_t windowStartMs_ = 0;
  bool     windowOpen_ = false;
};

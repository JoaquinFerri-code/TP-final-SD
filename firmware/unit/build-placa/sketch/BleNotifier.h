#pragma once
#include <stdint.h>
#include "Config.h"

// =====================================================================
// BleNotifier.h - Cuando notificar a la app (perfil BLE v1), sin NimBLE.
// Codigo PURO -> se prueba en PC (firmware/test/test_unit_flow.cpp).
// BleLink.h lo usa: guarda los valores en NimBLE y le pregunta a esta clase
// cual notificar.
//
//  - Un solo celular a la vez. Al conectarse queda un "evento de conexion"
//    que loop() toma una vez (para pedir REQUEST_TELEMETRY).
//  - Al suscribirse a LOCATION o STATUS, se le manda enseguida el ultimo valor.
//  - Como mucho un reporte por segundo para todo el dispositivo (limite de
//    Ovenbird). Si llega un valor nuevo antes, se notifica solo el ultimo.
//  - Los ACK no esperan ese limite (responden a algo que pidio la app).
// Los callbacks del stack BLE corren en otra tarea: los flags son volatile.
// =====================================================================
class BleNotifier {
public:
  enum Item : uint8_t { NONE, LOCATION, STATUS };

  void onConnect()    { connected_ = true; connectEvent_ = true; }
  void onDisconnect() { connected_ = false; }

  // enabled = false cuando la app se desuscribe (no hay nada que mandar).
  void onSubscribe(Item item, bool enabled) {
    if (!enabled) return;
    if (item == LOCATION) locationPending_ = true;
    if (item == STATUS)   statusPending_ = true;
  }

  void markLocation() { locationPending_ = true; }
  void markStatus()   { statusPending_ = true; }

  // true una sola vez por cada conexion nueva.
  bool takeConnectEvent() {
    if (!connectEvent_) return false;
    connectEvent_ = false;
    return true;
  }

  // Que notificar ahora (llamar en cada loop()). LOCATION tiene prioridad.
  Item next(uint32_t now) {
    if (!connected_) return NONE;
    if (lastReportMs_ != 0 && now - lastReportMs_ < OB_MIN_REPORT_MS) return NONE;
    if (locationPending_) {
      locationPending_ = false;
      lastReportMs_ = now ? now : 1;
      return LOCATION;
    }
    if (statusPending_) {
      statusPending_ = false;
      lastReportMs_ = now ? now : 1;
      return STATUS;
    }
    return NONE;
  }

  bool connected() const    { return connected_; }
  bool canNotifyAck() const { return connected_; }

private:
  volatile bool connected_ = false;
  volatile bool connectEvent_ = false;
  volatile bool locationPending_ = false;
  volatile bool statusPending_ = false;
  uint32_t lastReportMs_ = 0;
};

#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdarg.h>
#include "Config.h"
#include "Protocol.h"
#include "BleCodec.h"
#include "CommandTracker.h"
#include "JumpFilter.h"
#include "CollarLink.h"
#include "LoraCommandQueue.h"
#include "Radio.h"

// =====================================================================
// UnitCore.h - Logica de la unidad: del collar (LoRa) a la app (BLE) y vuelta.
// Codigo PURO (sin Arduino, radio, NimBLE ni pantalla) -> se prueba en PC
// (firmware/test/test_unit_flow.cpp). sketch.ino pone el hardware detras de
// UnitPorts y llama a estos metodos desde setup()/loop().
// =====================================================================

// Lo unico que la logica necesita del exterior.
class UnitPorts {
public:
  virtual bool sendRadio(const uint8_t* frame, size_t len) = 0;        // false: radio no disponible
  virtual void setLocation(const uint8_t bytes[ObBle::LOCATION_LEN]) = 0;
  virtual void setStatus(const uint8_t bytes[ObBle::STATUS_LEN]) = 0;
  virtual void setFwVersion(const char* text) = 0;
  virtual void sendAck(uint16_t cmdId, uint8_t result) = 0;
  virtual void log(const char* line) = 0;                               // diagnostico, sin datos sensibles
  virtual ~UnitPorts() {}
};

// Lo que se sabe del collar. Hasta la primera trama valida: sin posicion,
// bateria desconocida y collar offline.
struct UnitState {
  ObBle::CollarFix fix;          // ultima telemetria (lado LoRa)
  ObBle::Status    status;       // bateria, RSSI/SNR, collar_online y seq PROPIO
  // Version del collar publicada en FW_VERSION. Arranca con el default y se
  // reemplaza solo cuando llega un TLV 0x01 con una version distinta.
  uint8_t  fw[3] = { FW_DEFAULT_MAJOR, FW_DEFAULT_MINOR, FW_DEFAULT_PATCH };
  bool     collarContinuous = true;  // ESCUCHA_CONTINUA de la ultima telemetria (antes de la 1a: se asume 1)
  bool     online = false;           // ultimo collar_online publicado (para detectar cambios)
};

class UnitCore {
public:
  explicit UnitCore(UnitPorts& ports) : io_(ports) {}

  // Arranque: semilla del CMD_ID de LoRa, valores iniciales y REQUEST_TELEMETRY.
  // seed al azar: tras un reinicio de la unidad no se repite el ultimo CMD_ID que recuerda el collar.
  void begin(uint32_t now, uint8_t seed) {
    commands_.seedLoraId(seed);
    publishLocation();                    // valor inicial: sin fix (lo que lee la app al conectarse)
    publishStatus(now);
    requestTelemetry(now);                // al arrancar (spec: "Unidad (arranque / BLE)")
  }

  // Una trama recibida por la radio (entrada NO confiable).
  void onFrame(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
    if (n >= 4 && b[3] == Proto::TYPE_ACK) handleAck(b, n, info, now);
    else                                    handleTelemetry(b, n, info, now);
  }

  // collar_online: si cambio, se publica enseguida. Al quedar offline, los comandos
  // que esperan una ventana del collar se dan por perdidos (las colas no crecen).
  // Ademas, STATUS periodico cada STATUS_PERIOD_MS.
  void tickLink(uint32_t now) {
    bool online = link_.online(now);
    if (online != unit_.online) {
      log_("collar %s", online ? "online" : "offline");
      if (!online) queue_.giveUpAll(now);
      publishStatus(now);
      lastStatusMs_ = now;
    }
    if (now - lastStatusMs_ >= STATUS_PERIOD_MS) {
      lastStatusMs_ = now;
      publishStatus(now);
    }
  }

  // Se conecto la app: pedir datos frescos.
  void onAppConnected(uint32_t now) { requestTelemetry(now); }

  // Comando escrito por la app en COMMAND (ya validado el largo por ObBle::parseCommand).
  void onAppCommand(const ObBle::Command& c) {
    uint8_t prevResult = 0, loraId = 0;
    switch (commands_.begin(c.cmdId, prevResult, loraId)) {
      case CommandTracker::ALREADY_DONE:          // la app repitio el cmd_id: mismo ACK, sin ejecutar
        io_.sendAck(c.cmdId, prevResult);
        return;
      case CommandTracker::IN_PROGRESS:           // ya se esta procesando: se ignora la repeticion
        return;
      case CommandTracker::FULL:                  // sin lugar: "ocupado" (no se guarda, puede reintentar)
        io_.sendAck(c.cmdId, ObBle::RES_BUSY);
        return;
      case CommandTracker::NEW:
        break;
    }

    uint8_t code = ObBle::opcodeToLora(c.opcode);
    if (code == ObBle::LORA_CMD_NONE) {
      replyCommand(c.cmdId, ObBle::RES_UNSUPPORTED);
      return;
    }
    if (!ObBle::argValid(c.opcode, c.arg)) {     // equivale al INVALID_PARAM del collar
      replyCommand(c.cmdId, ObBle::RES_UNSUPPORTED);
      return;
    }
    // Parametros en big-endian (LoRa): SET_INTERVAL u16, FIND_ME u8.
    uint8_t params[2];
    uint8_t plen;
    if (code == Proto::CMD_SET_INTERVAL) { Proto::putU16(params, c.arg); plen = 2; }
    else                                 { params[0] = (uint8_t)c.arg;   plen = 1; }
    if (!queue_.add(loraId, code, params, plen)) replyCommand(c.cmdId, ObBle::RES_BUSY);
    // El ACK por BLE sale cuando contesta el collar (handleAck) o se agotan los reintentos.
  }

  // Manda lo que toque (envio inicial o reintento) y cierra lo que se quedo sin respuesta.
  void serviceCommands(uint32_t now) {
    for (uint8_t guard = 0; guard < 2 * LoraCommandQueue::LEN; guard++) {
      LoraCommandQueue::Event ev = queue_.poll(now, unit_.collarContinuous);
      if (ev.type == LoraCommandQueue::NONE) return;
      const LoraCommandQueue::Entry& e = ev.entry;
      if (ev.type == LoraCommandQueue::SEND) {
        uint8_t frame[Proto::MAX_LEN];
        size_t len = Proto::buildCommand(frame, LINKED_COLLAR_DEV_ID, e.loraId, e.code, e.params, e.plen);
        bool sent = io_.sendRadio(frame, len);
        log_("cmd %u codigo 0x%02X envio %u/%u%s", e.loraId, e.code, e.sends, CMD_MAX_SENDS, sent ? "" : " (radio no disponible)");
      } else {
        log_("cmd %u codigo 0x%02X sin respuesta del collar", e.loraId, e.code);
        finishLoraCommand(e, ObBle::RES_NO_RESPONSE);
      }
    }
  }

  // Solo lectura (pantalla y tests).
  const UnitState&   state()  const { return unit_; }
  const LinkMonitor& link()   const { return link_; }
  const LinkSignal&  signal() const { return signal_; }

private:
  // ---- Publicacion hacia la app ----
  void publishLocation() {
    uint8_t b[ObBle::LOCATION_LEN];
    ObBle::buildLocation(unit_.fix, 0, b);   // ts = 0: no hay hora real (TLV 0x22 sin definir; nunca inventarla)
    io_.setLocation(b);
  }

  void publishStatus(uint32_t now) {
    unit_.status.seq++;                       // contador propio: siempre crece (mod 65536)
    unit_.status.collarOnline = link_.online(now);
    unit_.status.ageS = link_.ageS(now);
    unit_.online = unit_.status.collarOnline;
    uint8_t b[ObBle::STATUS_LEN];
    ObBle::buildStatus(unit_.status, b);
    io_.setStatus(b);
  }

  // ---- Lo que llega del collar ----

  // TLV 0x01 recibido: FW_VERSION pasa a ser la version del collar. Si es la misma
  // que la guardada no se toca nada; el valor se preserva aunque el collar se
  // desconecte o mande telemetrias sin el TLV.
  void onCollarFwVersion(uint8_t major, uint8_t minor, uint8_t patch) {
    if (!ObBle::fwChanged(unit_.fw, major, minor, patch)) return;
    unit_.fw[0] = major; unit_.fw[1] = minor; unit_.fw[2] = patch;
    log_("collar fw %u.%u.%u", major, minor, patch);
    char text[ObBle::FW_TEXT_LEN];
    ObBle::fwVersionText(major, minor, patch, text);
    io_.setFwVersion(text);
  }

  // Telemetria valida ya cargada en unit_.fix: filtro de saltos y publicacion.
  // El salto se mira solo si la posicion ya paso los demas chequeos (fix, rango,
  // HDOP, sats, edad), igual que en el collar. Hora del fix = recepcion - FIX_AGE:
  // la misma posicion reenviada con FIX_AGE creciente no cuenta como salto.
  void onCollarTelemetry(uint32_t rxMs) {
    unit_.fix.jumpRejected = false;
    if (ObBle::publishedFix(unit_.fix) != 0) {
      uint32_t fixTimeMs = rxMs - (uint32_t)unit_.fix.fixAgeS * 1000UL;
      unit_.fix.jumpRejected = !jump_.accept(unit_.fix.latE6, unit_.fix.lonE6, fixTimeMs);
      if (unit_.fix.jumpRejected) log_("salto imposible: se publica fix 0");
    }
    publishLocation();
  }

  // Cualquier trama valida del collar (telemetria o ACK): enlace y senal.
  void onValidFrame(const RxInfo& info, uint32_t now) {
    link_.onValidFrame(now);
    if (info.valid) {
      signal_.add(info.rssiDbm, info.snrDb);
      unit_.status.rssiDbm = signal_.rssiDbm();
      unit_.status.snrDb = signal_.snrDb();
    }
  }

  void handleTelemetry(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
    Proto::TelemetryInfo t;
    Proto::RxStatus s = Proto::parseTelemetry(b, n, LINKED_COLLAR_DEV_ID, t);
    if (s == Proto::RX_WRONG_DEV || s == Proto::RX_WRONG_TYPE) return;   // otro collar u otra unidad: normal en el aire
    if (s != Proto::RX_OK) { log_("telemetria descartada (motivo %u)", s); return; }

    onValidFrame(info, now);
    queue_.onTelemetry(now);                    // el collar acaba de transmitir: ventana de comandos (ESCUCHA_CONTINUA=0)
    unit_.collarContinuous = t.continuousListen;
    link_.setPowerSave(t.powerSave);
    if (t.reboot) link_.forgetInterval();       // tras reiniciarse el collar vuelve a su intervalo por defecto

    if (!dedupe_.accept(t.seq, t.reboot)) { log_("telemetria duplicada seq %u", t.seq); return; }

    unit_.fix.valid      = true;
    unit_.fix.latE6      = t.latE6;
    unit_.fix.lonE6      = t.lonE6;
    unit_.fix.loraFix    = t.fixType;
    unit_.fix.hasQuality = t.hasGpsQuality;    // collar ajeno sin TLV 0x20: calidad "desconocida"
    unit_.fix.sats       = t.sats;
    unit_.fix.hdopX100   = t.hdopX100;
    unit_.fix.fixAgeS    = t.fixAgeS;
    unit_.status.batteryPct = (t.batPct <= 100) ? t.batPct : ObBle::BATTERY_UNKNOWN;   // fuera de rango = desconocida

    onCollarTelemetry(now);
    if (t.hasFw) onCollarFwVersion(t.fwMajor, t.fwMinor, t.fwPatch);
    publishStatus(now);
    log_("telemetria seq %u fix %u bat %u", t.seq, t.fixType, t.batPct);
  }

  void handleAck(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
    Proto::AckInfo a;
    Proto::RxStatus s = Proto::parseAck(b, n, LINKED_COLLAR_DEV_ID, a);
    if (s == Proto::RX_WRONG_DEV || s == Proto::RX_WRONG_TYPE) return;
    if (s != Proto::RX_OK) { log_("ACK descartado (motivo %u)", s); return; }

    onValidFrame(info, now);
    LoraCommandQueue::Entry e;
    if (!queue_.onAck(a.cmdId, a.cmdCode, e)) return;   // ACK repetido por un reintento, o ajeno
    log_("ACK cmd %u codigo 0x%02X resultado %u", a.cmdId, a.cmdCode, a.result);
    if (a.result == Proto::ACK_OK && e.code == Proto::CMD_SET_INTERVAL && e.plen == 2) {
      link_.setInterval(Proto::getU16(e.params));       // ahora se conoce I para collar_online
    }
    finishLoraCommand(e, ObBle::loraResultToBle(a.result));
  }

  // ---- Comandos por LoRa ----

  // Un comando termino (ACK o sin respuesta). Si era de la app, se le contesta por BLE;
  // si era el REQUEST_TELEMETRY de la unidad, no se reenvia nada a la app.
  void finishLoraCommand(const LoraCommandQueue::Entry& e, uint8_t bleResult) {
    uint16_t cmdId = 0;
    if (commands_.findByLoraId(e.loraId, cmdId)) {
      replyCommand(cmdId, bleResult);
    } else if (reqPending_ && e.loraId == reqLoraId_) {
      reqPending_ = false;
    }
  }

  // REQUEST_TELEMETRY (unidad -> collar, sin opcode BLE). Se pide al arrancar y
  // cada vez que se conecta la app, como mucho uno cada REQ_TELEMETRY_MIN_GAP_MS
  // y nunca dos a la vez. El collar contesta ACK OK + telemetria con FW_VERSION.
  // Su ACK NO se reenvia a la app.
  void requestTelemetry(uint32_t now) {
    if (reqPending_) return;
    if (telemetryRequested_ && now - lastTelemetryReqMs_ < REQ_TELEMETRY_MIN_GAP_MS) return;
    uint8_t loraId = commands_.allocLoraId();   // mismo contador que los comandos de la app
    if (!queue_.add(loraId, Proto::CMD_REQ_TELEMETRY, nullptr, 0)) return;
    telemetryRequested_ = true;
    lastTelemetryReqMs_ = now;
    reqPending_ = true;
    reqLoraId_ = loraId;
  }

  void replyCommand(uint16_t cmdId, uint8_t result) {
    commands_.finish(cmdId, result);
    io_.sendAck(cmdId, result);
  }

  __attribute__((format(printf, 2, 3))) void log_(const char* fmt, ...) {
    char line[96];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    io_.log(line);
  }

  UnitPorts&       io_;
  UnitState        unit_;
  CommandTracker   commands_;   // idempotencia de la app y UNICO contador de CMD_ID de LoRa
  JumpFilter       jump_;
  SeqDedupe        dedupe_;
  LinkMonitor      link_;
  LinkSignal       signal_;
  LoraCommandQueue queue_;

  uint32_t lastStatusMs_ = 0;

  // REQUEST_TELEMETRY: cuando se pidio por ultima vez y si hay uno en curso.
  bool     telemetryRequested_ = false;
  uint32_t lastTelemetryReqMs_ = 0;
  bool     reqPending_ = false;
  uint8_t  reqLoraId_ = 0;
};

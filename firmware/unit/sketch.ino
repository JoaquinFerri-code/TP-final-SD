// =====================================================================
// Unidad del usuario - Grupo 2 (Calidad de GPS)
// Recibe al collar por LoRa (o RadioSim), descarta lo invalido y lo expone a
// la app Ovenbird Smart segun el perfil BLE v1, incluidos los comandos.
//
// Hardware real: Wemos D1 R32 (ESP32) + SX1278 Ra-01 433 MHz + BLE integrado.
// Wokwi: se usa la placa ESP32 DevKit C (mismo chip ESP32-WROOM-32, mismos
// numeros de GPIO). Wokwi no simula el SX1278 ni el Bluetooth: para simular,
// en Config.h poner RADIO_USE_LORA 0 (RadioSim por Serial) y OB_BLE_ENABLED 0.
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <stdarg.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "Config.h"
#include "Protocol.h"
#include "BleCodec.h"
#include "CommandTracker.h"
#include "JumpFilter.h"
#include "CollarLink.h"
#include "LoraCommandQueue.h"
#if OB_BLE_ENABLED
#include "BleLink.h"
BleLink ble;
#endif
#if RADIO_USE_LORA
#include "RadioLoRa.h"
RadioLoRa radio;
#else
#include "RadioSim.h"
RadioSim radio;
#endif
#if OB_OVENBIRD_SIM
#include "OvenbirdSim.h"
OvenbirdSim ovenbird;
#endif

// ---- Diagnostico por Serial ----
// Lineas que empiezan con "#", sin coordenadas, MAC ni datos sensibles. Se apagan
// solas con RadioSim en modo binario (ahi el Serial es el enlace con el collar).
#define UNIT_LOG_ENABLED (RADIO_USE_LORA || RADIOSIM_HEX_MONITOR)
void diag(const char* fmt, ...) __attribute__((format(printf, 1, 2)));
void replyCommand(uint16_t cmdId, uint8_t result);

void diag(const char* fmt, ...) {
#if UNIT_LOG_ENABLED
  char line[96];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(line, sizeof line, fmt, ap);
  va_end(ap);
  Serial.print("# ");
  Serial.println(line);
#else
  (void)fmt;
#endif
}

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayOk = false;

// ---- Estado de la unidad: lo que se sabe del collar ----
// Hasta la primera trama valida: sin posicion, bateria desconocida y collar offline.
struct UnitState {
  ObBle::CollarFix fix;          // ultima telemetria (lado LoRa)
  ObBle::Status    status;       // bateria, RSSI/SNR, collar_online y seq PROPIO
  // Version del collar publicada en FW_VERSION. Arranca con el default y se
  // reemplaza solo cuando llega un TLV 0x01 con una version distinta.
  uint8_t  fw[3] = { FW_DEFAULT_MAJOR, FW_DEFAULT_MINOR, FW_DEFAULT_PATCH };
  bool     collarContinuous = true;  // ESCUCHA_CONTINUA de la ultima telemetria (antes de la 1a: se asume 1)
  bool     online = false;           // ultimo collar_online publicado (para detectar cambios)
};
UnitState unit;
CommandTracker commands;   // idempotencia de la app y UNICO contador de CMD_ID de LoRa
JumpFilter jump;
SeqDedupe dedupe;
LinkMonitor collarLink;
LinkSignal linkSignal;
LoraCommandQueue loraQueue;

bool     radioOk = false;
uint32_t lastRadioTryMs = 0;

// REQUEST_TELEMETRY: cuando se pidio por ultima vez (limite REQ_TELEMETRY_MIN_GAP_MS)
// y si hay uno en curso (para no encolar dos).
bool     telemetryRequested = false;
uint32_t lastTelemetryReqMs = 0;
bool     reqPending = false;
uint8_t  reqLoraId = 0;

// Aviso local (buzzer + LED) con auto-apagado: nunca queda sonando.
bool     alertOn = false;
uint32_t alertUntilMs = 0;

void startAlert(uint32_t durationMs) {
  alertOn = true;
  alertUntilMs = millis() + durationMs;
  digitalWrite(PIN_LED, HIGH);
  tone(PIN_BUZZER, 2000);
}

void updateAlert(uint32_t now) {
  if (alertOn && (int32_t)(alertUntilMs - now) <= 0) {
    alertOn = false;
    digitalWrite(PIN_LED, LOW);
    noTone(PIN_BUZZER);
  }
}

// ---- Publicacion hacia la app ----
void publishLocation() {
#if OB_BLE_ENABLED
  uint8_t b[ObBle::LOCATION_LEN];
  ObBle::buildLocation(unit.fix, 0, b);   // ts = 0: no hay hora real (TLV 0x22 sin definir; nunca inventarla)
  ble.setLocation(b);
#endif
}

void publishStatus(uint32_t now) {
  unit.status.seq++;                       // contador propio: siempre crece (mod 65536)
  unit.status.collarOnline = collarLink.online(now);
  unit.status.ageS = collarLink.ageS(now);
  unit.online = unit.status.collarOnline;
#if OB_BLE_ENABLED
  uint8_t b[ObBle::STATUS_LEN];
  ObBle::buildStatus(unit.status, b);
  ble.setStatus(b);
#endif
}

// ---- Lo que llega del collar ----

// TLV 0x01 recibido: FW_VERSION pasa a ser la version del collar. Si es la misma
// que la guardada no se toca nada; el valor se preserva aunque el collar se
// desconecte o mande telemetrias sin el TLV.
void onCollarFwVersion(uint8_t major, uint8_t minor, uint8_t patch) {
  if (!ObBle::fwChanged(unit.fw, major, minor, patch)) return;
  unit.fw[0] = major; unit.fw[1] = minor; unit.fw[2] = patch;
  diag("collar fw %u.%u.%u", major, minor, patch);
#if OB_BLE_ENABLED
  char text[ObBle::FW_TEXT_LEN];
  ObBle::fwVersionText(major, minor, patch, text);
  ble.setFwVersion(text);
#endif
}

// Telemetria valida ya cargada en unit.fix: filtro de saltos y publicacion.
// El salto se mira solo si la posicion ya paso los demas chequeos (fix, rango,
// HDOP, sats, edad), igual que en el collar. Hora del fix = recepcion - FIX_AGE:
// la misma posicion reenviada con FIX_AGE creciente no cuenta como salto.
void onCollarTelemetry(uint32_t rxMs) {
  unit.fix.jumpRejected = false;
  if (ObBle::publishedFix(unit.fix) != 0) {
    uint32_t fixTimeMs = rxMs - (uint32_t)unit.fix.fixAgeS * 1000UL;
    unit.fix.jumpRejected = !jump.accept(unit.fix.latE6, unit.fix.lonE6, fixTimeMs);
    if (unit.fix.jumpRejected) diag("salto imposible: se publica fix 0");
  }
  publishLocation();
}

// Cualquier trama valida del collar (telemetria o ACK): enlace y senal.
void onValidFrame(const RxInfo& info, uint32_t now) {
  collarLink.onValidFrame(now);
  if (info.valid) {
    linkSignal.add(info.rssiDbm, info.snrDb);
    unit.status.rssiDbm = linkSignal.rssiDbm();
    unit.status.snrDb = linkSignal.snrDb();
  }
}

void handleTelemetry(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
  Proto::TelemetryInfo t;
  Proto::RxStatus s = Proto::parseTelemetry(b, n, LINKED_COLLAR_DEV_ID, t);
  if (s == Proto::RX_WRONG_DEV || s == Proto::RX_WRONG_TYPE) return;   // otro collar u otra unidad: normal en el aire
  if (s != Proto::RX_OK) { diag("telemetria descartada (motivo %u)", s); return; }

  onValidFrame(info, now);
  loraQueue.onTelemetry(now);                 // el collar acaba de transmitir: ventana de comandos (ESCUCHA_CONTINUA=0)
  unit.collarContinuous = t.continuousListen;
  collarLink.setPowerSave(t.powerSave);
  if (t.reboot) collarLink.forgetInterval();        // tras reiniciarse el collar vuelve a su intervalo por defecto

  if (!dedupe.accept(t.seq, t.reboot)) { diag("telemetria duplicada seq %u", t.seq); return; }

  unit.fix.valid      = true;
  unit.fix.latE6      = t.latE6;
  unit.fix.lonE6      = t.lonE6;
  unit.fix.loraFix    = t.fixType;
  unit.fix.hasQuality = t.hasGpsQuality;      // collar ajeno sin TLV 0x20: calidad "desconocida"
  unit.fix.sats       = t.sats;
  unit.fix.hdopX100   = t.hdopX100;
  unit.fix.hasGpsExt  = t.hasGpsExt;
  unit.fix.qflags     = t.qflags;
  unit.fix.fixAgeS    = t.fixAgeS;
  unit.status.batteryPct = (t.batPct <= 100) ? t.batPct : ObBle::BATTERY_UNKNOWN;   // fuera de rango = desconocida

  onCollarTelemetry(now);
  if (t.hasFw) onCollarFwVersion(t.fwMajor, t.fwMinor, t.fwPatch);
  publishStatus(now);
#if OB_OVENBIRD_SIM
  OvenbirdSim::Report report = {};
  const uint8_t published = ObBle::publishedFix(unit.fix);
  report.fix = published;
  report.lat = (double)unit.fix.latE6 / 1000000.0;
  report.lon = (double)unit.fix.lonE6 / 1000000.0;
  report.hdop = unit.fix.hasQuality ? (float)unit.fix.hdopX100 / 100.0f : -1.0f;
  report.battery = unit.status.batteryPct;
  report.rssi = unit.status.rssiDbm;
  report.snr = unit.status.snrDb;
  report.collarOnline = unit.status.collarOnline;
  report.fixAgeS = unit.fix.fixAgeS;
  report.queuedAtMs = millis();
  snprintf(report.fw, sizeof(report.fw), "%u.%u.%u", unit.fw[0], unit.fw[1], unit.fw[2]);
  ovenbird.enqueue(report);
#endif
  diag("telemetria seq %u fix publicado %u bat %u", t.seq, ObBle::publishedFix(unit.fix), t.batPct);
}

// ---- Comandos por LoRa ----

// Un comando termino (ACK o sin respuesta). Si era de la app, se le contesta por BLE;
// si era el REQUEST_TELEMETRY de la unidad, no se reenvia nada a la app.
void finishLoraCommand(const LoraCommandQueue::Entry& e, uint8_t bleResult) {
  uint16_t cmdId = 0;
  if (commands.findByLoraId(e.loraId, cmdId)) {
    replyCommand(cmdId, bleResult);
  } else if (reqPending && e.loraId == reqLoraId) {
    reqPending = false;
  }
}

void handleAck(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
  Proto::AckInfo a;
  Proto::RxStatus s = Proto::parseAck(b, n, LINKED_COLLAR_DEV_ID, a);
  if (s == Proto::RX_WRONG_DEV || s == Proto::RX_WRONG_TYPE) return;
  if (s != Proto::RX_OK) { diag("ACK descartado (motivo %u)", s); return; }

  onValidFrame(info, now);
  LoraCommandQueue::Entry e;
  if (!loraQueue.onAck(a.cmdId, a.cmdCode, e)) return;   // ACK repetido por un reintento, o ajeno
  diag("ACK cmd %u codigo 0x%02X resultado %u", a.cmdId, a.cmdCode, a.result);
  if (a.result == Proto::ACK_OK && e.code == Proto::CMD_SET_INTERVAL && e.plen == 2) {
    collarLink.setInterval(Proto::getU16(e.params));             // ahora se conoce I para collar_online
  }
  finishLoraCommand(e, ObBle::loraResultToBle(a.result));
}

void handleFrame(const uint8_t* b, size_t n, const RxInfo& info, uint32_t now) {
  if (n >= 4 && b[3] == Proto::TYPE_ACK) handleAck(b, n, info, now);
  else                                    handleTelemetry(b, n, info, now);
}

// Manda lo que toque (envio inicial o reintento) y cierra lo que se quedo sin respuesta.
void serviceCommands(uint32_t now) {
  for (uint8_t guard = 0; guard < 2 * LoraCommandQueue::LEN; guard++) {
    LoraCommandQueue::Event ev = loraQueue.poll(now, unit.collarContinuous);
    if (ev.type == LoraCommandQueue::NONE) return;
    const LoraCommandQueue::Entry& e = ev.entry;
    if (ev.type == LoraCommandQueue::SEND) {
      uint8_t frame[Proto::MAX_LEN];
      size_t len = Proto::buildCommand(frame, LINKED_COLLAR_DEV_ID, e.loraId, e.code, e.params, e.plen);
      bool sent = radioOk && radio.send(frame, len);
      diag("cmd %u codigo 0x%02X envio %u/%u%s", e.loraId, e.code, e.sends, CMD_MAX_SENDS, sent ? "" : " (radio no disponible)");
    } else {
      diag("cmd %u codigo 0x%02X sin respuesta del collar", e.loraId, e.code);
      finishLoraCommand(e, ObBle::RES_NO_RESPONSE);
    }
  }
}

// ---- REQUEST_TELEMETRY (unidad -> collar, sin opcode BLE) ----
// Se pide al arrancar y cada vez que se conecta la app, como mucho uno cada
// REQ_TELEMETRY_MIN_GAP_MS y nunca dos a la vez. El collar contesta ACK OK +
// telemetria con FW_VERSION. Su ACK NO se reenvia a la app.
void requestTelemetry(uint32_t now) {
  if (reqPending) return;
  if (telemetryRequested && now - lastTelemetryReqMs < REQ_TELEMETRY_MIN_GAP_MS) return;
  uint8_t loraId = commands.allocLoraId();   // mismo contador que los comandos de la app
  if (!loraQueue.add(loraId, Proto::CMD_REQ_TELEMETRY, nullptr, 0)) return;
  telemetryRequested = true;
  lastTelemetryReqMs = now;
  reqPending = true;
  reqLoraId = loraId;
}

// ---- Comandos de la app ----
void replyCommand(uint16_t cmdId, uint8_t result) {
  commands.finish(cmdId, result);
#if OB_BLE_ENABLED
  ble.sendAck(cmdId, result);
#endif
}

void handleCommand(const ObBle::Command& c) {
  uint8_t prevResult = 0, loraId = 0;
  switch (commands.begin(c.cmdId, prevResult, loraId)) {
    case CommandTracker::ALREADY_DONE:          // la app repitio el cmd_id: mismo ACK, sin ejecutar
#if OB_BLE_ENABLED
      ble.sendAck(c.cmdId, prevResult);
#endif
      return;
    case CommandTracker::IN_PROGRESS:           // ya se esta procesando: se ignora la repeticion
      return;
    case CommandTracker::FULL:                  // sin lugar: "ocupado" (no se guarda, puede reintentar)
#if OB_BLE_ENABLED
      ble.sendAck(c.cmdId, ObBle::RES_BUSY);
#endif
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
  if (!loraQueue.add(loraId, code, params, plen)) replyCommand(c.cmdId, ObBle::RES_BUSY);
  // El ACK por BLE sale cuando contesta el collar (handleAck) o se agotan los reintentos.
}

// ---- Pantalla ----
void drawStatus(uint32_t now) {
  if (!displayOk) return;               // sin OLED la unidad sigue funcionando
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println(F("Unidad G2 - GPS"));

  display.print(F("Collar 0x"));
  display.print(LINKED_COLLAR_DEV_ID, HEX);
  if (!collarLink.hasRx())          display.println(F(" --"));
  else if (collarLink.online(now))  display.println(F(" online"));
  else                        display.println(F(" offline"));

  if (linkSignal.has()) {
    display.printf("RSSI %d SNR %d\n", unit.status.rssiDbm, unit.status.snrDb);
  } else {
    display.println(F("RSSI/SNR: --"));
  }

  uint8_t fix = ObBle::publishedFix(unit.fix);
  if (!unit.fix.valid)        display.println(F("Fix: --"));
  else if (fix == 0)          display.println(F("Fix: no valido"));
  else                        display.printf("Fix: %s\n", fix == 3 ? "3D" : "2D");
  if (unit.fix.valid && unit.fix.hasQuality) {
    display.printf("HDOP %u.%02u sats %u\n", unit.fix.hdopX100 / 100, unit.fix.hdopX100 % 100, unit.fix.sats);
  } else if (unit.fix.valid) {
    display.println(F("Calidad: desconocida"));
  } else {
    display.println();
  }

#if OB_OVENBIRD_SIM
  display.print(F("Cloud: "));
  switch (ovenbird.state()) {
    case OvenbirdSim::SIM_DISABLED:   display.println(F("sin token")); break;
    case OvenbirdSim::WIFI_CONNECTING:display.println(F("WiFi...")); break;
    case OvenbirdSim::WIFI_ERROR:     display.println(F("WiFi error")); break;
    case OvenbirdSim::TIME_SYNC:      display.println(F("hora UTC...")); break;
    case OvenbirdSim::TIME_READY:     display.println(F("hora lista")); break;
    case OvenbirdSim::READY:          display.println(F("Ovenbird OK")); break;
    case OvenbirdSim::SENDING:        display.println(F("subiendo...")); break;
    case OvenbirdSim::HTTP_ERROR:
      display.print(F("HTTP "));
      display.println(ovenbird.httpStatus());
      break;
  }
#else
  display.print(F("BLE: "));
#if OB_BLE_ENABLED
  if (!ble.isStarted())        display.print(F("error"));
  else if (ble.isConnected())  display.print(F("conectado"));
  else                         display.print(F("anunciando"));
#else
  display.print(F("off"));
#endif
#endif
  display.print(F(" R:"));
#if RADIO_USE_LORA
  display.println(radioOk ? F("LoRa") : F("error"));
#else
  display.println(F("Sim"));
#endif
  display.print(F("Uptime: "));
  display.print(now / 1000);
  display.println(F(" s"));
  display.display();
}

void setup() {
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_LED, LOW);

#if RADIO_USE_LORA
  Serial.begin(115200);                 // con LoRa el Serial queda libre para diagnostico
#endif
  radioOk = radio.begin();              // RadioSim abre el Serial; RadioLoRa configura el SX1278
  lastRadioTryMs = millis();
  diag("unidad G2 - radio %s", radioOk ? "ok" : "ERROR (se reintenta)");

  Wire.begin(PIN_SDA, PIN_SCL);
  displayOk = display.begin(SSD1306_SWITCHCAPVCC, 0x3C);

#if OB_OVENBIRD_SIM
  ovenbird.begin();
#endif

#if OB_BLE_ENABLED
  bool bleOk = ble.begin(FW_VERSION_DEFAULT);   // si falla, el OLED muestra "BLE: error" y la unidad sigue
  diag("BLE %s", bleOk ? "anunciando" : "ERROR");
#endif
  // CMD_ID de LoRa inicial al azar (con la radio BT ya encendida esp_random es aleatorio de verdad):
  // asi, tras un reinicio de la unidad, no se repite el ultimo CMD_ID que recuerda el collar.
  commands.seedLoraId((uint8_t)esp_random());

  publishLocation();                    // valor inicial: sin fix (lo que lee la app al conectarse)
  publishStatus(millis());
  requestTelemetry(millis());           // al arrancar (spec: "Unidad (arranque / BLE)")

  enableLoopWDT();                      // watchdog: si loop() se cuelga, la placa se reinicia sola
  startAlert(ALERT_BEEP_MS);            // bip de arranque: confirma buzzer y LED
}

void loop() {
  static uint32_t lastDrawMs = 0;
  static uint32_t lastStatusMs = 0;
  uint32_t now = millis();

  updateAlert(now);

  // Radio: si no arranco, se reintenta (recuperacion sin reiniciar la placa).
  if (!radioOk && now - lastRadioTryMs >= RADIO_RETRY_MS) {
    lastRadioTryMs = now;
    radioOk = radio.begin();
    if (radioOk) diag("radio recuperada");
  }
  if (radioOk) {
    uint8_t buf[Proto::MAX_LEN];
    RxInfo info;
    size_t n;
    uint8_t guard = 0;
    while (guard++ < 8 && (n = radio.receive(buf, sizeof buf, info)) > 0) handleFrame(buf, n, info, now);
  }

  // collar_online: si cambio, se publica enseguida. Al quedar offline, los comandos
  // que esperan una ventana del collar se dan por perdidos (las colas no crecen).
  bool online = collarLink.online(now);
  if (online != unit.online) {
    diag("collar %s", online ? "online" : "offline");
    if (!online) loraQueue.giveUpAll(now);
    publishStatus(now);
    lastStatusMs = now;
  }
  if (now - lastStatusMs >= STATUS_PERIOD_MS) {
    lastStatusMs = now;
    publishStatus(now);
  }

#if OB_BLE_ENABLED
  if (ble.takeConnectEvent()) requestTelemetry(now);   // se conecto la app: pedir datos frescos

  ObBle::Command c;
  while (ble.pollCommand(c)) handleCommand(c);
#endif

  serviceCommands(now);

#if OB_BLE_ENABLED
  ble.tick(now);
#endif

  if (now - lastDrawMs >= DISPLAY_REFRESH_MS) {
    lastDrawMs = now;
    drawStatus(now);
  }
}

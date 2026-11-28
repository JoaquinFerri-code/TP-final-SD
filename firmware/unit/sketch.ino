// =====================================================================
// Unidad del usuario - Grupo 2 (Calidad de GPS)
// Levanta el hardware (OLED, buzzer, LED) y expone la unidad a la app
// Ovenbird Smart segun el perfil BLE v1. Todavia NO implementa la radio
// (LoRa/RadioSim): el estado del collar queda vacio hasta ese paso.
//
// Hardware real: Wemos D1 R32 (ESP32) + SX1278 Ra-01 433 MHz + BLE integrado.
// Wokwi: se usa la placa ESP32 DevKit C (mismo chip ESP32-WROOM-32, mismos
// numeros de GPIO). Wokwi no simula el SX1278 ni el Bluetooth: en simulacion
// la radio es RadioSim por Serial (115200 8N1) y el BLE se prueba en placa
// (poner OB_BLE_ENABLED en 0 en Config.h para Wokwi).
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "Config.h"
#include "BleCodec.h"
#include "CommandTracker.h"
#include "JumpFilter.h"
#if OB_BLE_ENABLED
#include "BleLink.h"
BleLink ble;
#endif

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayOk = false;

// ---- Estado de la unidad: lo que se sabe del collar ----
// El paso de radio lo llena con cada telemetria valida. Hasta entonces:
// sin posicion, bateria desconocida y collar_online = false.
struct UnitState {
  ObBle::CollarFix fix;          // ultima telemetria (lado LoRa)
  ObBle::Status    status;       // bateria, RSSI/SNR, collar_online y seq PROPIO
  bool     hasRx    = false;     // llego alguna trama valida del collar
  uint32_t lastRxMs = 0;
  // Version del collar publicada en FW_VERSION. Arranca con el default y se
  // reemplaza solo cuando llega un TLV 0x01 con una version distinta.
  uint8_t  fw[3] = { FW_DEFAULT_MAJOR, FW_DEFAULT_MINOR, FW_DEFAULT_PATCH };
};
UnitState unit;
CommandTracker commands;   // tambien es el unico contador de CMD_ID de LoRa
JumpFilter jump;

// REQUEST_TELEMETRY: cuando se pidio por ultima vez (limite REQ_TELEMETRY_MIN_GAP_MS).
bool     telemetryRequested = false;
uint32_t lastTelemetryReqMs = 0;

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
  ObBle::buildLocation(unit.fix, 0, b);   // ts = 0: todavia no hay hora real (nunca inventarla)
  ble.setLocation(b);
#endif
}

void publishStatus(uint32_t now) {
  unit.status.seq++;                       // contador propio: siempre crece (mod 65536)
  unit.status.ageS = unit.hasRx ? (now - unit.lastRxMs) / 1000 : 0xFFFFFFFF;
#if OB_BLE_ENABLED
  uint8_t b[ObBle::STATUS_LEN];
  ObBle::buildStatus(unit.status, b);
  ble.setStatus(b);
#endif
}

// ---- Lo que llega del collar (lo llama el paso de radio) ----

// TLV 0x01 recibido: FW_VERSION pasa a ser la version del collar. Si es la misma
// que la guardada no se toca nada; el valor se preserva aunque el collar se
// desconecte o mande telemetrias sin el TLV.
void onCollarFwVersion(uint8_t major, uint8_t minor, uint8_t patch) {
  if (!ObBle::fwChanged(unit.fw, major, minor, patch)) return;
  unit.fw[0] = major; unit.fw[1] = minor; unit.fw[2] = patch;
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
  }
  publishLocation();
}

// ---- REQUEST_TELEMETRY (unidad -> collar, sin opcode BLE) ----
// Se pide al arrancar y cada vez que se conecta la app, como mucho uno cada
// REQ_TELEMETRY_MIN_GAP_MS. El collar contesta ACK OK + telemetria con FW_VERSION.
// Su ACK NO se reenvia a la app: no tiene cmd_id de BLE ni ocupa lugar en el tracker.
void requestTelemetry(uint32_t now) {
  if (telemetryRequested && now - lastTelemetryReqMs < REQ_TELEMETRY_MIN_GAP_MS) return;
  telemetryRequested = true;
  lastTelemetryReqMs = now;
  uint8_t loraId = commands.allocLoraId();   // mismo contador que los comandos de la app
  // TODO (paso de radio): radio.send(buildCommand(LINKED_COLLAR_DEV_ID, loraId, 0x03, sin parametros)),
  // con 3 reintentos (1 por s, mismo CMD_ID) si ESCUCHA_CONTINUA=1; si es 0, encolarlo y
  // mandarlo dentro de los 100 ms posteriores a la proxima telemetria.
  (void)loraId;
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

  if (ObBle::opcodeToLora(c.opcode) == ObBle::LORA_CMD_NONE) {
    replyCommand(c.cmdId, ObBle::RES_UNSUPPORTED);
    return;
  }
  if (!ObBle::argValid(c.opcode, c.arg)) {     // equivale al INVALID_PARAM del collar
    replyCommand(c.cmdId, ObBle::RES_UNSUPPORTED);
    return;
  }
  // TODO (paso de radio): mandar por LoRa con CMD_ID = loraId, reintentar hasta
  // 3 veces (1 por segundo) y traducir el ACK con ObBle::loraResultToBle().
  // Mientras no haya radio, el collar nunca contesta:
  (void)loraId;
  replyCommand(c.cmdId, ObBle::RES_NO_RESPONSE);
}

// ---- Pantalla ----
void drawStatus(uint32_t now) {
  if (!displayOk) return;               // sin OLED la unidad sigue funcionando
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println(F("Unidad G2 - GPS"));
  display.print(F("Collar: 0x"));
  display.println(LINKED_COLLAR_DEV_ID, HEX);
  display.println(F("Enlace: --"));     // TODO: collar_online, RSSI/SNR
  display.println(F("Fix:    --"));     // TODO: fix, HDOP, sats
  display.print(F("BLE:    "));
#if OB_BLE_ENABLED
  if (!ble.isStarted())        display.println(F("error"));
  else if (ble.isConnected())  display.println(F("conectado"));
  else                         display.println(F("anunciando"));
#else
  display.println(F("off"));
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

  Wire.begin(PIN_SDA, PIN_SCL);
  displayOk = display.begin(SSD1306_SWITCHCAPVCC, 0x3C);

  // TODO: radio.begin() (RadioSim en Wokwi / RadioLoRa en placa)

#if OB_BLE_ENABLED
  ble.begin(FW_VERSION_DEFAULT);        // si falla, el OLED muestra "BLE: error" y la unidad sigue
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

  // TODO (paso de radio): recibir tramas del collar, validar DEV_ID, descartar
  // SEQ duplicados, llenar unit.fix / unit.status y llamar a onCollarTelemetry(now).
  // Si la trama trae el TLV 0x01, llamar ademas a onCollarFwVersion(major, minor, patch).
  // TODO: criterio collar_online = max(2 x intervalo + 30 s, 60 s) sin tramas.

  if (now - lastStatusMs >= STATUS_PERIOD_MS) {
    lastStatusMs = now;
    publishStatus(now);
  }

#if OB_BLE_ENABLED
  if (ble.takeConnectEvent()) requestTelemetry(now);   // se conecto la app: pedir datos frescos

  ObBle::Command c;
  while (ble.pollCommand(c)) handleCommand(c);
  ble.tick(now);
#endif

  if (now - lastDrawMs >= DISPLAY_REFRESH_MS) {
    lastDrawMs = now;
    drawStatus(now);
  }
}

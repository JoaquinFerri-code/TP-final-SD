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
};
UnitState unit;
CommandTracker commands;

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
  ble.begin(UNIT_FW_VERSION);           // si falla, el OLED muestra "BLE: error" y la unidad sigue
#endif
  publishLocation();                    // valor inicial: sin fix (lo que lee la app al conectarse)
  publishStatus(millis());

  enableLoopWDT();                      // watchdog: si loop() se cuelga, la placa se reinicia sola
  startAlert(ALERT_BEEP_MS);            // bip de arranque: confirma buzzer y LED
}

void loop() {
  static uint32_t lastDrawMs = 0;
  static uint32_t lastStatusMs = 0;
  uint32_t now = millis();

  updateAlert(now);

  // TODO (paso de radio): recibir tramas del collar, validar DEV_ID, descartar
  // SEQ duplicados, llenar unit.fix / unit.status y llamar a publishLocation().
  // TODO: criterio collar_online = max(2 x intervalo + 30 s, 60 s) sin tramas.

  if (now - lastStatusMs >= STATUS_PERIOD_MS) {
    lastStatusMs = now;
    publishStatus(now);
  }

#if OB_BLE_ENABLED
  ObBle::Command c;
  while (ble.pollCommand(c)) handleCommand(c);
  ble.tick(now);
#endif

  if (now - lastDrawMs >= DISPLAY_REFRESH_MS) {
    lastDrawMs = now;
    drawStatus(now);
  }
}

// =====================================================================
// Unidad del usuario - Grupo 2 (Calidad de GPS)
// Recibe al collar por LoRa (o RadioSim), descarta lo invalido y lo expone a
// la app Ovenbird Smart segun el perfil BLE v1, incluidos los comandos.
//
// Este archivo solo tiene el HARDWARE (radio, BLE, OLED, buzzer/LED, watchdog).
// La logica vive en UnitCore.h (codigo puro, probado en PC); aca se le conectan
// los perifericos a traves de UnitPorts.
//
// Hardware real: Wemos D1 R32 (ESP32) + SX1278 Ra-01 433 MHz + BLE integrado.
// Wokwi: se usa la placa ESP32 DevKit C (mismo chip ESP32-WROOM-32, mismos
// numeros de GPIO). Wokwi no simula el SX1278 ni el Bluetooth: ./build.sh
// compila por defecto para Wokwi (RadioSim por Serial y sin BLE).
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "Config.h"
#include "Protocol.h"
#include "BleCodec.h"
#include "UnitCore.h"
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

// ---- Diagnostico por Serial ----
// Lineas que empiezan con "#", sin coordenadas, MAC ni datos sensibles. Se apagan
// solas con RadioSim en modo binario (ahi el Serial es el enlace con el collar).
#define UNIT_LOG_ENABLED (RADIO_USE_LORA || RADIOSIM_HEX_MONITOR)
void diagLine(const char* line) {
#if UNIT_LOG_ENABLED
  Serial.print("# ");
  Serial.println(line);
#else
  (void)line;
#endif
}

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayOk = false;

bool     radioOk = false;
uint32_t lastRadioTryMs = 0;

// ---- Perifericos de la logica (UnitPorts) ----
class HardwarePorts : public UnitPorts {
public:
  bool sendRadio(const uint8_t* frame, size_t len) override { return radioOk && radio.send(frame, len); }
  void setLocation(const uint8_t bytes[ObBle::LOCATION_LEN]) override {
#if OB_BLE_ENABLED
    ble.setLocation(bytes);
#else
    (void)bytes;
#endif
  }
  void setStatus(const uint8_t bytes[ObBle::STATUS_LEN]) override {
#if OB_BLE_ENABLED
    ble.setStatus(bytes);
#else
    (void)bytes;
#endif
  }
  void setFwVersion(const char* text) override {
#if OB_BLE_ENABLED
    ble.setFwVersion(text);
#else
    (void)text;
#endif
  }
  void sendAck(uint16_t cmdId, uint8_t result) override {
#if OB_BLE_ENABLED
    ble.sendAck(cmdId, result);
#else
    (void)cmdId; (void)result;
#endif
  }
  void log(const char* line) override { diagLine(line); }
};
HardwarePorts ports;
UnitCore core(ports);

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

// ---- Pantalla ----
void drawStatus(uint32_t now) {
  if (!displayOk) return;               // sin OLED la unidad sigue funcionando
  const UnitState& unit = core.state();
  const LinkMonitor& collarLink = core.link();
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println(F("Unidad G2 - GPS"));

  display.print(F("Collar 0x"));
  display.print(LINKED_COLLAR_DEV_ID, HEX);
  if (!collarLink.hasRx())          display.println(F(" --"));
  else if (collarLink.online(now))  display.println(F(" online"));
  else                              display.println(F(" offline"));

  if (core.signal().has()) {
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

  display.print(F("BLE: "));
#if OB_BLE_ENABLED
  if (!ble.isStarted())        display.print(F("error"));
  else if (ble.isConnected())  display.print(F("conectado"));
  else                         display.print(F("anunciando"));
#else
  display.print(F("off"));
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
  diagLine(radioOk ? "unidad G2 - radio ok" : "unidad G2 - radio ERROR (se reintenta)");

  Wire.begin(PIN_SDA, PIN_SCL);
  displayOk = display.begin(SSD1306_SWITCHCAPVCC, 0x3C);

#if OB_BLE_ENABLED
  bool bleOk = ble.begin(FW_VERSION_DEFAULT);   // si falla, el OLED muestra "BLE: error" y la unidad sigue
  diagLine(bleOk ? "BLE anunciando" : "BLE ERROR");
#endif
  // CMD_ID de LoRa inicial al azar (con la radio BT ya encendida esp_random es aleatorio de verdad).
  // Publica los valores iniciales (sin fix, collar offline) y pide REQUEST_TELEMETRY.
  core.begin(millis(), (uint8_t)esp_random());

  enableLoopWDT();                      // watchdog: si loop() se cuelga, la placa se reinicia sola
  startAlert(ALERT_BEEP_MS);            // bip de arranque: confirma buzzer y LED
}

void loop() {
  static uint32_t lastDrawMs = 0;
  uint32_t now = millis();

  updateAlert(now);

  // Radio: si no arranco, se reintenta (recuperacion sin reiniciar la placa).
  if (!radioOk && now - lastRadioTryMs >= RADIO_RETRY_MS) {
    lastRadioTryMs = now;
    radioOk = radio.begin();
    if (radioOk) diagLine("radio recuperada");
  }
  if (radioOk) {
    uint8_t buf[Proto::MAX_LEN];
    RxInfo info;
    size_t n;
    uint8_t guard = 0;
    while (guard++ < 8 && (n = radio.receive(buf, sizeof buf, info)) > 0) core.onFrame(buf, n, info, now);
  }

  core.tickLink(now);                   // collar_online y STATUS periodico

#if OB_BLE_ENABLED
  if (ble.takeConnectEvent()) core.onAppConnected(now);   // se conecto la app: pedir datos frescos

  ObBle::Command c;
  while (ble.pollCommand(c)) core.onAppCommand(c);
#endif

  core.serviceCommands(now);

#if OB_BLE_ENABLED
  ble.tick(now);
#endif

  if (now - lastDrawMs >= DISPLAY_REFRESH_MS) {
    lastDrawMs = now;
    drawStatus(now);
  }
}

// =====================================================================
// Unidad del usuario - Grupo 2 (Calidad de GPS)
// Base inicial: solo levanta el hardware (OLED, buzzer, LED) y muestra
// un estado. Todavia NO implementa LoRa/RadioSim ni BLE.
//
// Hardware real: Wemos D1 R32 (ESP32) + SX1278 Ra-01 433 MHz + BLE integrado.
// Wokwi: se usa la placa ESP32 DevKit C (mismo chip ESP32-WROOM-32, mismos
// numeros de GPIO). Wokwi no simula el SX1278 ni el Bluetooth: en simulacion
// la radio es RadioSim por Serial (115200 8N1) y el BLE se prueba en placa.
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

// ---- Pines de la placa (propios del diagrama) ----
constexpr uint8_t PIN_BUZZER = 25;
constexpr uint8_t PIN_LED    = 4;
constexpr uint8_t PIN_SDA    = 21;   // OLED SSD1306 (I2C, 0x3C)
constexpr uint8_t PIN_SCL    = 22;

// SX1278 Ra-01 por SPI (VSPI). Reservados para RadioLoRa en la placa real;
// no estan en diagram.json porque Wokwi no tiene el modulo.
constexpr uint8_t PIN_LORA_SCK  = 18;
constexpr uint8_t PIN_LORA_MISO = 19;
constexpr uint8_t PIN_LORA_MOSI = 23;
constexpr uint8_t PIN_LORA_NSS  = 5;
constexpr uint8_t PIN_LORA_RST  = 14;
constexpr uint8_t PIN_LORA_DIO0 = 26;

// ---- Configuracion (pasar a Config.h cuando crezca) ----
constexpr uint16_t LINKED_COLLAR_DEV_ID = 0x0201;   // valor de prueba (Wokwi es publico)
constexpr uint32_t ALERT_BEEP_MS        = 300;
constexpr uint32_t DISPLAY_REFRESH_MS   = 1000;

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayOk = false;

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
  display.println(F("BLE:    --"));     // TODO: estado de la app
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
  // TODO: BLE segun perfil v1 de Ovenbird (solo placa real)

  startAlert(ALERT_BEEP_MS);            // bip de arranque: confirma buzzer y LED
}

void loop() {
  static uint32_t lastDrawMs = 0;
  uint32_t now = millis();

  updateAlert(now);

  // TODO: recibir tramas del collar, validar, deduplicar SEQ, filtro de calidad
  // TODO: cola de comandos con reintentos y ACK
  // TODO: criterio collar_online

  if (now - lastDrawMs >= DISPLAY_REFRESH_MS) {
    lastDrawMs = now;
    drawStatus(now);
  }
}

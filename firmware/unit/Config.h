#pragma once
#include <stdint.h>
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

constexpr uint16_t LINKED_COLLAR_DEV_ID = 0x0201;   // valor de prueba (Wokwi es publico)
constexpr uint32_t ALERT_BEEP_MS        = 300;
constexpr uint32_t DISPLAY_REFRESH_MS   = 1000;

// ---- FW_VERSION (BLE) ----
// FW_VERSION es la version del COLLAR: sale del TLV 0x01 de su telemetria (PAUTAS §1.1).
// Este valor se publica solo hasta que llega el primer TLV 0x01; despues se
// preserva el ultimo recibido (no vuelve a este default).
#define FW_VERSION_DEFAULT "1.0.0"
constexpr uint8_t FW_DEFAULT_MAJOR = 1, FW_DEFAULT_MINOR = 0, FW_DEFAULT_PATCH = 0;  // = FW_VERSION_DEFAULT

// ---- BLE (perfil Ovenbird v1) ----
// 1 = placa real. 0 = Wokwi: no simula Bluetooth y NimBLEDevice::init puede colgarse.
#define OB_BLE_ENABLED 1
constexpr uint16_t BLE_ADV_MIN_MS    = 100;     // intervalo de advertising pedido por el perfil:
constexpr uint16_t BLE_ADV_MAX_MS    = 500;     // entre 100 y 500 ms
constexpr uint32_t OB_MIN_REPORT_MS  = 1000;    // Ovenbird acepta como maximo 1 reporte/s por dispositivo
constexpr uint32_t STATUS_PERIOD_MS  = 5000;    // cada cuanto se publica STATUS
constexpr uint8_t  CMD_QUEUE_LEN     = 4;       // comandos de la app en espera (cola fija)

// ---- Filtro en vivo de la variante (Grupo 2) ----
// MISMOS valores que collar/Config.h y que GPS_MAX_HDOP del backend: si se cambia
// uno, cambiar los otros, o el mapa en vivo y el recorrido muestran cosas distintas.
constexpr uint16_t GPS_MAX_HDOP_X100 = 500;     // HDOP > 5.0 => se publica fix 0
constexpr uint8_t  GPS_MIN_SATS      = 4;       // menos de 4 satelites => fix 0
constexpr uint16_t FIX_STALE_S       = 30;      // posicion mas vieja => fix 0 (no se republica como nueva)
// Saltos imposibles: mismos valores que collar/Config.h. La unidad los vuelve a
// chequear porque la trama puede venir de un collar de otro grupo que no filtra.
constexpr float    GPS_MAX_SPEED_MPS = 15.0f;   // 54 km/h: mas rapido que un perro
constexpr float    GPS_JUMP_SLACK_M  = 10.0f;   // tolerancia por ruido GPS en saltos cortos

// ---- REQUEST_TELEMETRY (lo manda la unidad sola, al arrancar y al conectarse la app) ----
constexpr uint32_t REQ_TELEMETRY_MIN_GAP_MS = 10000;  // como mucho uno cada 10 s (cuida el aire LoRa)

// ---- Rangos de los comandos (acuerdo) ----
constexpr uint16_t INTERVAL_MIN_S    = 5;       // report_interval_s: 5..3600
constexpr uint16_t INTERVAL_MAX_S    = 3600;
constexpr uint16_t FIND_ME_MAX_S     = 60;      // find_me: 0..60 (0 apaga)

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

//constexpr uint16_t LINKED_COLLAR_DEV_ID = 0x0201;   // valor de prueba (Wokwi es publico)
constexpr uint16_t LINKED_COLLAR_DEV_ID = 0x0301;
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
// build.sh lo fija segun UNIT_TARGET (wokwi/placa); este valor es el del Arduino IDE.
#ifndef OB_BLE_ENABLED
#define OB_BLE_ENABLED 1
#endif
#ifndef OB_OVENBIRD_SIM
#define OB_OVENBIRD_SIM 0
#endif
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

// ---- Radio con el collar ----
// 1 = placa real con SX1278 (RadioLoRa). 0 = RadioSim por el puerto serie (Wokwi, o
// placa conectada a un collar simulado). No hace falta editarlo: build.sh lo fija con
// UNIT_TARGET=wokwi (RadioSim, sin BLE) o UNIT_TARGET=placa (LoRa + BLE). Estos valores
// son los que usa el Arduino IDE (placa).
#ifndef RADIO_USE_LORA
#define RADIO_USE_LORA 1
#endif
// Solo RadioSim: 1 = tramas en hexadecimal por el Monitor Serie (pruebas a mano, admite
// lineas de diagnostico "#"); 0 = bytes crudos 115200 8N1 (puente con el collar; sin texto).
// build.sh: UNIT_RADIOSIM_HEX=0 para el puente.
#ifndef RADIOSIM_HEX_MONITOR
#define RADIOSIM_HEX_MONITOR 1
#endif

// Parametros fisicos OBLIGATORIOS del acuerdo (spec Parte I §1). No cambiarlos.
constexpr long    LORA_FREQ_HZ   = 433175000L;  // 433.175 MHz
constexpr long    LORA_BW_HZ     = 125000L;     // 125 kHz
constexpr int     LORA_SF        = 7;           // SF7
constexpr int     LORA_CR_DENOM  = 5;           // CR 4/5
constexpr int     LORA_SYNC_WORD = 0x12;
constexpr int     LORA_TX_DBM    = 14;
constexpr long    LORA_PREAMBLE  = 8;           // simbolos (+ CRC fisico activado en RadioLoRa)
constexpr uint32_t RADIO_RETRY_MS = 5000;       // si la radio no arranco, se reintenta cada 5 s

// ---- Comandos por LoRa (spec Parte I §4.1) ----
constexpr uint8_t  CMD_MAX_SENDS = 4;           // envio inicial + hasta 3 reintentos, mismo CMD_ID
constexpr uint32_t CMD_RETRY_MS  = 1000;        // 1 reintento por segundo
constexpr uint32_t CMD_WINDOW_MS = 100;         // ESCUCHA_CONTINUA=0: enviar dentro de los 100 ms tras la telemetria

// ---- Enlace con el collar (spec Parte I §4.3 y §4.5) ----
constexpr uint8_t  SEQ_HISTORY_LEN        = 4;    // SEQ recordados para descartar duplicados
constexpr uint32_t LINK_OFFLINE_MIN_S     = 60;   // collar_online = false tras max(2*I + 30 s, 60 s)
constexpr uint32_t LINK_OFFLINE_SLACK_S   = 30;
constexpr uint32_t LINK_OFFLINE_SAVE_S    = 360;  // si no se conoce I y el collar esta en MODO_AHORRO
// RSSI/SNR publicados: 0 = del ultimo paquete (PAUTAS §1.3); N > 0 = media movil
// exponencial con peso 1/2^N (GUIA §7.2 propone suavizar). Ver ESTADO_UNIDAD.
constexpr uint8_t  LINK_EMA_SHIFT         = 0;

// ---- Rangos de los comandos (acuerdo) ----
constexpr uint16_t INTERVAL_MIN_S    = 5;       // report_interval_s: 5..3600
constexpr uint16_t INTERVAL_MAX_S    = 3600;
constexpr uint16_t FIND_ME_MAX_S     = 60;      // find_me: 0..60 (0 apaga)

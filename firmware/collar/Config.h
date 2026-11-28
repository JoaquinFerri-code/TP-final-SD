#pragma once
#include <stdint.h>

// =====================================================================
// Config.h - TODA la configuracion del collar (separada del codigo)
// Proyecto Wokwi PUBLICO: solo valores de prueba, nunca claves reales.
// =====================================================================

// ---- Identidad (acuerdo: DEV_ID = (grupo << 8) | collar) ----
constexpr uint16_t COLLAR_DEV_ID = 0x0201;      // Grupo 2, collar 1
constexpr uint8_t  FW_MAJOR = 1, FW_MINOR = 0, FW_PATCH = 0;

// Pines SPI del Nano + Ra-01. La implementacion RadioLoRa los usa solo en
// hardware real; RadioSim no ocupa estos pines.
constexpr long     COLLAR_LORA_FREQUENCY_HZ = 433175000L;
constexpr uint8_t  COLLAR_LORA_NSS = 10;
constexpr uint8_t  COLLAR_LORA_RESET = 9;
constexpr uint8_t  COLLAR_LORA_DIO0 = 2;
constexpr uint32_t RADIO_RETRY_MS = 5000UL;

// ---- Telemetria ----
constexpr uint16_t DEFAULT_REPORT_INTERVAL_S = 5;  // SET_INTERVAL lo cambia (5..3600)
constexpr uint8_t  BOOT_FRAMES = 3;                // tramas con REINICIO=1 tras un reset
constexpr uint32_t NMEA_STEP_MS = 5000UL;          // cada cuanto "llega" una lectura GPS simulada

// ---- Filtro de calidad GPS (variante Grupo 2) ----
constexpr uint8_t  GPS_MIN_SATS        = 4;        // menos de 4 sats: no hay fix 3D confiable
constexpr uint16_t GPS_MAX_HDOP_X100   = 500;      // HDOP > 5.0 => lectura descartada
constexpr float    GPS_MAX_SPEED_MPS   = 15.0f;    // 54 km/h: mas rapido que un perro
constexpr float    GPS_JUMP_SLACK_M    = 10.0f;    // tolerancia por ruido GPS en saltos cortos
constexpr uint32_t GPS_SILENCE_MS      = 15000UL;  // sin lecturas validas => GPS "mudo"
constexpr uint16_t FIX_STALE_S         = 30;       // posicion mas vieja => se informa FIX=0

// Clasificacion de confianza (nivel 3=alta, 2=media, 1=baja)
constexpr uint16_t GPS_HDOP_HIGH_X100  = 200;  constexpr uint8_t GPS_SATS_HIGH = 6;
constexpr uint16_t GPS_HDOP_MED_X100   = 400;  constexpr uint8_t GPS_SATS_MED  = 5;

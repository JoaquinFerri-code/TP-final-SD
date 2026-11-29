#pragma once
#include <avr/pgmspace.h>

// Ruta simulada en Flash (PROGMEM: no gasta los 2 KB de RAM del Nano).
// Los checksums NMEA fueron CALCULADOS (XOR de los caracteres entre '$' y '*').
// Si cambias una coordenada, recalcula el checksum o TinyGPS++ descartara la sentencia.
const char NMEA_GSA_3D[] PROGMEM = "$GPGSA,A,3,04,05,09,12,24,25,,,,,,,1.8,1.0,1.5*34\r\n"; // dimension 3D (checksum XOR)
const char NMEA_LINE_0[] PROGMEM = "$GPGGA,120001.00,3800.3240,S,05732.5560,W,1,08,1.1,15.0,M,14.5,M,,*56\r\n"; // valida (8 sats, HDOP 1.1)
const char NMEA_LINE_1[] PROGMEM = "$GPGGA,120005.00,3800.3260,S,05732.5580,W,1,09,1.0,15.2,M,14.5,M,,*5C\r\n"; // valida (9 sats, HDOP 1.0)
const char NMEA_LINE_2[] PROGMEM = "$GPGGA,120010.00,3801.5000,S,05734.0000,W,1,03,9.5,45.0,M,14.5,M,,*55\r\n"; // mala calidad (3 sats, HDOP 9.5)
const char NMEA_LINE_3[] PROGMEM = "$GPGGA,120015.00,3801.3240,S,05732.5560,W,1,07,1.4,16.0,M,14.5,M,,*5B\r\n"; // salto imposible (~1.8 km en 10 s)
const char NMEA_LINE_4[] PROGMEM = "$GPGGA,120020.00,3800.3280,S,05732.5600,W,1,08,1.1,15.3,M,14.5,M,,*5F\r\n"; // valida (vuelve a la zona)

const char* const NMEA_ROUTE[] PROGMEM = {
  NMEA_LINE_0, NMEA_LINE_1, NMEA_LINE_2, NMEA_LINE_3, NMEA_LINE_4
};
constexpr uint8_t NMEA_ROUTE_LEN = 5;

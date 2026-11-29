#pragma once
#include <stdint.h>
#include <stddef.h>
#include "Config.h"

// =====================================================================
// BleCodec.h - Perfil Ovenbird BLE v1: armado y lectura de los bytes.
// Codigo PURO: no depende de Arduino, NimBLE ni de la radio -> se prueba
// en PC (firmware/test/test_unit_ble.cpp) contra los vectores oficiales.
//
// El perfil es little-endian. Se escribe byte a byte (y no con memcpy de
// los structs de ble_profile.h) para que el resultado no dependa del
// compilador ni de la placa.
// =====================================================================
namespace ObBle {

constexpr size_t LOCATION_LEN = 16, STATUS_LEN = 8, COMMAND_LEN = 5, ACK_LEN = 3, UID_LEN = 6;

constexpr uint16_t HDOP_UNKNOWN    = 0xFFFF;
constexpr uint8_t  BATTERY_UNKNOWN = 255;

// COMMAND.opcode (lo que escribe la app)
enum Opcode : uint8_t { OP_FIND_ME = 1, OP_SET_INTERVAL = 2 };

// COMMAND_ACK.result (lo que la unidad le contesta a la app)
enum Result : uint8_t { RES_OK = 0, RES_BUSY = 1, RES_UNSUPPORTED = 2, RES_NO_RESPONSE = 3 };

// Codigos del lado LoRa (common/Protocol.h). Se repiten aca para que este
// archivo siga siendo independiente; los tests verifican que coincidan.
constexpr uint8_t LORA_CMD_SET_INTERVAL = 0x01, LORA_CMD_FIND_ME = 0x02;
constexpr uint8_t LORA_ACK_OK = 0x00, LORA_ACK_UNSUPPORTED = 0x01,
                  LORA_ACK_INVALID_PARAM = 0x02, LORA_ACK_FAILED = 0x03;
constexpr uint8_t LORA_CMD_NONE = 0xFF;   // opcode BLE sin equivalente en LoRa

// ---------- little-endian ----------
inline void putU16(uint8_t* p, uint16_t v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
inline void putU32(uint8_t* p, uint32_t v) {
  p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24);
}
inline void putI32(uint8_t* p, int32_t v) { putU32(p, (uint32_t)v); }
inline uint16_t getU16(const uint8_t* p) { return (uint16_t)(p[0] | ((uint16_t)p[1] << 8)); }
inline uint32_t getU32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}
inline int32_t getI32(const uint8_t* p) { return (int32_t)getU32(p); }

// ---------- LOCATION ----------
// Lo que la unidad sabe de la ultima telemetria del collar (lado LoRa).
struct CollarFix {
  bool     valid    = false;   // false: todavia no llego ninguna telemetria
  int32_t  latE6    = 0;       // grados x 10^6 (asi viaja por LoRa)
  int32_t  lonE6    = 0;
  uint8_t  loraFix  = 0;       // FIX de LoRa: 0 sin fix, 1 = 2D, 2 = 3D
  bool     hasQuality = false; // llego el TLV 0x20 (un collar de otro grupo puede no mandarlo)
  uint8_t  sats     = 0;       // del TLV 0x20
  uint16_t hdopX100 = HDOP_UNKNOWN;
  bool     hasGpsExt = false;  // TLV 0x21 del Grupo 2; opcional para collares de otros grupos
  uint8_t  qflags   = 0;       // TLV 0x21: bits 2-4 = motivo de rechazo
  uint16_t fixAgeS  = 0;       // FIX_AGE de la telemetria (0xFFFF = nunca hubo fix)
  bool     jumpRejected = false; // lo pone JumpFilter (sketch): salto fisicamente imposible
};

// FIX de LoRa (0/1/2) -> fix de BLE (0/2/3). Cualquier otro valor = sin fix.
inline uint8_t loraFixToBle(uint8_t loraFix) {
  return loraFix == 1 ? 2 : (loraFix == 2 ? 3 : 0);
}

inline bool coordsPlausible(int32_t latE6, int32_t lonE6) {
  if (latE6 < -90000000 || latE6 > 90000000) return false;
  if (lonE6 < -180000000 || lonE6 > 180000000) return false;
  return !(latE6 == 0 && lonE6 == 0);
}

// Decide el fix que se publica: aca vive el filtro en vivo de la variante.
// El mapa en vivo lee directo de Ovenbird, asi que lo que no pase este
// filtro no se dibuja (PAUTAS_FIRMWARE §2).
inline uint8_t publishedFix(const CollarFix& c) {
  if (!c.valid) return 0;
  uint8_t fix = loraFixToBle(c.loraFix);
  if (fix == 0) return 0;
  if (c.fixAgeS > FIX_STALE_S) return 0;                 // posicion vieja: no se publica como nueva
  if (!coordsPlausible(c.latE6, c.lonE6)) return 0;     // doble chequeo barato (GUIA 7.2)
  if (c.hasQuality) {                                    // sin TLV 0x20 NO se filtra: calidad "desconocida"
    if (c.sats < GPS_MIN_SATS) return 0;
    if (c.hdopX100 == HDOP_UNKNOWN || c.hdopX100 > GPS_MAX_HDOP_X100) return 0;
  }
  // El collar del Grupo 2 conserva la ultima coordenada aceptada cuando una
  // lectura nueva se rechaza. No se debe republicar esa coordenada como fix
  // vigente; respeta el motivo que informa su TLV propio 0x21. Otros grupos
  // sin este TLV siguen usando el filtro comun de arriba y JumpFilter.
  if (c.hasGpsExt && ((c.qflags >> 2) & 0x07) != 0) return 0;
  if (c.jumpRejected) return 0;                          // salto imposible (JumpFilter.h), con o sin TLV 0x20
  return fix;
}

// Arma los 16 bytes de LOCATION.
// ts: segundos Unix UTC de la posicion, o 0 si no se conoce (nunca inventarla).
inline void buildLocation(const CollarFix& c, uint32_t ts, uint8_t out[LOCATION_LEN]) {
  uint8_t fix = publishedFix(c);
  int32_t latE7 = fix ? c.latE6 * 10 : 0;               // e6 -> e7; sin fix => 0,0 (la app no lo dibuja)
  int32_t lonE7 = fix ? c.lonE6 * 10 : 0;
  uint16_t hdop = (c.valid && c.hasQuality) ? c.hdopX100 : HDOP_UNKNOWN;
  putI32(out + 0, latE7);
  putI32(out + 4, lonE7);
  putU16(out + 8, hdop);
  out[10] = fix;
  out[11] = 0;                                          // reservado
  putU32(out + 12, fix ? ts : 0);
}

// ---------- STATUS ----------
struct Status {
  uint8_t  batteryPct = BATTERY_UNKNOWN;  // del collar, 0..100; 255 = desconocido
  int8_t   rssiDbm    = 0;                // ultimo paquete LoRa
  int8_t   snrDb      = 0;
  bool     collarOnline = false;          // bit 0 de flags
  uint16_t seq        = 0;                // contador PROPIO de la unidad
  uint32_t ageS       = 0xFFFFFFFF;       // segundos desde la ultima trama valida (satura en 65535)
};

inline void buildStatus(const Status& s, uint8_t out[STATUS_LEN]) {
  out[0] = s.batteryPct;
  out[1] = (uint8_t)s.rssiDbm;
  out[2] = (uint8_t)s.snrDb;
  out[3] = s.collarOnline ? 0x01 : 0x00;
  putU16(out + 4, s.seq);
  putU16(out + 6, s.ageS > 0xFFFF ? 0xFFFF : (uint16_t)s.ageS);
}

// ---------- COMMAND / COMMAND_ACK ----------
struct Command { uint16_t cmdId; uint8_t opcode; uint16_t arg; };

// Lo que escribe la app es entrada NO confiable: si no mide 5 bytes, se descarta.
inline bool parseCommand(const uint8_t* buf, size_t len, Command& c) {
  if (buf == nullptr || len != COMMAND_LEN) return false;
  c.cmdId  = getU16(buf);
  c.opcode = buf[2];
  c.arg    = getU16(buf + 3);
  return true;
}

inline void buildAck(uint16_t cmdId, uint8_t result, uint8_t out[ACK_LEN]) {
  putU16(out, cmdId);
  out[2] = result;
}

// Los codigos estan "invertidos" entre BLE y LoRa (PAUTAS §3.1).
inline uint8_t opcodeToLora(uint8_t opcode) {
  switch (opcode) {
    case OP_FIND_ME:      return LORA_CMD_FIND_ME;
    case OP_SET_INTERVAL: return LORA_CMD_SET_INTERVAL;
    default:              return LORA_CMD_NONE;
  }
}

// Resultado del ACK de LoRa -> resultado BLE (PAUTAS §3.2).
// INVALID_PARAM y FAILED no existen en BLE: se usan 2 y 3 (sugerencia de
// las pautas, pendiente de acordar con el grupo).
inline uint8_t loraResultToBle(uint8_t loraResult) {
  switch (loraResult) {
    case LORA_ACK_OK:            return RES_OK;
    case LORA_ACK_UNSUPPORTED:   return RES_UNSUPPORTED;
    case LORA_ACK_INVALID_PARAM: return RES_UNSUPPORTED;
    case LORA_ACK_FAILED:        return RES_NO_RESPONSE;
    default:                     return RES_UNSUPPORTED;
  }
}

// Rangos del acuerdo. Fuera de rango el collar contestaria INVALID_PARAM,
// asi que la unidad responde lo mismo (2) sin gastar aire de radio.
inline bool argValid(uint8_t opcode, uint16_t arg) {
  switch (opcode) {
    case OP_SET_INTERVAL: return arg >= INTERVAL_MIN_S && arg <= INTERVAL_MAX_S;
    case OP_FIND_ME:      return arg <= FIND_ME_MAX_S;
    default:              return false;
  }
}

// ---------- FW_VERSION ----------
// TLV 0x01 del collar (major, minor, patch) -> texto UTF-8 "M.m.p" (PAUTAS §1.1).
// Peor caso "255.255.255" = 11 caracteres + '\0' (el perfil admite hasta 16).
constexpr size_t FW_TEXT_LEN = 12;

inline char* putDecimal(char* p, uint8_t v) {
  if (v >= 100) *p++ = (char)('0' + v / 100);
  if (v >= 10)  *p++ = (char)('0' + (v / 10) % 10);
  *p++ = (char)('0' + v % 10);
  return p;
}

inline void fwVersionText(uint8_t major, uint8_t minor, uint8_t patch, char out[FW_TEXT_LEN]) {
  char* p = putDecimal(out, major);
  *p++ = '.';
  p = putDecimal(p, minor);
  *p++ = '.';
  p = putDecimal(p, patch);
  *p = '\0';
}

// true si la version que trae el TLV es distinta de la guardada (hay que actualizar).
// Si es igual no se toca nada: el valor guardado se preserva.
inline bool fwChanged(const uint8_t cur[3], uint8_t major, uint8_t minor, uint8_t patch) {
  return cur[0] != major || cur[1] != minor || cur[2] != patch;
}

// ---------- Advertising ----------
// Nombre "OB-" + ultimos 4 hex del UID (6 bytes en orden de impresion).
// out necesita al menos 8 bytes ("OB-XXXX" + '\0').
inline void deviceName(const uint8_t uid[UID_LEN], char out[8]) {
  static const char kHex[] = "0123456789ABCDEF";
  out[0] = 'O'; out[1] = 'B'; out[2] = '-';
  out[3] = kHex[uid[4] >> 4]; out[4] = kHex[uid[4] & 0x0F];
  out[5] = kHex[uid[5] >> 4]; out[6] = kHex[uid[5] & 0x0F];
  out[7] = '\0';
}

} // namespace ObBle

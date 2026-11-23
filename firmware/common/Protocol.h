#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// =====================================================================
// Protocol.h - Trama binaria v1 (acuerdo de interoperabilidad).
// Codec PURO: no depende de Arduino, GPS ni radio -> testeable en PC.
// =====================================================================
namespace Proto {

constexpr uint8_t  SYNC0 = 0xAA, SYNC1 = 0x55, VER = 0x01;
constexpr size_t   MIN_LEN = 12, MAX_LEN = 64;
constexpr uint32_t RX_GAP_MS = 100;       // silencio que descarta una trama a medias

enum Type : uint8_t { TYPE_TELEMETRY = 0x01, TYPE_COMMAND = 0x02, TYPE_ACK = 0x03 };
enum Cmd  : uint8_t { CMD_SET_INTERVAL = 0x01, CMD_FIND_ME = 0x02, CMD_REQ_TELEMETRY = 0x03 };
enum Ack  : uint8_t { ACK_OK = 0x00, ACK_UNSUPPORTED = 0x01, ACK_INVALID_PARAM = 0x02, ACK_FAILED = 0x03 };

// TLV: 0x01 y 0x20 son COMUNES (acuerdo, L fijo). 0x21 es propio del grupo 2
// (rango 0x20-0x2F): quien no lo conoce salta L bytes.
enum Tlv : uint8_t { TLV_FW_VERSION = 0x01, TLV_GPS_QUALITY = 0x20, TLV_GPS_EXT = 0x21 };

// ---------- CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, sin reflexion) ----------
inline uint16_t crc16(const uint8_t* d, size_t n) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < n; i++) {
    crc ^= (uint16_t)d[i] << 8;
    for (uint8_t b = 0; b < 8; b++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
  }
  return crc;
}
// CRC de una trama completa: cubre los bytes [2 .. LEN-3]
inline uint16_t frameCrc(const uint8_t* f, size_t len) { return crc16(f + 2, len - 4); }

inline void putU16(uint8_t* p, uint16_t v) { p[0] = v >> 8; p[1] = v & 0xFF; }
inline uint16_t getU16(const uint8_t* p) { return ((uint16_t)p[0] << 8) | p[1]; }
inline void putI32(uint8_t* p, int32_t v) {
  uint32_t u = (uint32_t)v;
  p[0] = u >> 24; p[1] = u >> 16; p[2] = u >> 8; p[3] = u;
}
inline int32_t getI32(const uint8_t* p) {
  return (int32_t)(((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3]);
}

// bits 0-1 nivel de confianza (0..3), bits 2-4 motivo de rechazo (0..7)
inline uint8_t makeQFlags(uint8_t level, uint8_t rejectReason) {
  return (uint8_t)((level & 0x03) | ((rejectReason & 0x07) << 2));
}

// ---------- Telemetria (Collar -> Unidad) ----------
struct TelemetryData {
  uint16_t seq = 0;
  uint8_t  fixType = 0;            // 0=none 1=2D 2=3D (FLAGS bits 0-1)
  bool     continuousListen = true;
  bool     powerSave = false;
  bool     reboot = false;
  int32_t  latE6 = 0, lonE6 = 0;
  uint8_t  batPct = 0xFF;
  uint16_t fixAgeS = 0xFFFF;
  // TLV 0x01
  bool     includeFw = false;
  uint8_t  fwMajor = 1, fwMinor = 0, fwPatch = 0;
  // TLV 0x20 (comun): sats u8 + hdop_x100 u16
  bool     includeGpsQuality = false;
  uint8_t  sats = 0;
  uint16_t hdopX100 = 0xFFFF;
  // TLV 0x21 (grupo 2): fix_quality u8 + altitud_cm i32 + qflags u8
  bool     includeGpsExt = false;
  uint8_t  fixQuality = 0xFF;
  int32_t  altCm = 0x7FFFFFFFL;
  uint8_t  qflags = 0;
};

inline size_t buildTelemetry(uint8_t* out, uint16_t devId, const TelemetryData& d) {
  uint8_t flags = (uint8_t)((d.fixType & 0x03)
                  | (d.continuousListen ? 0x04 : 0) | (d.powerSave ? 0x08 : 0) | (d.reboot ? 0x10 : 0));
  out[0] = SYNC0; out[1] = SYNC1; out[2] = VER; out[3] = TYPE_TELEMETRY;
  putU16(&out[5], devId);
  putU16(&out[7], d.seq);
  out[9] = flags;
  putI32(&out[10], d.latE6);
  putI32(&out[14], d.lonE6);
  out[18] = d.batPct;
  putU16(&out[19], d.fixAgeS);
  size_t i = 21;
  if (d.includeFw) { out[i++] = TLV_FW_VERSION; out[i++] = 3; out[i++] = d.fwMajor; out[i++] = d.fwMinor; out[i++] = d.fwPatch; }
  if (d.includeGpsQuality) { out[i++] = TLV_GPS_QUALITY; out[i++] = 3; out[i++] = d.sats; putU16(&out[i], d.hdopX100); i += 2; }
  if (d.includeGpsExt) { out[i++] = TLV_GPS_EXT; out[i++] = 6; out[i++] = d.fixQuality; putI32(&out[i], d.altCm); i += 4; out[i++] = d.qflags; }
  size_t len = i + 2;                       // maximo: 23 + 5 + 5 + 8 = 41 <= 64
  out[4] = (uint8_t)len;
  putU16(&out[i], frameCrc(out, len));
  return len;
}

// ---------- ACK (Collar -> Unidad), largo fijo 12 ----------
inline size_t buildAck(uint8_t* out, uint16_t devId, uint8_t cmdId, uint8_t cmdCode, uint8_t result) {
  out[0] = SYNC0; out[1] = SYNC1; out[2] = VER; out[3] = TYPE_ACK; out[4] = 12;
  putU16(&out[5], devId);
  out[7] = cmdId; out[8] = cmdCode; out[9] = result;
  putU16(&out[10], frameCrc(out, 12));
  return 12;
}

// ---------- Comando (Unidad -> Collar). Lo usa la Unidad y los tests ----------
inline size_t buildCommand(uint8_t* out, uint16_t devId, uint8_t cmdId, uint8_t cmdCode,
                           const uint8_t* params, uint8_t plen) {
  size_t len = 12 + (size_t)plen;
  out[0] = SYNC0; out[1] = SYNC1; out[2] = VER; out[3] = TYPE_COMMAND; out[4] = (uint8_t)len;
  putU16(&out[5], devId);
  out[7] = cmdId; out[8] = cmdCode; out[9] = plen;
  if (plen) memcpy(&out[10], params, plen);
  putU16(&out[10 + plen], frameCrc(out, len));
  return len;
}

// ---------- Validacion de una trama recibida (orden estricto del acuerdo) ----------
enum RxStatus : uint8_t {
  RX_OK = 0, RX_BAD_SYNC, RX_BAD_VER, RX_BAD_LEN, RX_BAD_CRC,
  RX_UNKNOWN_TYPE, RX_WRONG_DEV, RX_NOT_COMMAND, RX_MALFORMED
};
struct Command { uint8_t id; uint8_t code; uint8_t plen; const uint8_t* params; };

inline RxStatus parseCommand(const uint8_t* b, size_t n, uint16_t myDevId, Command& c) {
  if (n < 2 || b[0] != SYNC0 || b[1] != SYNC1) return RX_BAD_SYNC;         // 1
  if (n < 3 || b[2] != VER) return RX_BAD_VER;                              // 2
  if (n < 5 || b[4] != n || n < MIN_LEN || n > MAX_LEN) return RX_BAD_LEN;  // 3
  if (frameCrc(b, n) != getU16(&b[n - 2])) return RX_BAD_CRC;               // 4
  if (b[3] < TYPE_TELEMETRY || b[3] > TYPE_ACK) return RX_UNKNOWN_TYPE;     // 5
  if (getU16(&b[5]) != myDevId) return RX_WRONG_DEV;                        // 6
  if (b[3] != TYPE_COMMAND) return RX_NOT_COMMAND;                          // (el collar solo atiende comandos)
  uint8_t plen = b[9];                                                      // 7
  if (12 + (size_t)plen != n) return RX_MALFORMED;
  c.id = b[7]; c.code = b[8]; c.plen = plen; c.params = &b[10];
  return RX_OK;
}

// ---------- Re-sincronizador de flujo serie (RadioSim) ----------
// Busca AA 55, valida LEN (12..64) y CRC. Si el CRC falla descarta SOLO el primer
// byte y vuelve a buscar (evita que un "AA 55" dentro de un payload se coma tramas reales).
class FrameAssembler {
public:
  void push(uint8_t b, uint32_t nowMs) {
    if (n_ > 0 && (uint32_t)(nowMs - lastMs_) > RX_GAP_MS) n_ = 0;   // trama truncada
    lastMs_ = nowMs;
    if (n_ >= MAX_LEN) drop(1);
    buf_[n_++] = b;
  }
  // Devuelve el largo de una trama completa con CRC valido, o 0. Llamar en bucle.
  size_t pop(uint8_t* out, size_t maxLen) {
    while (n_ > 0) {
      if (buf_[0] != SYNC0) { drop(1); continue; }
      if (n_ < 2) return 0;
      if (buf_[1] != SYNC1) { drop(1); continue; }
      if (n_ < 5) return 0;
      size_t len = buf_[4];
      if (len < MIN_LEN || len > MAX_LEN || len > maxLen) { drop(1); continue; }
      if (n_ < len) return 0;
      if (frameCrc(buf_, len) == getU16(&buf_[len - 2])) {
        memcpy(out, buf_, len); drop(len); return len;
      }
      drop(1);
    }
    return 0;
  }
private:
  void drop(size_t k) { if (k >= n_) { n_ = 0; return; } memmove(buf_, buf_ + k, n_ - k); n_ -= k; }
  uint8_t  buf_[MAX_LEN];
  size_t   n_ = 0;
  uint32_t lastMs_ = 0;
};

}  // namespace Proto

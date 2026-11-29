#pragma once
#include <stdint.h>
#include <math.h>
#include "Config.h"

// =====================================================================
// GpsFilter.h - Logica PURA de calidad GPS (sin Arduino ni TinyGPS++).
// Recibe lecturas ya convertidas (GpsReading) y decide: aceptar o rechazar.
// Al no depender de hardware se puede probar en PC.
// =====================================================================

constexpr uint16_t HDOP_UNKNOWN  = 0xFFFF;      // igual que el acuerdo
constexpr int32_t  ALT_UNKNOWN   = 0x7FFFFFFFL;
constexpr uint8_t  FIXQ_UNKNOWN  = 0xFF;

enum GpsQuality : uint8_t { GPSQ_INVALID = 0, GPSQ_LOW = 1, GPSQ_MEDIUM = 2, GPSQ_HIGH = 3 };

enum RejectReason : uint8_t {
  REJ_NONE = 0,
  REJ_NO_FIX = 1,   // el GPS no tiene posicion
  REJ_SATS = 2,     // pocos satelites
  REJ_HDOP = 3,     // geometria mala (HDOP alto)
  REJ_JUMP = 4,     // salto fisicamente imposible
  REJ_RANGE = 5,    // coordenada fuera de rango o (0,0)
  REJ_SILENT = 6,   // no llegan lecturas validas
  REJ_FIX_DIM = 7   // GSA no informa un fix 2D/3D valido
};

// millis() desborda cada ~49.7 dias. La resta unsigned normal sirve para ese
// wrap-around, pero un now levemente anterior a since por error del llamador
// parece un intervalo de ~49 dias. Estos intervalos son cortos, asi que usamos
// la mitad del rango de uint32_t para distinguir ambos casos.
inline uint32_t elapsedMs(uint32_t now, uint32_t since) {
  if (now < since && (since - now) < 0x80000000UL) return 0;
  return (uint32_t)(now - since);
}

struct GpsReading {
  bool     hasLocation = false;
  int32_t  latE6 = 0;                 // grados x 10^6 (negativo = S)
  int32_t  lonE6 = 0;                 // grados x 10^6 (negativo = W)
  uint8_t  sats = 0;
  uint8_t  fixType = 0;               // 0 desconocido/sin fix, 1=2D, 2=3D (GSA)
  uint16_t hdopX100 = HDOP_UNKNOWN;
  int32_t  altCm = ALT_UNKNOWN;       // altitud en centimetros
  uint8_t  fixQuality = FIXQ_UNKNOWN; // campo 6 de GGA: 0=invalido 1=GPS 2=DGPS ...
};

struct GpsState {
  // ultima posicion ACEPTADA
  bool     hasFix = false;
  uint8_t  fixType = 0;               // 0=none 1=2D 2=3D
  int32_t  latE6 = 0, lonE6 = 0;
  uint32_t lastFixMs = 0;
  // datos de la ULTIMA LECTURA (aunque haya sido rechazada)
  uint8_t  sats = 0;
  uint16_t hdopX100 = HDOP_UNKNOWN;
  int32_t  altCm = ALT_UNKNOWN;
  uint8_t  fixQuality = FIXQ_UNKNOWN;
  uint8_t  quality = GPSQ_INVALID;
  uint8_t  reject = REJ_NO_FIX;
  uint32_t lastReadingMs = 0;
};

class GpsFilter {
public:
  void onReading(const GpsReading& r, uint32_t nowMs) {
    s_.lastReadingMs = nowMs;
    s_.sats = r.sats;  s_.hdopX100 = r.hdopX100;
    s_.altCm = r.altCm; s_.fixQuality = r.fixQuality;

    if (!r.hasLocation) return rejectWith(REJ_NO_FIX);
    if (r.latE6 < -90000000L || r.latE6 > 90000000L ||
        r.lonE6 < -180000000L || r.lonE6 > 180000000L ||
        (r.latE6 == 0 && r.lonE6 == 0)) return rejectWith(REJ_RANGE);
    if (r.sats < GPS_MIN_SATS) return rejectWith(REJ_SATS);
    if (r.hdopX100 == HDOP_UNKNOWN || r.hdopX100 > GPS_MAX_HDOP_X100) return rejectWith(REJ_HDOP);
    if (r.fixType != 1 && r.fixType != 2) return rejectWith(REJ_FIX_DIM);

    // Plausibilidad cinematica. dt se mide desde el ultimo fix ACEPTADO,
    // asi la distancia permitida crece mientras se descartan lecturas
    // y tras un corte largo una posicion lejana pero posible se acepta.
    if (s_.hasFix) {
      float dtS = (float)elapsedMs(nowMs, s_.lastFixMs) / 1000.0f;
      float cosLat = cosf((float)r.latE6 * 1.0e-6f * 0.017453292f);
      float dLatM = (float)(r.latE6 - s_.latE6) * 0.111195f;
      float dLonM = (float)(r.lonE6 - s_.lonE6) * 0.111195f * cosLat;
      float maxM  = GPS_MAX_SPEED_MPS * dtS + GPS_JUMP_SLACK_M;
      if (dLatM * dLatM + dLonM * dLonM > maxM * maxM) return rejectWith(REJ_JUMP);
    }

    s_.hasFix = true;
    s_.fixType = r.fixType;
    s_.latE6 = r.latE6;  s_.lonE6 = r.lonE6;
    s_.lastFixMs = nowMs;
    s_.reject = REJ_NONE;
    if (r.hdopX100 <= GPS_HDOP_HIGH_X100 && r.sats >= GPS_SATS_HIGH) s_.quality = GPSQ_HIGH;
    else if (r.hdopX100 <= GPS_HDOP_MED_X100 && r.sats >= GPS_SATS_MED) s_.quality = GPSQ_MEDIUM;
    else s_.quality = GPSQ_LOW;
  }

  // Llamar seguido desde loop(): detecta GPS mudo (estado seguro).
  void tick(uint32_t nowMs) {
    if (elapsedMs(nowMs, s_.lastReadingMs) > GPS_SILENCE_MS && s_.reject != REJ_SILENT) {
      s_.quality = GPSQ_INVALID;  s_.reject = REJ_SILENT;
      s_.sats = 0;  s_.hdopX100 = HDOP_UNKNOWN;
      s_.altCm = ALT_UNKNOWN;  s_.fixQuality = FIXQ_UNKNOWN;
    }
  }

  uint16_t fixAgeSeconds(uint32_t nowMs) const {
    if (!s_.hasFix) return 0xFFFF;                       // nunca hubo fix
    uint32_t age = elapsedMs(nowMs, s_.lastFixMs) / 1000UL;
    return (age >= 0xFFFFUL) ? 0xFFFF : (uint16_t)age;
  }

  // true si la ultima posicion aceptada es lo bastante reciente para informarla
  bool positionUsable(uint32_t nowMs) const {
    return s_.hasFix && fixAgeSeconds(nowMs) <= FIX_STALE_S;
  }

  const GpsState& state() const { return s_; }

private:
  void rejectWith(uint8_t why) { s_.quality = GPSQ_INVALID; s_.reject = why; }
  GpsState s_;
};

#pragma once
#include <stdint.h>
#include <math.h>
#include "Config.h"

// =====================================================================
// JumpFilter.h - Saltos fisicamente imposibles (filtro en vivo de la unidad).
// Codigo PURO (sin Arduino) -> se prueba en PC.
//
// Por que en la unidad (ESTADO_UNIDAD §2.4): la trama puede venir de un
// collar de otro grupo que no filtra, y el mapa en vivo dibuja lo que publica
// la unidad. Con nuestro collar es redundante (ya filtra) pero inofensivo.
//
// Misma regla que collar/GpsFilter.h (GUIA §3.1, regla 5):
//   distancia permitida = GPS_MAX_SPEED_MPS x dt + GPS_JUMP_SLACK_M
// con dt medido desde el ultimo punto ACEPTADO: mientras se rechazan puntos
// la distancia permitida crece, asi un solo outlier no bloquea el filtro.
// =====================================================================
class JumpFilter {
public:
  // fixTimeMs: hora (millis de la unidad) en que el collar tomo ese fix.
  // Devuelve true si el punto es plausible; en ese caso pasa a ser la referencia.
  bool accept(int32_t latE6, int32_t lonE6, uint32_t fixTimeMs) {
    if (has_) {
      int32_t dtMs = (int32_t)(fixTimeMs - refMs_);   // con signo: soporta la vuelta de millis()
      if (dtMs < 0) dtMs = 0;                          // hora anterior a la referencia: sin margen extra
      float dtS    = (float)dtMs / 1000.0f;
      float cosLat = cosf((float)latE6 * 1.0e-6f * 0.017453292f);
      float dLatM  = (float)(latE6 - refLat_) * 0.111195f;          // 1e-6 grados = 0,111195 m
      float dLonM  = (float)(lonE6 - refLon_) * 0.111195f * cosLat;
      float maxM   = GPS_MAX_SPEED_MPS * dtS + GPS_JUMP_SLACK_M;
      if (dLatM * dLatM + dLonM * dLonM > maxM * maxM) return false;  // rechazado: la referencia no se mueve
    }
    has_ = true;
    refLat_ = latE6;
    refLon_ = lonE6;
    refMs_  = fixTimeMs;
    return true;
  }

  void reset() { has_ = false; }

private:
  bool     has_    = false;
  int32_t  refLat_ = 0, refLon_ = 0;
  uint32_t refMs_  = 0;
};

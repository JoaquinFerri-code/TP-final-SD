#pragma once
#include <stdlib.h>
#include <TinyGPS++.h>
#include "GpsFilter.h"

// Convierte lo que parseo TinyGPS++ en un GpsReading (unica parte que
// conoce la libreria). Si cambias de libreria GPS, solo se toca este archivo.

// Grados x 10^6 a partir de los valores crudos (enteros exactos, sin float).
inline int32_t rawToE6(const RawDegrees& d) {
  int32_t v = (int32_t)d.deg * 1000000L + (int32_t)(d.billionths / 1000UL);
  return d.negative ? -v : v;
}

// Devuelve true si hay una lectura nueva. Importante: isUpdated() se consulta
// ANTES de leer valores, porque rawLat() y value() lo ponen en false.
//
// fixQ: GGA term 6 (calidad del fix); fixDim: GSA term 2 (dimension 1/2/3).
// Se usa TinyGPSCustom porque FixQuality() recien existe en TinyGPSPlus 1.1.0,
// y Wokwi trae una version anterior (1.0.x).
inline bool readGps(TinyGPSPlus& g, TinyGPSCustom& fixQ, TinyGPSCustom& fixDim, GpsReading& out) {
  if (!g.location.isUpdated()) return false;
  out = GpsReading();
  out.hasLocation = g.location.isValid();
  if (out.hasLocation) {
    out.latE6 = rawToE6(g.location.rawLat());
    out.lonE6 = rawToE6(g.location.rawLng());
  }
  if (g.satellites.isValid()) {
    uint32_t n = g.satellites.value();
    out.sats = (n > 255UL) ? 255 : (uint8_t)n;
  }
  if (g.hdop.isValid()) {
    int32_t h = g.hdop.value();                          // HDOP x 100
    out.hdopX100 = (h < 0) ? 0 : (h > 65534L ? 65534 : (uint16_t)h);
  }
  if (g.altitude.isValid()) out.altCm = g.altitude.value();   // centimetros
  if (fixQ.isValid()) {
    int q = atoi(fixQ.value());
    out.fixQuality = (q >= 0 && q <= 9) ? (uint8_t)q : FIXQ_UNKNOWN;
  }
  if (fixDim.isValid()) {
    int dim = atoi(fixDim.value());
    out.fixType = (dim == 2) ? 1 : (dim == 3) ? 2 : 0;
  }
  return true;
}

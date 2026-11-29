#pragma once
#include <stdint.h>
#include "Config.h"

// =====================================================================
// CollarLink.h - Estado del enlace con el collar (lado LoRa de la unidad).
// Codigo PURO (sin Arduino ni radio) -> se prueba en PC.
//   SeqDedupe     descarta telemetrias repetidas (spec Parte I §4.3)
//   LinkMonitor   criterio comun de collar_online (spec Parte I §4.5)
//   LinkSignal    RSSI/SNR que se publican en STATUS (PAUTAS §1.3)
// Todo de tamano fijo.
// =====================================================================

// Descarta una telemetria si su SEQ coincide con alguno de los ultimos 4 VALIDOS.
// Con REINICIO = 1 se limpia el historial antes de mirar (el collar volvio a 0).
class SeqDedupe {
public:
  // true = trama nueva (se usa y se recuerda su SEQ); false = duplicada (se descarta).
  bool accept(uint16_t seq, bool reboot) {
    if (reboot) count_ = 0;
    for (uint8_t i = 0; i < count_; i++) {
      if (seqs_[(uint8_t)((next_ + SEQ_HISTORY_LEN - 1 - i) % SEQ_HISTORY_LEN)] == seq) return false;
    }
    seqs_[next_] = seq;
    next_ = (uint8_t)((next_ + 1) % SEQ_HISTORY_LEN);
    if (count_ < SEQ_HISTORY_LEN) count_++;
    return true;
  }
private:
  uint16_t seqs_[SEQ_HISTORY_LEN] = {0};
  uint8_t  next_ = 0;
  uint8_t  count_ = 0;
};

// collar_online:
//   true al recibir una telemetria o un ACK valido;
//   false si pasan max(2*I + 30 s, 60 s) sin tramas validas.
//   Si no se conoce I: 60 s, o 360 s si el collar avisa MODO_AHORRO.
// La unidad conoce I solo cuando el collar confirma un SET_INTERVAL (ACK OK). Si el
// collar se reinicia vuelve a su intervalo por defecto, asi que I se olvida.
class LinkMonitor {
public:
  void onValidFrame(uint32_t nowMs) { hasRx_ = true; lastRxMs_ = nowMs; }
  void setInterval(uint16_t seconds) { intervalS_ = seconds; }
  void forgetInterval() { intervalS_ = 0; }
  void setPowerSave(bool on) { powerSave_ = on; }

  uint32_t offlineAfterS() const {
    if (intervalS_ == 0) return powerSave_ ? LINK_OFFLINE_SAVE_S : LINK_OFFLINE_MIN_S;
    uint32_t t = 2UL * intervalS_ + LINK_OFFLINE_SLACK_S;
    return t > LINK_OFFLINE_MIN_S ? t : LINK_OFFLINE_MIN_S;
  }
  bool online(uint32_t nowMs) const {
    return hasRx_ && (uint32_t)(nowMs - lastRxMs_) < offlineAfterS() * 1000UL;
  }
  bool hasRx() const { return hasRx_; }
  // Segundos desde la ultima trama valida (0xFFFFFFFF si nunca llego ninguna).
  uint32_t ageS(uint32_t nowMs) const { return hasRx_ ? (uint32_t)(nowMs - lastRxMs_) / 1000UL : 0xFFFFFFFFUL; }
  uint16_t intervalS() const { return intervalS_; }

private:
  bool     hasRx_ = false;
  uint32_t lastRxMs_ = 0;
  uint16_t intervalS_ = 0;   // 0 = desconocido
  bool     powerSave_ = false;
};

// RSSI/SNR del enlace. Con LINK_EMA_SHIFT = 0 publica los del ultimo paquete; con N > 0,
// una media movil exponencial (peso 1/2^N del paquete nuevo). Se guarda x16 para no
// perder decimales en la cuenta entera.
class LinkSignal {
public:
  // emaShift: por defecto el de Config.h (0 = ultimo paquete). Se puede pasar otro
  // valor solo para probar el modo suavizado sin tocar la configuracion.
  explicit LinkSignal(uint8_t emaShift = LINK_EMA_SHIFT) : shift_(emaShift) {}

  void add(int16_t rssiDbm, int16_t snrDb) {
    int32_t r = (int32_t)rssiDbm * 16, s = (int32_t)snrDb * 16;
    if (!has_ || shift_ == 0) { rssiQ4_ = r; snrQ4_ = s; has_ = true; return; }
    rssiQ4_ += (r - rssiQ4_) / (1 << shift_);
    snrQ4_  += (s - snrQ4_)  / (1 << shift_);
  }
  bool has() const { return has_; }
  int8_t rssiDbm() const { return clampI8(roundQ4(rssiQ4_)); }
  int8_t snrDb()   const { return clampI8(roundQ4(snrQ4_)); }

private:
  static int32_t roundQ4(int32_t q) { return q >= 0 ? (q + 8) / 16 : -((-q + 8) / 16); }
  static int8_t clampI8(int32_t v) { return (int8_t)(v < -128 ? -128 : (v > 127 ? 127 : v)); }
  uint8_t shift_;
  bool    has_ = false;
  int32_t rssiQ4_ = 0, snrQ4_ = 0;
};

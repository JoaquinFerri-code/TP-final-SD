#include <Arduino.h>
#include <avr/wdt.h>
#include <TinyGPS++.h>
#include "Config.h"
#include "NmeaRoute.h"
#include "GpsFilter.h"
#include "GpsAdapter.h"
#include "Protocol.h"
#if defined(COLLAR_USE_LORA)
#include "RadioLoRa.h"
RadioLoRa    radio;
#else
#include "RadioSim.h"
RadioSim     radio;
#endif
bool radioReady = false;
uint32_t lastRadioRetryMs = 0;

// Pines (propios de la placa/diagrama, por eso viven aca y no en Config.h)
constexpr uint8_t PIN_BUZZER = 5;
constexpr uint8_t PIN_LED    = 6;
constexpr uint8_t PIN_BAT    = A0;

TinyGPSPlus   gps;
TinyGPSCustom gpsFixQ(gps, "GPGGA", 6);   // campo 6 de GGA: fix quality
TinyGPSCustom gpsFixDim(gps, "GPGSA", 2);  // campo 2 de GSA: dimension 1/2/3
GpsFilter   gpsFilter;

uint8_t txBuf[Proto::MAX_LEN];
uint8_t rxBuf[Proto::MAX_LEN];

uint16_t seq = 0;                       // contador de telemetria (da la vuelta a los 65535)
uint8_t  bootFramesLeft = BOOT_FRAMES;  // tramas con REINICIO=1 (NO depende de seq)
uint16_t reportIntervalS = DEFAULT_REPORT_INTERVAL_S;
uint32_t lastTelemetryMs = 0;
uint32_t lastNmeaStepMs = 0;
uint8_t  routeIdx = 0;

// FIND_ME (buzzer + LED), con auto-apagado local
bool     findMeActive = false;
uint32_t findMeUntilMs = 0;
bool     actuatorsOn = false;

// Idempotencia de comandos
bool    hasLastCmd = false;
uint8_t lastCmdId = 0;
uint8_t lastCmdCode = 0;
uint8_t lastAckResult = Proto::ACK_OK;

// ---------------------------------------------------------------------
// Diagnostico por Serial (solo en modo hex; sin coordenadas: dato sensible)
// ---------------------------------------------------------------------
#ifdef RADIOSIM_HEX_MONITOR
static const __FlashStringHelper* reasonText(uint8_t r) {
  switch (r) {
    case REJ_NONE:   return F("aceptada");
    case REJ_NO_FIX: return F("rechazada: sin posicion");
    case REJ_SATS:   return F("rechazada: pocos satelites");
    case REJ_HDOP:   return F("rechazada: HDOP alto");
    case REJ_JUMP:   return F("rechazada: salto imposible");
    case REJ_RANGE:  return F("rechazada: coordenada invalida");
    case REJ_SILENT: return F("GPS mudo");
    case REJ_FIX_DIM: return F("rechazada: dimension GPS desconocida");
    default:         return F("?");
  }
}
static void logGps() {
  const GpsState& g = gpsFilter.state();
  Serial.print(F("# GPS ")); Serial.print(reasonText(g.reject));
  Serial.print(F(" | sats=")); Serial.print(g.sats);
  Serial.print(F(" hdop=")); Serial.print(g.hdopX100 / 100.0, 2);
  Serial.print(F(" calidad=")); Serial.println(g.quality);
}
#define LOG_GPS() logGps()
#else
#define LOG_GPS() do {} while (0)
#endif

// ---------------------------------------------------------------------
void feedNextSimulatedNmea(uint32_t nowMs) {
  const char* gsa = NMEA_GSA_3D;
  char c;
  while ((c = pgm_read_byte(gsa++)) != '\0') gps.encode(c);

  const char* ptr = (const char*)pgm_read_ptr(&NMEA_ROUTE[routeIdx]);
  while ((c = pgm_read_byte(ptr++)) != '\0') gps.encode(c);
  routeIdx = (routeIdx + 1) % NMEA_ROUTE_LEN;

  GpsReading r;
  if (readGps(gps, gpsFixQ, gpsFixDim, r)) {
    gpsFilter.onReading(r, nowMs);
    LOG_GPS();
  }
}

uint8_t readBatteryPct() {
  return (uint8_t)map(analogRead(PIN_BAT), 0, 1023, 0, 100);
}

void sendTelemetry(bool forceFw) {
  if (!radioReady) return;
  uint32_t now = millis();
  const GpsState& g = gpsFilter.state();
  bool usable = gpsFilter.positionUsable(now);   // posicion vieja => FIX=0 y lat/lon=0

  Proto::TelemetryData d;
  d.seq = seq;
  d.fixType = usable ? g.fixType : 0;
  d.continuousListen = true;                     // el collar siempre escucha (sin ahorro)
  d.powerSave = false;
  d.reboot = (bootFramesLeft > 0);
  d.latE6 = usable ? g.latE6 : 0;
  d.lonE6 = usable ? g.lonE6 : 0;
  d.batPct = readBatteryPct();
  d.fixAgeS = gpsFilter.fixAgeSeconds(now);

  d.includeFw = d.reboot || forceFw;
  d.fwMajor = FW_MAJOR; d.fwMinor = FW_MINOR; d.fwPatch = FW_PATCH;

  d.includeGpsQuality = true;                    // TLV 0x20 comun (sats, hdop)
  d.sats = g.sats;
  d.hdopX100 = g.hdopX100;

  d.includeGpsExt = true;                        // TLV 0x21 propio (fix quality, altitud, nivel/motivo)
  d.fixQuality = g.fixQuality;
  d.altCm = g.altCm;
  d.qflags = Proto::makeQFlags(g.quality, g.reject);

  size_t len = Proto::buildTelemetry(txBuf, COLLAR_DEV_ID, d);
  if (!radio.send(txBuf, len)) return;
  seq++;
  if (bootFramesLeft > 0) bootFramesLeft--;
}

void handleIncomingFrame(const uint8_t* buf, size_t len) {
  Proto::Command cmd;
  if (Proto::parseCommand(buf, len, COLLAR_DEV_ID, cmd) != Proto::RX_OK) return;   // descartar en silencio

  // Idempotencia: misma orden retransmitida => reenviar el ACK, no re-ejecutar
  if (hasLastCmd && cmd.id == lastCmdId) {
    size_t n = Proto::buildAck(txBuf, COLLAR_DEV_ID, cmd.id, lastCmdCode, lastAckResult);
    radio.send(txBuf, n);
    return;
  }

  uint8_t result = Proto::ACK_OK;
  bool triggerTelemetry = false;

  switch (cmd.code) {
    case Proto::CMD_SET_INTERVAL: {
      if (cmd.plen != 2) { result = Proto::ACK_INVALID_PARAM; break; }
      uint16_t v = Proto::getU16(cmd.params);
      if (v < 5 || v > 3600) { result = Proto::ACK_INVALID_PARAM; break; }
      reportIntervalS = v;
      break;
    }
    case Proto::CMD_FIND_ME: {
      if (cmd.plen != 1 || cmd.params[0] > 60) { result = Proto::ACK_INVALID_PARAM; break; }
      uint8_t secs = cmd.params[0];
      findMeActive = (secs > 0);
      findMeUntilMs = millis() + (uint32_t)secs * 1000UL;
      break;
    }
    case Proto::CMD_REQ_TELEMETRY: {
      if (cmd.plen != 0) { result = Proto::ACK_INVALID_PARAM; break; }
      triggerTelemetry = true;
      break;
    }
    default:
      result = Proto::ACK_UNSUPPORTED;           // comando desconocido: siempre se responde
      break;
  }

  hasLastCmd = true; lastCmdId = cmd.id; lastCmdCode = cmd.code; lastAckResult = result;
  size_t n = Proto::buildAck(txBuf, COLLAR_DEV_ID, cmd.id, cmd.code, result);
  radio.send(txBuf, n);

  if (triggerTelemetry) sendTelemetry(true);     // ACK primero, telemetria inmediata despues
}

void updateActuators(uint32_t now) {
  if (findMeActive && (int32_t)(findMeUntilMs - now) <= 0) findMeActive = false;   // auto-apagado
  if (findMeActive && !actuatorsOn) {
    digitalWrite(PIN_LED, HIGH); tone(PIN_BUZZER, 2000); actuatorsOn = true;
  } else if (!findMeActive && actuatorsOn) {
    digitalWrite(PIN_LED, LOW); noTone(PIN_BUZZER); actuatorsOn = false;
  }
}

void setup() {
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED, OUTPUT);
  radioReady = radio.begin();
  lastRadioRetryMs = millis();

  feedNextSimulatedNmea(millis());
  sendTelemetry(true);
  lastTelemetryMs = lastNmeaStepMs = millis();

  wdt_enable(WDTO_4S);                           // recuperacion ante bloqueos
}

void loop() {
  wdt_reset();
  uint32_t now = millis();

  // Si el modulo no respondio al iniciar, reintenta sin bloquear el resto del
  // collar; una falla temporal de SPI/radio no deja el sistema detenido.
  if (!radioReady && (uint32_t)(now - lastRadioRetryMs) >= RADIO_RETRY_MS) {
    lastRadioRetryMs = now;
    radioReady = radio.begin();
  }

  if (now - lastNmeaStepMs >= NMEA_STEP_MS) {    // nueva lectura GPS simulada
    lastNmeaStepMs = now;
    feedNextSimulatedNmea(now);
  }
  gpsFilter.tick(now);                           // detecta GPS mudo (estado seguro)

  if (now - lastTelemetryMs >= (uint32_t)reportIntervalS * 1000UL) {
    lastTelemetryMs = now;
    sendTelemetry(false);
  }

  updateActuators(now);

  size_t n;
  while (radioReady && (n = radio.receive(rxBuf, sizeof(rxBuf))) > 0) handleIncomingFrame(rxBuf, n);
}

// Pruebas en PC del lado LoRa de la unidad (sin placa ni radio).
//   make test-unit      (o el comando g++ del Makefile)
// Los vectores de las tramas son los del acuerdo (spec Parte I §4, DEV_ID 0x0401).
#include <cstdio>
#include <cstring>
#include <vector>
#include "Protocol.h"
#include "BleCodec.h"
#include "CollarLink.h"
#include "LoraCommandQueue.h"

static int fails = 0, checks = 0;
#define CHECK(c, msg) do { checks++; if (!(c)) { fails++; printf("  FALLO: %s\n", msg); } } while (0)

static std::vector<uint8_t> hex(const char* s) {
  std::vector<uint8_t> v; unsigned x; const char* p = s;
  while (*p) { while (*p == ' ') p++; if (!*p) break; sscanf(p, "%2x", &x); v.push_back((uint8_t)x); p += 2; }
  return v;
}

// Arma una telemetria con cuerpo base + TLVs a mano (LEN y CRC calculados).
static std::vector<uint8_t> telemetry(uint16_t dev, const std::vector<uint8_t>& tlvs) {
  std::vector<uint8_t> f = hex("AA 55 01 01 00 00 00 00 05 06 FD EF FD 36 FC 85 2A E8 55 00 02");
  f[5] = (uint8_t)(dev >> 8); f[6] = (uint8_t)dev;
  f.insert(f.end(), tlvs.begin(), tlvs.end());
  f.push_back(0); f.push_back(0);
  f[4] = (uint8_t)f.size();
  Proto::putU16(&f[f.size() - 2], Proto::frameCrc(f.data(), f.size()));
  return f;
}

int main() {
  using namespace Proto;
  const uint16_t DEV = 0x0401;   // el de los vectores del acuerdo

  printf("== 1) Vectores del acuerdo: telemetria y ACK\n");
  { auto v = hex("AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69");
    TelemetryInfo t;
    CHECK(parseTelemetry(v.data(), v.size(), DEV, t) == RX_OK, "telemetria base: valida");
    CHECK(t.seq == 1 && t.fixType == 2 && t.continuousListen && !t.powerSave && !t.reboot, "base: SEQ 1, 3D, escucha continua");
    CHECK(t.latE6 == -34603722 && t.lonE6 == -58381592, "base: lat/lon x10^6 con signo");
    CHECK(t.batPct == 85 && t.fixAgeS == 2, "base: bateria 85, FIX_AGE 2");
    CHECK(!t.hasFw && !t.hasGpsQuality && !t.hasGpsExt, "base: sin TLV (collar de otro grupo)"); }
  { auto v = hex("AA 55 01 01 17 04 01 00 02 04 00 00 00 00 00 00 00 00 54 FF FF C7 DD");
    TelemetryInfo t;
    CHECK(parseTelemetry(v.data(), v.size(), DEV, t) == RX_OK, "telemetria sin fix: valida");
    CHECK(t.seq == 2 && t.fixType == 0 && t.latE6 == 0 && t.batPct == 84 && t.fixAgeS == 0xFFFF,
          "sin fix: SEQ 2, fix 0, lat 0, bat 84, FIX_AGE 0xFFFF"); }
  { auto v = hex("AA 55 01 01 1C 04 01 00 00 16 FD EF FD 36 FC 85 2A E8 64 00 00 01 03 01 00 00 32 6E");
    TelemetryInfo t;
    CHECK(parseTelemetry(v.data(), v.size(), DEV, t) == RX_OK, "telemetria reinicio + FW: valida");
    CHECK(t.seq == 0 && t.reboot && t.fixType == 2 && t.batPct == 100, "reinicio: SEQ 0, REINICIO=1, bat 100");
    CHECK(t.hasFw && t.fwMajor == 1 && t.fwMinor == 0 && t.fwPatch == 0, "reinicio: TLV 0x01 FW 1.0.0"); }
  { auto v = hex("AA 55 01 03 0C 04 01 02 02 00 52 3C");
    AckInfo a;
    CHECK(parseAck(v.data(), v.size(), DEV, a) == RX_OK, "ACK OK de FIND_ME: valido");
    CHECK(a.cmdId == 2 && a.cmdCode == CMD_FIND_ME && a.result == ACK_OK, "ACK: CMD_ID 2, FIND_ME, OK"); }

  printf("== 2) Vectores del acuerdo: comandos que arma la unidad\n");
  { uint8_t f[MAX_LEN], p[2];
    putU16(p, 15);
    size_t n = buildCommand(f, DEV, 1, CMD_SET_INTERVAL, p, 2);
    auto v = hex("AA 55 01 02 0E 04 01 01 01 02 00 0F 11 06");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "SET_INTERVAL 15 s (CMD_ID 1), u16 big-endian");
    p[0] = 10; n = buildCommand(f, DEV, 2, CMD_FIND_ME, p, 1);
    v = hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "FIND_ME 10 s (CMD_ID 2)");
    p[0] = 0; n = buildCommand(f, DEV, 3, CMD_FIND_ME, p, 1);
    v = hex("AA 55 01 02 0D 04 01 03 02 01 00 FC 80");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "FIND_ME 0 s (CMD_ID 3)");
    n = buildCommand(f, DEV, 4, CMD_REQ_TELEMETRY, nullptr, 0);
    v = hex("AA 55 01 02 0C 04 01 04 03 00 6B CC");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "REQUEST_TELEMETRY (CMD_ID 4)"); }

  printf("== 3) Validacion en 7 pasos: lo invalido se descarta\n");
  { auto v = hex("AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69");
    TelemetryInfo t; AckInfo a;
    CHECK(parseTelemetry(v.data(), v.size(), 0x0201, t) == RX_WRONG_DEV, "otro DEV_ID (collar no vinculado) => descartada");
    auto w = v; w[0] = 0xAB;
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_BAD_SYNC, "SYNC mal => descartada");
    w = v; w[2] = 0x02;
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_BAD_VER, "VER 0x02 => descartada");
    CHECK(parseTelemetry(v.data(), v.size() - 1, DEV, t) == RX_BAD_LEN, "trama truncada (LEN != bytes) => descartada");
    w = v; w[12] ^= 0x01;
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_BAD_CRC, "un bit cambiado => CRC malo");
    w = v; w[3] = 0x07; putU16(&w[w.size() - 2], frameCrc(w.data(), w.size()));
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_UNKNOWN_TYPE, "TYPE desconocido => descartada");
    CHECK(parseAck(v.data(), v.size(), DEV, a) == RX_WRONG_TYPE, "telemetria no se toma como ACK");
    auto c = hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E");
    CHECK(parseTelemetry(c.data(), c.size(), DEV, t) == RX_WRONG_TYPE, "un COMANDO (de otra unidad) se ignora");
    CHECK(parseTelemetry(nullptr, 23, DEV, t) == RX_BAD_SYNC, "puntero nulo => descartada"); }
  { auto v = hex("AA 55 01 01 00 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 00");   // 21 bytes: base incompleta
    v[4] = (uint8_t)v.size(); putU16(&v[v.size() - 2], frameCrc(v.data(), v.size()));
    TelemetryInfo t;
    CHECK(parseTelemetry(v.data(), v.size(), DEV, t) == RX_MALFORMED, "telemetria con base de menos de 23 bytes => malformada"); }
  { auto v = hex("AA 55 01 03 0D 04 01 02 02 00 00 00 00");
    putU16(&v[v.size() - 2], frameCrc(v.data(), v.size()));
    AckInfo a;
    CHECK(parseAck(v.data(), v.size(), DEV, a) == RX_MALFORMED, "ACK de 13 bytes => malformado"); }

  printf("== 4) TLVs: se toleran los que faltan o no se conocen\n");
  { auto f = telemetry(DEV, hex("70 02 AA BB 20 03 08 00 6E"));
    TelemetryInfo t;
    CHECK(parseTelemetry(f.data(), f.size(), DEV, t) == RX_OK, "TLV desconocido 0x70: se salta");
    CHECK(t.hasGpsQuality && t.sats == 8 && t.hdopX100 == 110, "y el 0x20 que sigue se lee (8 sats, HDOP 1.10)"); }
  { auto f = telemetry(DEV, hex("20 04 08 00 6E 00"));
    TelemetryInfo t;
    CHECK(parseTelemetry(f.data(), f.size(), DEV, t) == RX_OK && !t.hasGpsQuality,
          "TLV 0x20 con L != 3: se ignora (calidad desconocida), la trama sigue valida"); }
  { auto f = telemetry(DEV, hex("20 05 08 00 6E"));
    TelemetryInfo t;
    CHECK(parseTelemetry(f.data(), f.size(), DEV, t) == RX_MALFORMED, "TLV que se pasa del CRC => malformada"); }
  { auto f = telemetry(DEV, hex("20"));
    TelemetryInfo t;
    CHECK(parseTelemetry(f.data(), f.size(), DEV, t) == RX_MALFORMED, "TLV cortado (sin L) => malformada"); }
  { // Salida real del collar del grupo 2 (test_pc): FW + 0x20 + 0x21, DEV_ID 0x0201
    auto f = hex("AA 55 01 01 29 02 01 00 07 06 FD BC 15 68 FC 91 F8 38 50 00 00 01 03 01 00 00 "
                 "20 03 08 00 6E 21 06 01 00 00 05 DC 03 62 C8");
    TelemetryInfo t;
    CHECK(parseTelemetry(f.data(), f.size(), 0x0201, t) == RX_OK, "telemetria completa de nuestro collar (41 bytes): valida");
    CHECK(t.hasFw && t.hasGpsQuality && t.sats == 8 && t.hdopX100 == 110, "nuestro collar: FW + 0x20 (8 sats, HDOP 1.10)");
    CHECK(t.hasGpsExt && t.fixQuality == 1 && t.altCm == 1500 && t.qflags == 3, "nuestro collar: 0x21 (fix_quality 1, 15 m, qflags 3)"); }
  { // Lo arma el codec del collar => lo lee la unidad
    TelemetryData d; d.seq = 300; d.fixType = 1; d.latE6 = -38005500; d.lonE6 = -57542600; d.batPct = 42;
    d.fixAgeS = 3; d.includeGpsQuality = true; d.sats = 5; d.hdopX100 = 350;
    uint8_t f[MAX_LEN]; size_t n = buildTelemetry(f, 0x0201, d);
    TelemetryInfo t;
    CHECK(parseTelemetry(f, n, 0x0201, t) == RX_OK && t.seq == 300 && t.fixType == 1 && t.latE6 == -38005500
          && t.batPct == 42 && t.sats == 5 && t.hdopX100 == 350 && !t.hasFw, "ida y vuelta buildTelemetry -> parseTelemetry"); }

  printf("== 5) Del collar a BLE\n");
  { // Collar de otro grupo (sin 0x20): se publica con HDOP desconocido
    auto v = hex("AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69");
    TelemetryInfo t; parseTelemetry(v.data(), v.size(), DEV, t);
    ObBle::CollarFix c; c.valid = true; c.latE6 = t.latE6; c.lonE6 = t.lonE6; c.loraFix = t.fixType;
    c.hasQuality = t.hasGpsQuality; c.sats = t.sats; c.hdopX100 = t.hdopX100; c.fixAgeS = t.fixAgeS;
    uint8_t out[ObBle::LOCATION_LEN]; ObBle::buildLocation(c, 0, out);
    CHECK(ObBle::getI32(out) == -346037220 && ObBle::getI32(out + 4) == -583815920, "lat/lon x10^7 little-endian");
    CHECK(out[10] == 3 && ObBle::getU16(out + 8) == 0xFFFF, "fix 3D => 3; sin TLV 0x20 => hdop 0xFFFF"); }

  printf("== 6) SeqDedupe: duplicados y reinicio\n");
  { SeqDedupe d;
    CHECK(d.accept(1, false) && d.accept(2, false) && d.accept(3, false) && d.accept(4, false), "SEQ 1..4 nuevos");
    CHECK(!d.accept(3, false), "SEQ 3 repetido => descartado");
    CHECK(d.accept(5, false), "SEQ 5 nuevo");
    CHECK(d.accept(1, false), "SEQ 1 ya no esta entre los ultimos 4 => se acepta");
    CHECK(!d.accept(5, false), "SEQ 5 sigue recordado");
    CHECK(d.accept(5, true), "REINICIO=1 limpia el historial: SEQ 5 se acepta");
    CHECK(!d.accept(5, false), "y queda recordado de nuevo"); }
  { SeqDedupe d;
    d.accept(65535, false);
    CHECK(d.accept(0, false), "vuelta 65535 -> 0 sin falsos duplicados"); }

  printf("== 7) LinkMonitor: collar_online\n");
  { LinkMonitor m;
    CHECK(!m.online(0) && !m.hasRx() && m.ageS(5000) == 0xFFFFFFFFu, "sin tramas: offline, edad desconocida");
    m.onValidFrame(1000);
    CHECK(m.online(1000) && m.online(60999) && !m.online(61000), "I desconocido: offline a los 60 s");
    CHECK(m.ageS(11000) == 10, "edad en segundos desde la ultima trama");
    m.setInterval(5);
    CHECK(m.offlineAfterS() == 60, "I = 5 s: max(2*5+30, 60) = 60 s");
    m.setInterval(60);
    CHECK(m.offlineAfterS() == 150, "I = 60 s: 2*60+30 = 150 s");
    CHECK(m.online(150999) && !m.online(151000), "I = 60 s: offline a los 150 s");
    m.forgetInterval(); m.setPowerSave(true);
    CHECK(m.offlineAfterS() == 360, "I desconocido + MODO_AHORRO: 360 s");
    m.setPowerSave(false);
    CHECK(m.offlineAfterS() == 60, "I desconocido normal: 60 s"); }
  { LinkMonitor m;
    m.onValidFrame(0xFFFFF000u);
    CHECK(m.online(0x00001000u), "vuelta de millis(): sigue online"); }

  printf("== 8) LinkSignal: RSSI/SNR\n");
  { LinkSignal s;
    CHECK(!s.has(), "sin paquetes: sin dato");
    s.add(-92, 7);
    CHECK(s.has() && s.rssiDbm() == -92 && s.snrDb() == 7, "primer paquete");
    s.add(-100, -5);
    CHECK(s.rssiDbm() == -100 && s.snrDb() == -5, "LINK_EMA_SHIFT 0: valores del ultimo paquete (PAUTAS 1.3)");
    s.add(-150, 200);
    CHECK(s.rssiDbm() == -128 && s.snrDb() == 127, "fuera del rango de int8: se satura"); }

  printf("== 9) LoraCommandQueue: envio, reintentos y ACK\n");
  { LoraCommandQueue q; uint8_t p[1] = {10};
    CHECK(q.add(7, CMD_FIND_ME, p, 1), "encola FIND_ME");
    auto e = q.poll(0, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.loraId == 7 && e.entry.sends == 1, "ESCUCHA_CONTINUA=1: se manda enseguida");
    CHECK(q.poll(999, true).type == LoraCommandQueue::NONE, "antes de 1 s no reintenta");
    CHECK(q.poll(1000, true).type == LoraCommandQueue::SEND, "reintento 1 a 1 s");
    CHECK(q.poll(2000, true).type == LoraCommandQueue::SEND, "reintento 2 a 2 s");
    e = q.poll(3000, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.sends == CMD_MAX_SENDS, "reintento 3 (4 envios en total, mismo CMD_ID)");
    CHECK(q.poll(3999, true).type == LoraCommandQueue::NONE, "espera 1 s el ACK del ultimo envio");
    e = q.poll(4000, true);
    CHECK(e.type == LoraCommandQueue::TIMEOUT && e.entry.loraId == 7, "sin ACK => sin respuesta (BLE 3)");
    CHECK(q.count() == 0, "y sale de la cola"); }
  { LoraCommandQueue q; uint8_t p[2]; putU16(p, 15);
    q.add(9, CMD_SET_INTERVAL, p, 2); q.poll(0, true);
    LoraCommandQueue::Entry e;
    CHECK(!q.onAck(9, CMD_FIND_ME, e), "ACK con otro CMD_CODE no coincide");
    CHECK(!q.onAck(8, CMD_SET_INTERVAL, e), "ACK con otro CMD_ID no coincide");
    CHECK(q.onAck(9, CMD_SET_INTERVAL, e) && e.plen == 2 && getU16(e.params) == 15, "ACK coincide: devuelve el comando (I = 15)");
    CHECK(q.count() == 0 && q.poll(5000, true).type == LoraCommandQueue::NONE, "ya no se reintenta");
    CHECK(!q.onAck(9, CMD_SET_INTERVAL, e), "ACK repetido por un reintento: se ignora"); }
  { LoraCommandQueue q;
    q.add(4, CMD_REQ_TELEMETRY, nullptr, 0);
    CHECK(q.poll(0, false).type == LoraCommandQueue::NONE, "ESCUCHA_CONTINUA=0: espera la telemetria");
    q.onTelemetry(10000);
    auto e = q.poll(10050, false);
    CHECK(e.type == LoraCommandQueue::SEND, "se manda dentro de los 100 ms tras la telemetria");
    CHECK(q.poll(10060, false).type == LoraCommandQueue::NONE, "una sola vez por ventana");
    q.onTelemetry(15000);
    CHECK(q.poll(15101, false).type == LoraCommandQueue::NONE, "pasados 100 ms la ventana se cierra");
    q.onTelemetry(20000);
    e = q.poll(20000, false);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.sends == 2, "reintento en la siguiente telemetria"); }
  { LoraCommandQueue q; uint8_t p[1] = {0};
    for (uint8_t i = 0; i < LoraCommandQueue::LEN; i++) q.add(i, CMD_FIND_ME, p, 1);
    CHECK(!q.add(99, CMD_FIND_ME, p, 1), "cola llena (CMD_QUEUE_LEN + 1) => no se agrega");
    uint8_t big[3] = {0};
    LoraCommandQueue r;
    CHECK(!r.add(1, CMD_FIND_ME, big, 3), "parametros de mas de 2 bytes => no se agrega"); }
  { LoraCommandQueue q;
    q.add(5, CMD_REQ_TELEMETRY, nullptr, 0);
    CHECK(q.poll(0, false).type == LoraCommandQueue::NONE, "esperando ventana");
    q.giveUpAll(500);
    CHECK(q.poll(500, false).type == LoraCommandQueue::TIMEOUT && q.count() == 0, "collar offline: se da por perdido (cola acotada)"); }

  printf("== 10) Collar actual (feat/collar)\n");
  { // ACK tal como lo arma el collar (Proto::buildAck), tambien el idempotente con el codigo original
    LoraCommandQueue q; uint8_t p[1] = {10};
    q.add(5, CMD_FIND_ME, p, 1); q.poll(0, true);
    uint8_t f[MAX_LEN]; size_t n = buildAck(f, 0x0201, 5, CMD_FIND_ME, ACK_OK);
    AckInfo a; LoraCommandQueue::Entry e;
    CHECK(parseAck(f, n, 0x0201, a) == RX_OK && q.onAck(a.cmdId, a.cmdCode, e), "ACK del collar: se lee y empareja con su comando");
    CHECK(!q.onAck(a.cmdId, a.cmdCode, e), "el mismo ACK otra vez (idempotente, reintento): se ignora"); }
  { // Fix 2D desde GSA (FLAGS fix = 1) con 4 satelites: se publica como 2D
    TelemetryData d; d.seq = 9; d.fixType = 1; d.latE6 = -38005400; d.lonE6 = -57542600; d.batPct = 80; d.fixAgeS = 0;
    d.includeGpsQuality = true; d.sats = 4; d.hdopX100 = 180;
    d.includeGpsExt = true; d.fixQuality = 1; d.altCm = 1500; d.qflags = makeQFlags(1, 0);
    uint8_t f[MAX_LEN]; size_t n = buildTelemetry(f, 0x0201, d);
    TelemetryInfo t; CHECK(parseTelemetry(f, n, 0x0201, t) == RX_OK && t.fixType == 1, "telemetria con fix 2D: valida");
    ObBle::CollarFix c; c.valid = true; c.latE6 = t.latE6; c.lonE6 = t.lonE6; c.loraFix = t.fixType;
    c.hasQuality = t.hasGpsQuality; c.sats = t.sats; c.hdopX100 = t.hdopX100; c.fixAgeS = t.fixAgeS;
    uint8_t out[ObBle::LOCATION_LEN]; ObBle::buildLocation(c, 0, out);
    CHECK(out[10] == 2 && ObBle::getI32(out) != 0, "fix 2D del collar => fix BLE 2, con posicion"); }
  { // qflags con motivo 7 (REJ_FIX_DIM, GSA sin dimension valida)
    TelemetryData d; d.seq = 10; d.includeGpsExt = true; d.qflags = makeQFlags(0, 7);
    uint8_t f[MAX_LEN]; size_t n = buildTelemetry(f, 0x0201, d);
    TelemetryInfo t;
    CHECK(parseTelemetry(f, n, 0x0201, t) == RX_OK && t.hasGpsExt && ((t.qflags >> 2) & 0x07) == 7,
          "qflags con motivo de rechazo 7: se lee sin error"); }

  printf("== 11) Un comando en vuelo a la vez (el collar recuerda solo el ultimo CMD_ID)\n");
  { LoraCommandQueue q; uint8_t p[1] = {10};
    q.add(5, CMD_FIND_ME, p, 1);
    q.add(6, CMD_REQ_TELEMETRY, nullptr, 0);
    auto e = q.poll(0, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.loraId == 5, "sale primero el mas viejo (id 5)");
    CHECK(q.poll(10, true).type == LoraCommandQueue::NONE, "el id 6 espera: el 5 sigue en vuelo");
    e = q.poll(1000, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.loraId == 5 && e.entry.sends == 2, "reintento del 5, no del 6");
    LoraCommandQueue::Entry done;
    CHECK(q.onAck(5, CMD_FIND_ME, done), "llega el ACK del 5");
    e = q.poll(1010, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.loraId == 6, "recien ahora sale el 6"); }
  { LoraCommandQueue q;
    q.add(1, CMD_REQ_TELEMETRY, nullptr, 0);
    q.add(2, CMD_REQ_TELEMETRY, nullptr, 0);
    for (uint32_t t = 0; t <= 3000; t += 1000) q.poll(t, true);   // 4 envios del 1
    auto e = q.poll(4000, true);
    CHECK(e.type == LoraCommandQueue::TIMEOUT && e.entry.loraId == 1, "el 1 vence sin respuesta");
    e = q.poll(4000, true);
    CHECK(e.type == LoraCommandQueue::SEND && e.entry.loraId == 2, "y despues sale el 2"); }
  { LoraCommandQueue q; uint8_t p[1] = {10};
    q.add(5, CMD_FIND_ME, p, 1);
    q.add(6, CMD_REQ_TELEMETRY, nullptr, 0);
    q.onTelemetry(0);
    auto a = q.poll(10, false), b = q.poll(20, false);
    CHECK(a.type == LoraCommandQueue::SEND && a.entry.loraId == 5 && b.type == LoraCommandQueue::SEND && b.entry.loraId == 6,
          "ESCUCHA_CONTINUA=0: los dos en la misma ventana, en orden");
    CHECK(q.poll(30, false).type == LoraCommandQueue::NONE, "y nada mas en esa ventana"); }

  printf("== 12) Ampliacion\n");
  // -- Conexion del collar
  { LinkMonitor m;                                                            // B1
    m.onValidFrame(0); m.onValidFrame(50000);
    CHECK(m.online(109999) && !m.online(110000), "cada trama renueva el plazo: online hasta 50 s + 60 s"); }
  { LinkMonitor m; m.onValidFrame(0);                                         // B2
    m.setInterval(60);
    CHECK(m.offlineAfterS() == 150, "I = 60 s conocido: 150 s");
    m.forgetInterval();
    CHECK(m.offlineAfterS() == 60, "reinicio del collar: se olvida I y vuelve a 60 s"); }
  { auto v = hex("AA 55 01 03 0C 04 01 02 02 00 52 3C");                    // B3
    AckInfo a;
    CHECK(parseAck(v.data(), v.size(), 0x0201, a) == RX_WRONG_DEV, "ACK de un collar no vinculado => descartado"); }
  { LoraCommandQueue q; uint8_t p[1] = {10};                                 // B4
    q.add(5, CMD_FIND_ME, p, 1); q.add(6, CMD_REQ_TELEMETRY, nullptr, 0);
    q.poll(0, true);                                                          // el 5 en vuelo, el 6 esperando
    q.giveUpAll(100);
    auto a = q.poll(100, true), b = q.poll(100, true);
    CHECK(a.type == LoraCommandQueue::TIMEOUT && b.type == LoraCommandQueue::TIMEOUT && a.entry.loraId != b.entry.loraId,
          "collar offline con escucha continua: el en vuelo y el que espera terminan sin respuesta");
    CHECK(q.count() == 0 && q.poll(200, true).type == LoraCommandQueue::NONE, "y la cola queda vacia"); }
  // -- Recepcion y validacion de campos
  { TelemetryData d; d.seq = 20; d.fixType = 2; d.reboot = true; d.latE6 = -38005500; d.lonE6 = -57542600; d.batPct = 70; d.fixAgeS = 1;
    uint8_t f[MAX_LEN]; size_t n = buildTelemetry(f, DEV, d);                // B5
    f[9] |= 0xE0; putU16(&f[n - 2], frameCrc(f, n));                          // bits 5-7 (reservados) en 1
    TelemetryInfo t;
    CHECK(parseTelemetry(f, n, DEV, t) == RX_OK, "FLAGS con bits reservados en 1 => se tolera (extensiones de otros grupos)");
    CHECK(t.fixType == 2 && t.continuousListen && !t.powerSave && t.reboot, "y FIX, ESCUCHA_CONTINUA, MODO_AHORRO y REINICIO se leen bien"); }
  { TelemetryData d; d.seq = 21; d.continuousListen = false; d.powerSave = true;   // B6
    uint8_t f[MAX_LEN]; size_t n = buildTelemetry(f, DEV, d);
    TelemetryInfo t;
    CHECK(parseTelemetry(f, n, DEV, t) == RX_OK && t.powerSave && !t.continuousListen && t.fixType == 0,
          "MODO_AHORRO = 1 y ESCUCHA_CONTINUA = 0 se leen"); }
  { auto v = hex("AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69");
    TelemetryInfo t;
    auto w = v; w.push_back(0x00);                                            // B7
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_BAD_LEN, "un byte de mas despues del CRC => descartada");
    w = v; w[4] = 0xFF;                                                       // B8
    CHECK(parseTelemetry(w.data(), w.size(), DEV, t) == RX_BAD_LEN, "LEN 255 en una trama de 23 bytes => descartada");
    std::vector<uint8_t> big(255, 0xAA); big[1] = 0x55; big[2] = 0x01; big[4] = 0xFF;
    CHECK(parseTelemetry(big.data(), big.size(), DEV, t) == RX_BAD_LEN, "trama de 255 bytes (mas que MAX_LEN) => descartada"); }
  // -- Evaluacion: la telemetria completa del collar hasta LOCATION
  { auto f = hex("AA 55 01 01 29 02 01 00 07 06 FD BC 15 68 FC 91 F8 38 50 00 00 01 03 01 00 00 "   // B9
                 "20 03 08 00 6E 21 06 01 00 00 05 DC 03 62 C8");
    TelemetryInfo t; parseTelemetry(f.data(), f.size(), 0x0201, t);
    ObBle::CollarFix c; c.valid = true; c.latE6 = t.latE6; c.lonE6 = t.lonE6; c.loraFix = t.fixType;
    c.hasQuality = t.hasGpsQuality; c.sats = t.sats; c.hdopX100 = t.hdopX100; c.fixAgeS = t.fixAgeS;
    uint8_t out[ObBle::LOCATION_LEN]; ObBle::buildLocation(c, 0, out);
    CHECK(ObBle::getI32(out) == t.latE6 * 10 && ObBle::getI32(out + 4) == t.lonE6 * 10, "nuestro collar => lat/lon x10^7");
    CHECK(ObBle::getU16(out + 8) == 110 && out[10] == 3 && out[11] == 0 && ObBle::getU32(out + 12) == 0,
          "nuestro collar => hdop 110, fix 3D, reservado 0, ts 0"); }
  // -- Comandos: cadena BLE -> LoRa -> BLE con las funciones puras
  //    (repite la conversion de parametros de handleCommand del sketch; la prueba real es A17)
  { auto b = hex("07 00 01 0A 00");                                          // B10
    ObBle::Command c; uint8_t f[MAX_LEN], p[2];
    bool ok = ObBle::parseCommand(b.data(), b.size(), c);
    uint8_t code = ObBle::opcodeToLora(c.opcode);
    CHECK(ok && code == CMD_FIND_ME && ObBle::argValid(c.opcode, c.arg), "COMMAND find_me 10 => FIND_ME valido");
    p[0] = (uint8_t)c.arg;
    size_t n = buildCommand(f, DEV, 2, code, p, 1);
    auto v = hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "=> trama FIND_ME 10 del acuerdo, byte a byte"); }
  { auto b = hex("01 00 02 0F 00");                                          // B11
    ObBle::Command c; uint8_t f[MAX_LEN], p[2];
    ObBle::parseCommand(b.data(), b.size(), c);
    uint8_t code = ObBle::opcodeToLora(c.opcode);
    putU16(p, c.arg);                                                         // little-endian (BLE) -> big-endian (LoRa)
    CHECK(code == CMD_SET_INTERVAL && p[0] == 0x00 && p[1] == 0x0F, "set_interval 15: arg 0F 00 (BLE) => 00 0F (LoRa)");
    size_t n = buildCommand(f, DEV, 1, code, p, 2);
    auto v = hex("AA 55 01 02 0E 04 01 01 01 02 00 0F 11 06");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "=> trama SET_INTERVAL 15 del acuerdo, byte a byte"); }
  { const uint8_t lora[4] = { ACK_OK, ACK_UNSUPPORTED, ACK_INVALID_PARAM, ACK_FAILED };   // B12
    const char* ble[4]    = { "07 00 00", "07 00 02", "07 00 02", "07 00 03" };
    bool all = true;
    for (int i = 0; i < 4; i++) {
      uint8_t f[MAX_LEN]; size_t n = buildAck(f, DEV, 2, CMD_FIND_ME, lora[i]);
      AckInfo a; uint8_t out[ObBle::ACK_LEN];
      all = all && parseAck(f, n, DEV, a) == RX_OK;
      ObBle::buildAck(7, ObBle::loraResultToBle(a.result), out);
      auto v = hex(ble[i]);
      all = all && memcmp(out, v.data(), ObBle::ACK_LEN) == 0;
    }
    CHECK(all, "ACK del collar OK/UNSUPPORTED/INVALID_PARAM/FAILED => COMMAND_ACK 00/02/02/03"); }
  { LoraCommandQueue q; q.add(4, CMD_REQ_TELEMETRY, nullptr, 0);           // B13
    auto e = q.poll(0, true);
    uint8_t f[MAX_LEN]; size_t n = buildCommand(f, DEV, e.entry.loraId, e.entry.code, e.entry.params, e.entry.plen);
    auto v = hex("AA 55 01 02 0C 04 01 04 03 00 6B CC");
    CHECK(n == v.size() && memcmp(f, v.data(), n) == 0, "REQUEST_TELEMETRY sacado de la cola => trama del acuerdo"); }
  // -- Duplicados
  { TelemetryData d; d.seq = 7; d.fixType = 2; d.latE6 = -38005500; d.lonE6 = -57542600; d.batPct = 70; d.fixAgeS = 0;   // B14
    uint8_t f1[MAX_LEN], f2[MAX_LEN];
    size_t n1 = buildTelemetry(f1, DEV, d);
    d.latE6 += 100; d.batPct = 69;
    size_t n2 = buildTelemetry(f2, DEV, d);
    TelemetryInfo t1, t2; SeqDedupe dd;
    CHECK(parseTelemetry(f1, n1, DEV, t1) == RX_OK && parseTelemetry(f2, n2, DEV, t2) == RX_OK, "dos tramas validas con SEQ 7");
    CHECK(dd.accept(t1.seq, t1.reboot) && !dd.accept(t2.seq, t2.reboot), "mismo SEQ con otro contenido => descartada (solo cuenta el SEQ)"); }
  { SeqDedupe dd;                                                             // B15
    CHECK(dd.accept(0, true) && dd.accept(0, true),
          "REINICIO=1 repetida => se acepta las dos veces (spec Parte I, Reglas 3, al pie de la letra)"); }
  // -- RSSI/SNR en modo suavizado
  { LinkSignal s(1);                                                          // B16
    s.add(-90, 5); s.add(-100, 5);
    CHECK(s.rssiDbm() == -95, "EMA 1/2: -90 y -100 => -95"); }
  { LinkSignal s(2);                                                          // B17
    s.add(-60, 0); s.add(-100, 0);
    CHECK(s.rssiDbm() == -70, "EMA 1/4: -60 y -100 => -70 (un cuarto del camino)");
    for (int i = 0; i < 40; i++) s.add(-100, 0);
    CHECK(s.rssiDbm() == -100, "EMA 1/4: con la misma senal converge a -100"); }
  { LinkSignal s(1);                                                          // B18
    s.add(-91, 3); s.add(-92, 4);
    CHECK(s.rssiDbm() == -92 && s.snrDb() == 4, "redondeo simetrico: -91,5 => -92 y 3,5 => 4"); }
  { LinkSignal s;
    s.add(-90, 5); s.add(-100, -3);
    CHECK(s.rssiDbm() == -100 && s.snrDb() == -3, "sin argumento usa LINK_EMA_SHIFT de Config.h (0: ultimo paquete)"); }

  printf("\n%d verificaciones, %d fallas\n", checks, fails);
  return fails ? 1 : 0;
}

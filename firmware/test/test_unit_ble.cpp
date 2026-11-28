// Pruebas en PC de la logica BLE de la unidad (sin placa, sin NimBLE).
//   make test-unit      (o el comando g++ del Makefile)
// Los vectores son los oficiales de Ovenbird:
//   https://iotplatform.ovenbirdconsulting.com.ar/descargas/ble-test-vectors.json
#include <cstdio>
#include <cstring>
#include <vector>
#include <string>
#include "BleCodec.h"
#include "CommandTracker.h"
#include "Protocol.h"
using namespace ObBle;

static int fails = 0, checks = 0;
#define CHECK(c, msg) do { checks++; if (!(c)) { fails++; printf("  FALLO: %s\n", msg); } } while (0)

static std::vector<uint8_t> hex(const char* s) {
  std::vector<uint8_t> v; unsigned x; const char* p = s;
  while (*p) { while (*p == ' ') p++; if (!*p) break; sscanf(p, "%2x", &x); v.push_back((uint8_t)x); p += 2; }
  return v;
}
static bool eq(const uint8_t* a, size_t n, const std::vector<uint8_t>& v) { return n == v.size() && memcmp(a, v.data(), n) == 0; }

// Una telemetria "buena" de nuestro collar, para variar de a un campo.
static CollarFix goodFix() {
  CollarFix c;
  c.valid = true; c.latE6 = -38005500; c.lonE6 = -57542600; c.loraFix = 2;
  c.hasQuality = true; c.sats = 8; c.hdopX100 = 120; c.fixAgeS = 0;
  return c;
}

int main() {
  uint8_t out[16];

  printf("== 1) Vectores oficiales del perfil BLE v1\n");
  { auto v = hex("28 d2 58 e9 30 b2 b3 dd 78 00 03 00 e0 b5 2f 67");   // location-valid
    buildLocation(goodFix(), 1731180000u, out);
    CHECK(eq(out, LOCATION_LEN, v), "location-valid: armado");
    CHECK(getI32(&v[0]) == -380055000 && getI32(&v[4]) == -575426000, "location-valid: lat/lon e7");
    CHECK(getU16(&v[8]) == 120 && v[10] == 3 && v[11] == 0 && getU32(&v[12]) == 1731180000u,
          "location-valid: hdop 1.2, fix 3, ts"); }
  { auto v = hex("00 00 00 00 00 00 00 00 ff ff 00 00 00 00 00 00");   // location-no-fix
    CollarFix none;
    buildLocation(none, 0, out);
    CHECK(eq(out, LOCATION_LEN, v), "location-no-fix: armado (todavia no hay telemetria)"); }
  { auto v = hex("57 a4 07 01 29 00 03 00");                              // status-normal
    Status s; s.batteryPct = 87; s.rssiDbm = -92; s.snrDb = 7; s.collarOnline = true; s.seq = 41; s.ageS = 3;
    buildStatus(s, out);
    CHECK(eq(out, STATUS_LEN, v), "status-normal: armado");
    CHECK((int8_t)v[1] == -92 && (int8_t)v[2] == 7 && (v[3] & 1) == 1, "status-normal: rssi, snr, online"); }
  { auto v = hex("ff 88 fb 00 ff ff ff ff");                              // status-extreme
    Status s; s.batteryPct = BATTERY_UNKNOWN; s.rssiDbm = -120; s.snrDb = -5; s.collarOnline = false;
    s.seq = 65535; s.ageS = 65535;
    buildStatus(s, out);
    CHECK(eq(out, STATUS_LEN, v), "status-extreme: armado"); }
  { auto v = hex("07 00 01 0a 00");                                       // command-find-me
    Command c;
    CHECK(parseCommand(v.data(), v.size(), c), "command-find-me: se acepta");
    CHECK(c.cmdId == 7 && c.opcode == OP_FIND_ME && c.arg == 10, "command-find-me: cmd_id 7, opcode 1, arg 10"); }
  { auto v = hex("07 00 00");                                             // command-ack-ok
    buildAck(7, RES_OK, out);
    CHECK(eq(out, ACK_LEN, v), "command-ack-ok: armado"); }

  printf("== 2) LOCATION: conversiones de LoRa a BLE\n");
  { CollarFix c = goodFix(); c.loraFix = 1;
    buildLocation(c, 0, out); CHECK(out[10] == 2, "FIX LoRa 1 (2D) => fix BLE 2");
    c.loraFix = 2; buildLocation(c, 0, out); CHECK(out[10] == 3, "FIX LoRa 2 (3D) => fix BLE 3");
    c.loraFix = 0; buildLocation(c, 0, out);
    CHECK(out[10] == 0 && getI32(out) == 0 && getI32(out + 4) == 0, "FIX LoRa 0 => fix 0 y lat/lon en 0");
    c.loraFix = 3; buildLocation(c, 0, out); CHECK(out[10] == 0, "FIX LoRa invalido (3) => fix 0"); }
  { CollarFix c = goodFix(); c.latE6 = 90000000; c.lonE6 = -180000000;
    buildLocation(c, 0, out);
    CHECK(getI32(out) == 900000000 && getI32(out + 4) == -1800000000, "e6 -> e7 en los extremos sin desbordar"); }
  { CollarFix c = goodFix();
    buildLocation(c, 0, out); CHECK(getU32(out + 12) == 0, "ts desconocido => 0");
    c.loraFix = 0; buildLocation(c, 1731180000u, out); CHECK(getU32(out + 12) == 0, "sin fix => ts 0"); }

  printf("== 3) LOCATION: filtro en vivo de la variante\n");
  { CollarFix c = goodFix(); c.hasQuality = false; c.sats = 0; c.hdopX100 = 999;
    buildLocation(c, 0, out);
    CHECK(out[10] == 3 && getU16(out + 8) == HDOP_UNKNOWN && getI32(out) != 0,
          "collar sin TLV 0x20 (otro grupo): se publica con hdop 0xFFFF, sin filtrar"); }
  { CollarFix c = goodFix(); c.hdopX100 = 500;
    buildLocation(c, 0, out); CHECK(out[10] == 3, "HDOP 5.00 (limite) => se publica");
    c.hdopX100 = 501; buildLocation(c, 0, out);
    CHECK(out[10] == 0 && getI32(out) == 0, "HDOP 5.01 => fix 0 y lat/lon en 0");
    CHECK(getU16(out + 8) == 501, "lectura rechazada conserva su HDOP (explica el rechazo)"); }
  { CollarFix c = goodFix(); c.sats = 4;
    buildLocation(c, 0, out); CHECK(out[10] == 3, "4 satelites => se publica");
    c.sats = 3; buildLocation(c, 0, out); CHECK(out[10] == 0, "3 satelites => fix 0"); }
  { CollarFix c = goodFix(); c.hdopX100 = HDOP_UNKNOWN;
    buildLocation(c, 0, out); CHECK(out[10] == 0, "TLV 0x20 con HDOP desconocido => fix 0"); }
  { CollarFix c = goodFix(); c.fixAgeS = 30;
    buildLocation(c, 0, out); CHECK(out[10] == 3, "fix de 30 s => se publica");
    c.fixAgeS = 31; buildLocation(c, 0, out); CHECK(out[10] == 0, "fix de 31 s (viejo) => fix 0");
    c.fixAgeS = 0xFFFF; buildLocation(c, 0, out); CHECK(out[10] == 0, "FIX_AGE 0xFFFF (nunca hubo) => fix 0"); }
  { CollarFix c = goodFix(); c.latE6 = 0; c.lonE6 = 0;
    buildLocation(c, 0, out); CHECK(out[10] == 0, "posicion (0,0) => fix 0");
    c = goodFix(); c.latE6 = 90000001; buildLocation(c, 0, out); CHECK(out[10] == 0, "latitud fuera de rango => fix 0");
    c = goodFix(); c.lonE6 = -180000001; buildLocation(c, 0, out); CHECK(out[10] == 0, "longitud fuera de rango => fix 0"); }

  printf("== 4) STATUS\n");
  { Status s; buildStatus(s, out);
    CHECK(out[0] == 255 && out[3] == 0 && getU16(out + 6) == 0xFFFF, "estado inicial: bateria 255, offline, age 65535"); }
  { Status s; s.ageS = 70000; buildStatus(s, out); CHECK(getU16(out + 6) == 0xFFFF, "age_s satura en 65535");
    s.ageS = 65534; buildStatus(s, out); CHECK(getU16(out + 6) == 65534, "age_s 65534 sin saturar"); }
  { Status s; s.seq = 65535; s.seq++; buildStatus(s, out); CHECK(getU16(out + 4) == 0, "seq da la vuelta (mod 65536)"); }

  printf("== 5) COMMAND: entrada no confiable y traducciones\n");
  { Command c; auto v = hex("07 00 01 0a 00");
    CHECK(!parseCommand(v.data(), 4, c), "COMMAND de 4 bytes => se descarta");
    auto w = hex("07 00 01 0a 00 00");
    CHECK(!parseCommand(w.data(), w.size(), c), "COMMAND de 6 bytes => se descarta");
    CHECK(!parseCommand(nullptr, 5, c), "COMMAND nulo => se descarta"); }
  { CHECK(opcodeToLora(OP_FIND_ME) == Proto::CMD_FIND_ME, "opcode 1 (find_me) => LoRa 0x02");
    CHECK(opcodeToLora(OP_SET_INTERVAL) == Proto::CMD_SET_INTERVAL, "opcode 2 (set_interval) => LoRa 0x01");
    CHECK(opcodeToLora(0) == LORA_CMD_NONE && opcodeToLora(3) == LORA_CMD_NONE, "opcode desconocido => sin equivalente"); }
  { CHECK(loraResultToBle(Proto::ACK_OK) == RES_OK, "LoRa OK => 0");
    CHECK(loraResultToBle(Proto::ACK_UNSUPPORTED) == RES_UNSUPPORTED, "LoRa UNSUPPORTED => 2");
    CHECK(loraResultToBle(Proto::ACK_INVALID_PARAM) == RES_UNSUPPORTED, "LoRa INVALID_PARAM => 2 (a acordar)");
    CHECK(loraResultToBle(Proto::ACK_FAILED) == RES_NO_RESPONSE, "LoRa FAILED => 3 (a acordar)"); }
  { CHECK(!argValid(OP_SET_INTERVAL, 4) && argValid(OP_SET_INTERVAL, 5), "set_interval: minimo 5");
    CHECK(argValid(OP_SET_INTERVAL, 3600) && !argValid(OP_SET_INTERVAL, 3601), "set_interval: maximo 3600");
    CHECK(argValid(OP_FIND_ME, 0) && argValid(OP_FIND_ME, 60) && !argValid(OP_FIND_ME, 61), "find_me: 0..60");
    CHECK(!argValid(9, 10), "opcode desconocido => arg invalido"); }

  printf("== 6) CommandTracker: idempotencia por cmd_id\n");
  { CommandTracker t; uint8_t r = 0, lora = 0, lora2 = 0;
    CHECK(t.begin(7, r, lora) == CommandTracker::NEW, "cmd_id 7 nuevo => se ejecuta");
    CHECK(t.begin(7, r, lora2) == CommandTracker::IN_PROGRESS, "cmd_id 7 repetido en curso => se ignora");
    uint16_t back = 0;
    CHECK(t.findByLoraId(lora, back) && back == 7, "el CMD_ID de LoRa lleva de vuelta al cmd_id 7");
    t.finish(7, RES_OK);
    CHECK(t.pendingCount() == 0, "al terminar deja de estar en curso");
    r = 99;
    CHECK(t.begin(7, r, lora2) == CommandTracker::ALREADY_DONE && r == RES_OK,
          "cmd_id 7 ya resuelto => mismo ACK, sin volver a ejecutar"); }
  { CommandTracker t; uint8_t r, l;
    for (uint16_t i = 1; i <= CommandTracker::PENDING_LEN; i++) t.begin(i, r, l);
    CHECK(t.begin(100, r, l) == CommandTracker::FULL, "sin lugar => FULL (ocupado)"); }
  { CommandTracker t; uint8_t r, l;
    for (uint16_t i = 1; i <= 5; i++) { t.begin(i, r, l); t.finish(i, RES_OK); }
    CHECK(t.begin(1, r, l) == CommandTracker::NEW, "solo recuerda los ultimos 4: el 1 ya se olvido");
    CHECK(t.begin(5, r, l) == CommandTracker::ALREADY_DONE, "el 5 sigue recordado"); }
  { CommandTracker t; uint8_t r, a = 0, b = 0;
    t.begin(1, r, a); t.begin(2, r, b);
    CHECK(a != b, "cada comando en curso recibe un CMD_ID de LoRa distinto"); }

  printf("== 7) Nombre de advertising\n");
  { uint8_t uid[UID_LEN] = {0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6}; char name[8];
    deviceName(uid, name);
    CHECK(std::string(name) == "OB-E5F6", "UID A1B2C3D4E5F6 => OB-E5F6"); }

  printf("\n%d verificaciones, %d fallas\n", checks, fails);
  return fails ? 1 : 0;
}

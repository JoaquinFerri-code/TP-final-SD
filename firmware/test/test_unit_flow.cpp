// Pruebas en PC del FLUJO de la unidad: tramas del collar -> UnitCore -> lo que
// se publica por BLE, y cuando se notifica (BleNotifier). Sin placa ni NimBLE.
//   make test-unit      (o el comando g++ del Makefile)
// El parseo de la telemetria ya esta probado en test_unit_radio.cpp (§1, §3, §4).
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include "UnitCore.h"
#include "BleNotifier.h"

static int fails = 0, checks = 0;
#define CHECK(c, msg) do { checks++; if (!(c)) { fails++; printf("  FALLO: %s\n", msg); } } while (0)

// Guarda todo lo que la logica le manda al exterior.
struct FakePorts : UnitPorts {
  std::vector<std::vector<uint8_t>> radio, locations, statuses;
  std::vector<std::string> fw, logs;
  std::vector<std::pair<uint16_t, uint8_t>> acks;
  bool radioOk = true;

  bool sendRadio(const uint8_t* f, size_t n) override { radio.emplace_back(f, f + n); return radioOk; }
  void setLocation(const uint8_t b[ObBle::LOCATION_LEN]) override { locations.emplace_back(b, b + ObBle::LOCATION_LEN); }
  void setStatus(const uint8_t b[ObBle::STATUS_LEN]) override { statuses.emplace_back(b, b + ObBle::STATUS_LEN); }
  void setFwVersion(const char* t) override { fw.emplace_back(t); }
  void sendAck(uint16_t id, uint8_t r) override { acks.emplace_back(id, r); }
  void log(const char* line) override { logs.emplace_back(line); }

  const std::vector<uint8_t>& lastLocation() const { return locations.back(); }
  const std::vector<uint8_t>& lastStatus() const { return statuses.back(); }
  bool logged(const char* part) const {
    for (const auto& l : logs) if (l.find(part) != std::string::npos) return true;
    return false;
  }
};

static const uint16_t DEV = LINKED_COLLAR_DEV_ID;
static const RxInfo SIM;                       // RadioSim: sin RSSI/SNR

static RxInfo rf(int16_t rssi, int16_t snr) { RxInfo i; i.valid = true; i.rssiDbm = rssi; i.snrDb = snr; return i; }

// Telemetria "buena" de nuestro collar, para variar de a un campo.
static Proto::TelemetryData good(uint16_t seq) {
  Proto::TelemetryData d;
  d.seq = seq; d.fixType = 2; d.latE6 = -38005500; d.lonE6 = -57542600; d.batPct = 80; d.fixAgeS = 0;
  d.includeGpsQuality = true; d.sats = 8; d.hdopX100 = 120;
  return d;
}

// Arma la trama y se la pasa a la unidad.
static void feed(UnitCore& u, const Proto::TelemetryData& d, uint32_t now, const RxInfo& info = SIM) {
  uint8_t f[Proto::MAX_LEN]; size_t n = Proto::buildTelemetry(f, DEV, d);
  u.onFrame(f, n, info, now);
}

int main() {
  printf("== A) Evaluar campos de la telemetria\n");
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A6
    CHECK(p.lastStatus()[0] == 255, "antes de la 1a telemetria: bateria desconocida (255)");
    Proto::TelemetryData d = good(1); d.batPct = 100; feed(u, d, 1000);
    CHECK(p.lastStatus()[0] == 100, "bateria 100 => se publica 100");
    d = good(2); d.batPct = 101; feed(u, d, 2000);
    CHECK(p.lastStatus()[0] == 255, "bateria 101 (fuera de rango) => 255");
    d = good(3); d.batPct = 254; feed(u, d, 3000);
    CHECK(p.lastStatus()[0] == 255, "bateria 254 (fuera de rango) => 255");
    d = good(4); d.batPct = 0; feed(u, d, 4000);
    CHECK(p.lastStatus()[0] == 0, "bateria 0 => se publica 0"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A7
    Proto::TelemetryData d = good(0); d.reboot = true; d.includeFw = true;    // FW 1.0.0 = default
    feed(u, d, 1000);
    CHECK(p.fw.empty(), "TLV 0x01 igual al default (1.0.0) => FW_VERSION no se toca");
    d = good(1); d.includeFw = true; d.fwMajor = 1; d.fwMinor = 2; d.fwPatch = 3;
    feed(u, d, 2000);
    CHECK(p.fw.size() == 1 && p.fw[0] == "1.2.3", "TLV 0x01 distinto => FW_VERSION \"1.2.3\"");
    d = good(2); d.includeFw = true; d.fwMajor = 1; d.fwMinor = 2; d.fwPatch = 3;
    feed(u, d, 3000);
    CHECK(p.fw.size() == 1, "el mismo TLV otra vez => no se vuelve a escribir");
    feed(u, good(3), 4000);
    CHECK(p.fw.size() == 1 && u.state().fw[1] == 2, "telemetria sin TLV 0x01 => la version se preserva"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A8
    const int32_t D1850 = 16637, D50 = 450;                                    // ~1,85 km y ~50 m en latitud (x10^6)
    feed(u, good(1), 0);
    CHECK(p.lastLocation()[10] == 3, "primer punto => fix 3");
    Proto::TelemetryData d = good(2); d.latE6 += D1850; feed(u, d, 10000);
    CHECK(p.lastLocation()[10] == 0 && ObBle::getI32(p.lastLocation().data()) == 0,
          "1,85 km en 10 s => LOCATION con fix 0 y lat/lon en 0");
    CHECK(p.logged("salto imposible"), "y el diagnostico lo dice");
    d = good(3); d.latE6 += D50; feed(u, d, 20000);
    CHECK(p.lastLocation()[10] == 3 && ObBle::getI32(p.lastLocation().data()) == d.latE6 * 10,
          "el punto siguiente, coherente con el ultimo aceptado => se publica"); }

  printf("== B) Mensajes BLE: cuando se notifica\n");
  { BleNotifier n; n.onConnect();                                             // A13
    n.markLocation();
    CHECK(n.next(1000) == BleNotifier::LOCATION, "LOCATION nuevo => se notifica");
    n.markLocation(); n.markLocation();
    CHECK(n.next(1500) == BleNotifier::NONE, "dos LOCATION en menos de 1 s => esperan");
    CHECK(n.next(2000) == BleNotifier::LOCATION, "al cumplirse 1 s => una sola notificacion");
    CHECK(n.next(3500) == BleNotifier::NONE, "y no queda otra pendiente (no se acumulan)"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);
    feed(u, good(1), 100); Proto::TelemetryData d = good(2); d.latE6 += 100; feed(u, d, 200);
    CHECK(ObBle::getI32(p.lastLocation().data()) == d.latE6 * 10,
          "el valor que queda para notificar es el ultimo (el anterior se pisa)"); }
  { BleNotifier n; n.onConnect();                                             // A14
    n.markStatus(); n.markLocation();
    CHECK(n.next(5000) == BleNotifier::LOCATION, "LOCATION y STATUS pendientes => primero LOCATION");
    CHECK(n.next(5500) == BleNotifier::NONE, "STATUS espera el limite de 1 s");
    CHECK(n.next(6000) == BleNotifier::STATUS, "y sale al segundo siguiente"); }
  { BleNotifier n; n.onConnect();                                             // A15
    n.markLocation(); n.next(1000);
    CHECK(n.canNotifyAck(), "un ACK se notifica aunque recien se haya notificado LOCATION (sin limite)");
    n.onDisconnect();
    CHECK(!n.canNotifyAck(), "sin celular conectado no se notifica el ACK"); }
  { FakePorts p; UnitCore u(p);                                               // A16
    u.begin(0, 1);
    CHECK(p.statuses.size() == 1 && ObBle::getU16(&p.lastStatus()[4]) == 1, "STATUS inicial: seq 1");
    feed(u, good(1), 1000);                                                   // publica por telemetria (ya online)
    u.tickLink(1000);                                                         // sin cambio de online: no publica
    u.tickLink(6000);                                                         // periodico (5 s)
    u.tickLink(70000);                                                        // pasa a offline (60 s sin tramas)
    bool grows = true;
    for (size_t i = 0; i < p.statuses.size(); i++) grows = grows && ObBle::getU16(&p.statuses[i][4]) == i + 1;
    CHECK(p.statuses.size() == 4 && grows, "STATUS.seq crece de a 1 en cada publicacion (inicial, telemetria, periodico, offline)");
    CHECK((p.statuses[1][3] & 1) == 1 && (p.statuses[2][3] & 1) == 1 && (p.lastStatus()[3] & 1) == 0,
          "y el bit collar_online sigue al enlace"); }

  printf("== C) Descarte de duplicados en el flujo\n");
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A23
    feed(u, good(5), 0);
    size_t locs = p.locations.size(), stats = p.statuses.size();
    feed(u, good(5), 50000);
    CHECK(p.locations.size() == locs && p.statuses.size() == stats, "telemetria repetida => no se republica LOCATION ni STATUS");
    CHECK(p.logged("telemetria duplicada seq 5"), "y el diagnostico lo dice");
    CHECK(u.link().online(100000), "pero renueva collar_online: a los 100 s sigue online (sin ella, offline a los 60 s)"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A24
    uint8_t f[Proto::MAX_LEN]; size_t n = Proto::buildTelemetry(f, DEV, good(9));
    f[12] ^= 0x01;                                                            // CRC malo
    size_t locs = p.locations.size();
    u.onFrame(f, n, SIM, 1000);
    CHECK(p.locations.size() == locs && p.logged("telemetria descartada (motivo 4)"), "trama con CRC malo => descartada");
    CHECK(!u.link().hasRx(), "y no cuenta como enlace");
    feed(u, good(9), 2000);
    CHECK(p.locations.size() == locs + 1, "la buena con el mismo SEQ => se acepta (la corrupta no entro al historial)"); }

  printf("== D) RSSI y SNR en el flujo\n");
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A25
    uint8_t f[Proto::MAX_LEN]; size_t n = Proto::buildAck(f, DEV, 200, Proto::CMD_FIND_ME, Proto::ACK_OK);
    u.onFrame(f, n, rf(-80, 6), 1000);                                        // ACK que no espera nadie: igual es trama valida
    u.tickLink(1000);
    CHECK((int8_t)p.lastStatus()[1] == -80 && (int8_t)p.lastStatus()[2] == 6, "el RSSI/SNR de un ACK se publica en STATUS");
    CHECK((p.lastStatus()[3] & 1) == 1, "y el ACK tambien pone el collar online"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);                                // A26
    feed(u, good(1), 1000, rf(-70, 9));
    CHECK((int8_t)p.lastStatus()[1] == -70 && (int8_t)p.lastStatus()[2] == 9, "telemetria por LoRa => RSSI -70, SNR 9");
    feed(u, good(2), 2000, SIM);
    CHECK((int8_t)p.lastStatus()[1] == -70 && (int8_t)p.lastStatus()[2] == 9,
          "telemetria sin medicion (RadioSim) => se mantiene el ultimo valor medido");
    feed(u, good(3), 3000, rf(-95, -4));
    CHECK((int8_t)p.lastStatus()[1] == -95 && (int8_t)p.lastStatus()[2] == -4, "nueva medicion => ultimo paquete (LINK_EMA_SHIFT 0)"); }
  { FakePorts p; UnitCore u(p); u.begin(0, 1);
    uint8_t f[Proto::MAX_LEN]; size_t n = Proto::buildTelemetry(f, 0x0999, good(1));
    u.onFrame(f, n, rf(-40, 10), 1000);
    CHECK(!u.signal().has() && p.logs.empty(), "trama de otro collar => no toca RSSI/SNR y no se registra"); }

  printf("\n%d verificaciones, %d fallas\n", checks, fails);
  return fails ? 1 : 0;
}

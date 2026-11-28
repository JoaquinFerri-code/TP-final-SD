#include <cstdio>
#include <vector>
#include <string>
#include <TinyGPS++.h>
#include "Config.h"
#include "NmeaRoute.h"
#include "GpsFilter.h"
#include "GpsAdapter.h"
#include "Protocol.h"
using namespace Proto;

static int fails = 0, checks = 0;
#define CHECK(c, msg) do { checks++; if (!(c)) { fails++; printf("  FALLO: %s\n", msg); } } while (0)

static std::vector<uint8_t> hex(const char* s) {
  std::vector<uint8_t> v; unsigned x; const char* p = s;
  while (*p) { while (*p == ' ') p++; if (!*p) break; sscanf(p, "%2x", &x); v.push_back((uint8_t)x); p += 2; }
  return v;
}
static bool eq(const uint8_t* a, size_t n, const std::vector<uint8_t>& v) { return n == v.size() && memcmp(a, v.data(), n) == 0; }
static std::string hs(const uint8_t* a, size_t n) { std::string s; char b[4]; for (size_t i=0;i<n;i++){ snprintf(b,4,"%02X ",a[i]); s+=b;} return s; }

int main() {
  uint8_t out[64];

  printf("== 1) Vectores del acuerdo (DEV_ID 0x0401)\n");
  { // vector 1: telemetria base, fix 3D, escucha continua, bat 85, fix_age 2
    auto v = hex("AA 55 01 01 17 04 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 CD 69");
    TelemetryData d; d.seq=1; d.fixType=2; d.latE6=getI32(&v[10]); d.lonE6=getI32(&v[14]); d.batPct=85; d.fixAgeS=2;
    size_t n = buildTelemetry(out, 0x0401, d);
    CHECK(eq(out,n,v), "vector telemetria base"); }
  { auto v = hex("AA 55 01 01 17 04 01 00 02 04 00 00 00 00 00 00 00 00 54 FF FF C7 DD");
    TelemetryData d; d.seq=2; d.fixType=0; d.batPct=84; d.fixAgeS=0xFFFF;
    size_t n = buildTelemetry(out, 0x0401, d);
    CHECK(eq(out,n,v), "vector telemetria sin fix"); }
  { auto v = hex("AA 55 01 01 1C 04 01 00 00 16 FD EF FD 36 FC 85 2A E8 64 00 00 01 03 01 00 00 32 6E");
    TelemetryData d; d.seq=0; d.fixType=2; d.reboot=true; d.latE6=getI32(&v[10]); d.lonE6=getI32(&v[14]);
    d.batPct=100; d.fixAgeS=0; d.includeFw=true;
    size_t n = buildTelemetry(out, 0x0401, d);
    CHECK(eq(out,n,v), "vector telemetria reinicio + FW 1.0.0"); }
  { size_t n = buildAck(out, 0x0401, 2, CMD_FIND_ME, ACK_OK);
    CHECK(eq(out,n,hex("AA 55 01 03 0C 04 01 02 02 00 52 3C")), "vector ACK FIND_ME"); }
  { uint8_t p[2]={0x00,0x0F}; size_t n = buildCommand(out,0x0401,1,CMD_SET_INTERVAL,p,2);
    CHECK(eq(out,n,hex("AA 55 01 02 0E 04 01 01 01 02 00 0F 11 06")), "vector SET_INTERVAL 15"); }
  { uint8_t p[1]={10}; size_t n = buildCommand(out,0x0401,2,CMD_FIND_ME,p,1);
    CHECK(eq(out,n,hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E")), "vector FIND_ME 10"); }
  { size_t n = buildCommand(out,0x0401,4,CMD_REQ_TELEMETRY,nullptr,0);
    CHECK(eq(out,n,hex("AA 55 01 02 0C 04 01 04 03 00 6B CC")), "vector REQUEST_TELEMETRY"); }
  CHECK(crc16((const uint8_t*)"123456789",9)==0x29B1, "CRC test vector 123456789");

  printf("== 2) parseCommand: validacion en orden y casos invalidos\n");
  { Command c; auto v = hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E");
    CHECK(parseCommand(v.data(),v.size(),0x0401,c)==RX_OK && c.code==2 && c.params[0]==10, "comando valido");
    CHECK(parseCommand(v.data(),v.size(),0x0201,c)==RX_WRONG_DEV, "otro DEV_ID se ignora");
    auto b = v; b[11]^=1; CHECK(parseCommand(b.data(),b.size(),0x0401,c)==RX_BAD_CRC, "CRC corrupto");
    b = v; b[2]=2; CHECK(parseCommand(b.data(),b.size(),0x0401,c)==RX_BAD_VER, "VER distinta");
    b = v; b[0]=0; CHECK(parseCommand(b.data(),b.size(),0x0401,c)==RX_BAD_SYNC, "SYNC malo");
    CHECK(parseCommand(v.data(),v.size()-1,0x0401,c)==RX_BAD_LEN, "trama truncada (LEN != bytes)");
    auto t = hex("AA 55 01 03 0C 04 01 02 02 00 52 3C");
    CHECK(parseCommand(t.data(),t.size(),0x0401,c)==RX_NOT_COMMAND, "un ACK no es comando");
    // TYPE desconocido con CRC valido
    uint8_t m[12]={0xAA,0x55,1,0x09,12,0x04,0x01,0,0,0,0,0}; putU16(&m[10],frameCrc(m,12));
    CHECK(parseCommand(m,12,0x0401,c)==RX_UNKNOWN_TYPE, "TYPE desconocido");
    // PLEN inconsistente con LEN, CRC valido
    uint8_t q[12]={0xAA,0x55,1,0x02,12,0x04,0x01,1,1,5,0,0}; putU16(&q[10],frameCrc(q,12));
    CHECK(parseCommand(q,12,0x0401,c)==RX_MALFORMED, "PLEN inconsistente"); }

  printf("== 3) FrameAssembler: resincronizacion\n");
  { FrameAssembler a; uint8_t o[64]; uint32_t t=0;
    auto c1 = hex("AA 55 01 02 0D 04 01 02 02 01 0A 2B 7E");
    auto c2 = hex("AA 55 01 02 0C 04 01 04 03 00 6B CC");
    // basura + falso sync "AA 55 28" (LEN=40) + dos tramas reales pegadas
    std::vector<uint8_t> s = {0x11,0x22,0xAA,0x55,0x01,0x02,0x28,0x00};
    s.insert(s.end(),c1.begin(),c1.end()); s.insert(s.end(),c2.begin(),c2.end());
    // relleno para completar los 40 bytes del falso frame
    while (s.size() < 8+40) s.push_back(0x00);
    for (auto b: s) a.push(b,t++);
    int got=0; size_t n; std::string order;
    while ((n=a.pop(o,64))>0) { got++; order += (o[8]==2?'F':'R'); }
    CHECK(got==2 && order=="FR", "con falso sync recupera las 2 tramas reales en orden");
    // trama a medias + silencio + trama completa
    FrameAssembler b2; t=1000;
    for (size_t i=0;i<6;i++) b2.push(c1[i],t++);
    t += 500;  // silencio > RX_GAP_MS
    for (auto x: c2) b2.push(x,t++);
    n=b2.pop(o,64); CHECK(n==c2.size() && memcmp(o,c2.data(),n)==0, "descarta trama truncada tras silencio");
    // flujo de basura larga no desborda
    FrameAssembler g; for (int i=0;i<1000;i++) g.push((uint8_t)(i*7),i); CHECK(g.pop(o,64)==0, "basura larga no emite tramas"); }

  printf("== 4) Ruta NMEA con TinyGPS++ real + GpsFilter\n");
  {
    TinyGPSPlus gps; TinyGPSCustom gpsFixQ(gps, "GPGGA", 6); TinyGPSCustom gpsFixDim(gps, "GPGSA", 2); GpsFilter f;
    struct Exp { bool acc; uint8_t reason; };
    Exp exp[5] = { {true,REJ_NONE}, {true,REJ_NONE}, {false,REJ_SATS}, {false,REJ_JUMP}, {true,REJ_NONE} };
    uint32_t now = 0;
    for (int i=0;i<5;i++) {
      const char* gsa=NMEA_GSA_3D; while (*gsa) gps.encode(*gsa++);
      const char* p = NMEA_ROUTE[i]; while (*p) gps.encode(*p++);
      GpsReading r; bool upd = readGps(gps, gpsFixQ, gpsFixDim, r);
      CHECK(upd, "TinyGPS++ acepto la sentencia (checksum OK)");
      f.onReading(r, now);
      const GpsState& s = f.state();
      printf("  L%d t=%2us lat=%d lon=%d sats=%u hdop=%u alt=%dcm fixQ=%u -> %s reason=%u q=%u\n", i, now/1000,
             r.latE6, r.lonE6, r.sats, r.hdopX100, r.altCm, r.fixQuality, s.reject==REJ_NONE?"ACEPTA":"RECHAZA", s.reject, s.quality);
      CHECK((s.reject==REJ_NONE)==exp[i].acc && s.reject==exp[i].reason, "decision esperada del filtro");
      if (i==0) { CHECK(r.latE6==-38005400 && r.lonE6==-57542600, "lat/lon exactos (S/W negativos)");
                  CHECK(r.sats==8 && r.hdopX100==110 && r.altCm==1500 && r.fixQuality==1 && r.fixType==2, "sats/hdop/alt/fixQuality y dimension 3D");
                  CHECK(s.quality==GPSQ_HIGH, "L0 calidad alta"); }
      if (i==1) CHECK(s.quality==GPSQ_HIGH, "L1 calidad alta");
      if (i==2 || i==3) { CHECK(s.hasFix && s.latE6==-38005433 && s.lonE6==-57542633, "rechazada => conserva la ultima posicion buena (L1)");
                          CHECK(f.fixAgeSeconds(now)==(uint16_t)((now-5000)/1000), "fix_age crece mientras se rechaza"); }
      now += 5000;
    }
    // Silencio y estado seguro
    GpsFilter g; GpsReading r; r.hasLocation=true; r.latE6=-38005400; r.lonE6=-57542600; r.sats=8; r.hdopX100=110; r.fixType=2;
    g.onReading(r, 1000);
    CHECK(g.positionUsable(1000+29000), "posicion usable a 29 s");
    CHECK(!g.positionUsable(1000+31000), "posicion vieja (>30 s) => se informa FIX=0");
    g.tick(1000+14000); CHECK(g.state().reject==REJ_NONE, "14 s sin lecturas: todavia no es mudo");
    g.tick(1000+16000); CHECK(g.state().reject==REJ_SILENT && g.state().quality==GPSQ_INVALID && g.state().hdopX100==HDOP_UNKNOWN, "GPS mudo => invalida y HDOP desconocido 0xFFFF");
    CHECK(g.fixAgeSeconds(1000+16000)==16, "fix_age sigue contando la edad real");
    // reaparece el GPS
    g.onReading(r, 1000+20000); CHECK(g.state().reject==REJ_NONE, "al volver el GPS se recupera");
    // rangos
    GpsFilter h; GpsReading z; z.hasLocation=true; z.sats=8; z.hdopX100=100; z.latE6=0; z.lonE6=0;
    h.onReading(z,0); CHECK(h.state().reject==REJ_RANGE, "(0,0) rechazado");
    z.latE6=91000000; z.lonE6=1; h.onReading(z,0); CHECK(h.state().reject==REJ_RANGE, "lat > 90 rechazada");
    GpsReading nh; nh.hasLocation=true; nh.latE6=100; nh.lonE6=100; nh.sats=8; h.onReading(nh,0); CHECK(h.state().reject==REJ_HDOP, "HDOP desconocido => rechazada");
    // salto aceptable tras corte largo: 2 km a los 200 s = 10 m/s
    GpsFilter j; GpsReading a1; a1.hasLocation=true; a1.latE6=-38005400; a1.lonE6=-57542600; a1.sats=8; a1.hdopX100=100; a1.fixType=2;
    j.onReading(a1,0); GpsReading a2=a1; a2.latE6 -= 18000; // ~2 km
    j.onReading(a2,200000); CHECK(j.state().reject==REJ_NONE, "tras 200 s un desplazamiento de 2 km (10 m/s) es plausible");
    GpsFilter k; k.onReading(a1,0); k.onReading(a2,5000); CHECK(k.state().reject==REJ_JUMP, "el mismo desplazamiento en 5 s es imposible");
  }

  printf("== 5) Tiempos: desfase hacia atras y wrap-around de millis()\n");
  { CHECK(elapsedMs(999,1000)==0, "un now 1 ms anterior se trata como 0 transcurrido");
    CHECK(elapsedMs(0x00000010UL,0xFFFFFFF0UL)==32, "wrap-around real de millis conserva el tiempo transcurrido");
    GpsFilter f; GpsReading r; r.hasLocation=true; r.latE6=-38005400; r.lonE6=-57542600; r.sats=8; r.hdopX100=110; r.fixType=2;
    f.onReading(r,1000);
    f.tick(999); CHECK(f.state().reject==REJ_NONE, "tick ligeramente anterior no marca GPS mudo");
    CHECK(f.fixAgeSeconds(999)==0, "edad con now ligeramente anterior se mantiene en cero");
    GpsReading far=r; far.latE6-=1000; // ~111 m: con dt=0 debe seguir siendo salto
    f.onReading(far,999); CHECK(f.state().reject==REJ_JUMP, "tiempo anterior no abre artificialmente el limite de velocidad");
    GpsFilter ages; ages.onReading(r,0);
    CHECK(ages.fixAgeSeconds(65534UL*1000UL)==0xFFFE, "FIX_AGE conserva 65534 s antes del marcador reservado");
    CHECK(ages.fixAgeSeconds(65535UL*1000UL)==0xFFFF, "FIX_AGE usa 0xFFFF desde 65535 s como dice el protocolo");
    GpsFilter w; w.onReading(r,0xFFFFFFF0UL);
    w.tick(0x00000010UL); CHECK(w.state().reject==REJ_NONE, "wrap-around real no marca GPS mudo");
    CHECK(w.fixAgeSeconds(0x00000010UL)==0, "edad de fix correcta tras wrap-around"); }

  printf("== 6) Dimension FIX informada por GSA\n");
  { GpsReading r; r.hasLocation=true; r.latE6=-38005400; r.lonE6=-57542600; r.sats=8; r.hdopX100=110; r.fixType=1;
    GpsFilter f; f.onReading(r,1000);
    CHECK(f.state().reject==REJ_NONE && f.state().fixType==1, "FIX 2D de GSA se conserva como 2D (no se infiere por satelites)");
    r.fixType=0; GpsFilter unknown; unknown.onReading(r,1000);
    CHECK(unknown.state().reject==REJ_FIX_DIM, "dimension GSA ausente/invalida no se anuncia como 3D"); }

  printf("== 7) Telemetria completa de la variante (TLV 0x20 + 0x21)\n");
  { TelemetryData d; d.seq=7; d.fixType=2; d.latE6=-38005400; d.lonE6=-57542600; d.batPct=80; d.fixAgeS=0;
    d.includeFw=true; d.fwMajor=1; d.includeGpsQuality=true; d.sats=8; d.hdopX100=110;
    d.includeGpsExt=true; d.fixQuality=1; d.altCm=1500; d.qflags=makeQFlags(GPSQ_HIGH,REJ_NONE);
    size_t n = buildTelemetry(out,0x0201,d);
    printf("  LEN=%zu: %s\n", n, hs(out,n).c_str());
    CHECK(n==41 && out[4]==41, "largo 41 (23+5+5+8) <= 64");
    CHECK(out[26]==0x20 && out[27]==3 && out[28]==8 && getU16(&out[29])==110, "TLV 0x20 con L=3 (acuerdo)");
    CHECK(out[31]==0x21 && out[32]==6 && out[33]==1 && getI32(&out[34])==1500 && out[38]==3, "TLV 0x21 L=6");
    CHECK(frameCrc(out,n)==getU16(&out[n-2]), "CRC valido");
    // un receptor ajeno que salta TLV desconocidos llega a CRC sin problemas
    size_t i=21; bool ok=true; while (i < n-2) { size_t L=out[i+1]; i += 2+L; if (i>n-2) ok=false; } CHECK(ok && i==n-2, "los TLV recorren exactamente hasta el CRC");
    d.includeFw=false; d.includeGpsExt=false; n=buildTelemetry(out,0x0201,d);
    CHECK(n==28, "solo TLV 0x20 => 28 bytes");
    // rechazo por salto: qflags
    CHECK(makeQFlags(GPSQ_INVALID,REJ_JUMP)==(REJ_JUMP<<2), "qflags motivo en bits 2-4"); }

  printf("\n%d verificaciones, %d fallos\n", checks, fails);
  return fails ? 1 : 0;
}

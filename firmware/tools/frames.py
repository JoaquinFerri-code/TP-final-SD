#!/usr/bin/env python3
"""
frames.py - Herramienta para verificar el collar SIN hardware.

  Generar un comando con CRC (para pegar en el Serial Monitor de Wokwi):
      python3 tools/frames.py cmd --dev 0x0201 --id 1 set_interval 15
      python3 tools/frames.py cmd --dev 0x0201 --id 2 find_me 10
      python3 tools/frames.py cmd --dev 0x0201 --id 3 request_telemetry
      python3 tools/frames.py cmd --dev 0x0201 --id 4 raw 0x7F        # comando desconocido

  Decodificar y validar lo que imprime el collar (copiar/pegar la salida del monitor):
      python3 tools/frames.py decode salida.txt
      cat salida.txt | python3 tools/frames.py decode

Solo usa la biblioteca estandar. Implementa el MISMO orden de validacion del acuerdo v1.
"""
import sys, argparse, re

LEVEL = {0: "invalida", 1: "baja", 2: "media", 3: "alta"}
REASON = {0: "-", 1: "sin posicion", 2: "pocos satelites", 3: "HDOP alto",
          4: "salto imposible", 5: "coordenada invalida", 6: "GPS mudo"}
RESULT = {0: "OK", 1: "UNSUPPORTED", 2: "INVALID_PARAM", 3: "FAILED"}
CMDNAME = {1: "SET_INTERVAL", 2: "FIND_ME", 3: "REQUEST_TELEMETRY"}
FIXQ = {0: "invalido", 1: "GPS", 2: "DGPS/SBAS", 3: "PPS", 4: "RTK", 5: "RTK flotante"}

def crc16(data: bytes) -> int:
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc

def with_crc(body: bytes) -> bytes:       # body = frame sin los 2 bytes de CRC
    return body + crc16(body[2:]).to_bytes(2, "big")

def build_cmd(dev, cmd_id, code, params=b"") -> bytes:
    ln = 12 + len(params)
    body = bytes([0xAA, 0x55, 0x01, 0x02, ln]) + dev.to_bytes(2, "big") + bytes([cmd_id, code, len(params)]) + params
    return with_crc(body)

def parse_hex(line: str):
    toks = re.findall(r"[0-9A-Fa-f]{2}", line)
    return bytes(int(t, 16) for t in toks) if toks else None

def validate(f: bytes):
    """Devuelve (ok, motivo). Orden estricto del acuerdo (paso 1..4 + estructura)."""
    if len(f) < 2 or f[0] != 0xAA or f[1] != 0x55: return False, "SYNC invalido"
    if len(f) < 3 or f[2] != 0x01: return False, "VER != 0x01"
    if len(f) < 5 or f[4] != len(f) or not (12 <= f[4] <= 64): return False, f"LEN invalido (campo={f[4] if len(f)>4 else '?'}, bytes={len(f)})"
    if crc16(f[2:-2]) != int.from_bytes(f[-2:], "big"): return False, "CRC invalido"
    if f[3] not in (1, 2, 3): return False, f"TYPE desconocido 0x{f[3]:02X}"
    return True, ""

def decode_tlvs(f: bytes, i: int, end: int):
    out = []
    while i < end:
        if i + 2 > end: out.append("TLV truncado"); break
        t, l = f[i], f[i + 1]
        if i + 2 + l > end: out.append(f"TLV 0x{t:02X} excede la trama"); break
        v = f[i + 2:i + 2 + l]
        if t == 0x01 and l == 3: out.append(f"FW_VERSION {v[0]}.{v[1]}.{v[2]}")
        elif t == 0x20 and l == 3:
            h = int.from_bytes(v[1:3], "big")
            out.append(f"GPS_QUALITY sats={v[0]} hdop={'?' if h == 0xFFFF else h/100:}")
        elif t == 0x21 and l == 6:
            alt = int.from_bytes(v[1:5], "big", signed=True)
            q = v[5]
            out.append(f"GPS_EXT fixQuality={FIXQ.get(v[0], v[0])} alt={'?' if alt == 0x7FFFFFFF else f'{alt/100:.2f} m'} "
                       f"nivel={LEVEL[q & 3]} motivo={REASON.get((q >> 2) & 7, '?')}")
        else: out.append(f"TLV 0x{t:02X} (L={l}, ignorado)")
        i += 2 + l
    return out

class Stream:
    def __init__(self): self.last_seq = {}
    def check_seq(self, dev, seq, reboot):
        if reboot: self.last_seq[dev] = seq; return ""
        prev = self.last_seq.get(dev); self.last_seq[dev] = seq
        if prev is None: return ""
        d = (seq - prev) & 0xFFFF
        if d == 0: return "  !! SEQ repetido"
        if d != 1: return f"  !! SALTO de SEQ: esperado {(prev+1)&0xFFFF}, llego {seq} ({d-1} perdida/s)"
        return ""

def describe(f: bytes, st: Stream) -> str:
    ty, dev = f[3], int.from_bytes(f[5:7], "big")
    if ty == 1:
        seq = int.from_bytes(f[7:9], "big"); fl = f[9]
        lat = int.from_bytes(f[10:14], "big", signed=True); lon = int.from_bytes(f[14:18], "big", signed=True)
        bat = "?" if f[18] == 0xFF else f"{f[18]}%"
        age = int.from_bytes(f[19:21], "big")
        fix = {0: "SIN FIX", 1: "2D", 2: "3D"}.get(fl & 3, "?")
        s = (f"TELEMETRIA dev=0x{dev:04X} seq={seq} fix={fix} escucha={'continua' if fl&4 else 'ventana'} "
             f"ahorro={bool(fl&8)} reinicio={bool(fl&16)}\n"
             f"    lat={lat/1e6:.6f} lon={lon/1e6:.6f} bat={bat} fix_age={'nunca' if age==0xFFFF else str(age)+' s'}")
        for t in decode_tlvs(f, 21, len(f) - 2): s += "\n    + " + t
        if (fl & 3) == 0 and (lat or lon): s += "\n  !! FIX=0 pero lat/lon != 0 (el acuerdo exige 0)"
        if (fl & 3) != 0 and lat == 0 and lon == 0: s += "\n  !! FIX!=0 con (0,0): incoherente"
        return s + st.check_seq(dev, seq, bool(fl & 16))
    if ty == 3:
        return f"ACK dev=0x{dev:04X} cmd_id={f[7]} {CMDNAME.get(f[8], hex(f[8]))} -> {RESULT.get(f[9], hex(f[9]))}"
    return f"COMANDO dev=0x{dev:04X} cmd_id={f[7]} {CMDNAME.get(f[8], hex(f[8]))} params={f[10:10+f[9]].hex(' ')}"

def cmd_decode(args):
    st = Stream(); n = bad = 0
    for line in (open(args.file) if args.file else sys.stdin):
        line = line.rstrip("\n")
        if line.lstrip().startswith("#"): print("  " + line.strip()); continue   # log del collar
        f = parse_hex(line)
        if not f: continue
        n += 1
        ok, why = validate(f)
        if not ok: bad += 1; print(f"[{n}] INVALIDA: {why}\n    {f.hex(' ').upper()}"); continue
        print(f"[{n}] LEN={len(f)} " + describe(f, st))
    print(f"\n{n} tramas, {bad} invalidas")
    return 1 if bad else 0

def cmd_cmd(args):
    dev = int(args.dev, 0); name = args.name
    if name == "set_interval": f = build_cmd(dev, args.id, 1, int(args.value, 0).to_bytes(2, "big"))
    elif name == "find_me": f = build_cmd(dev, args.id, 2, bytes([int(args.value, 0)]))
    elif name == "request_telemetry": f = build_cmd(dev, args.id, 3)
    elif name == "raw": f = build_cmd(dev, args.id, int(args.value, 0))
    print(f.hex(" ").upper())

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="c", required=True)
    d = sub.add_parser("decode"); d.add_argument("file", nargs="?"); d.set_defaults(fn=cmd_decode)
    c = sub.add_parser("cmd"); c.add_argument("--dev", default="0x0201"); c.add_argument("--id", type=int, required=True)
    c.add_argument("name", choices=["set_interval", "find_me", "request_telemetry", "raw"]); c.add_argument("value", nargs="?", default="0")
    c.set_defaults(fn=cmd_cmd)
    a = ap.parse_args(); sys.exit(a.fn(a) or 0)

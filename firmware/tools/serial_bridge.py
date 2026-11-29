#!/usr/bin/env python3
"""Bridge two Wokwi RFC2217 serial ports (collar <-> unit).

The simulations must use RadioSim in raw-byte mode. Frames are forwarded
unchanged; valid AA 55 frames are decoded for display and optionally captured
as one hexadecimal frame per line, ready for tools/frames.py decode.

Example (from the repository root):
  python3 firmware/tools/serial_bridge.py \
    --collar rfc2217://localhost:4000 \
    --unit rfc2217://localhost:4001 \
    --capture trafico.txt

Install the dependency once with: python3 -m pip install pyserial
"""

import argparse
import os
import sys
import threading
import time

import serial

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from frames import Stream, crc16, describe, validate  # noqa: E402


class Sniffer:
    """Resynchronize and inspect AA 55 frames from a byte stream."""

    def __init__(self, label, capture, capture_lock, output_lock, quiet):
        self.buf = bytearray()
        self.label = label
        self.capture = capture
        self.capture_lock = capture_lock
        self.output_lock = output_lock
        self.quiet = quiet
        self.stream = Stream()

    def feed(self, data):
        self.buf.extend(data)
        while True:
            start = self.buf.find(b"\xAA\x55")
            if start < 0:
                # Keep a trailing AA in case it is the beginning of SYNC.
                if self.buf[-1:] == b"\xAA":
                    self.buf[:] = b"\xAA"
                else:
                    self.buf.clear()
                return
            if start:
                del self.buf[:start]
            if len(self.buf) < 5:
                return

            length = self.buf[4]
            if not 12 <= length <= 64:
                del self.buf[0]
                continue
            if len(self.buf) < length:
                return

            frame = bytes(self.buf[:length])
            expected_crc = int.from_bytes(frame[-2:], "big")
            if crc16(frame[2:-2]) != expected_crc:
                # Drop only the first byte; a valid SYNC may be inside payload.
                del self.buf[0]
                continue

            del self.buf[:length]
            self.emit(frame)

    def emit(self, frame):
        valid, reason = validate(frame)
        if self.capture:
            with self.capture_lock:
                self.capture.write(frame.hex(" ").upper() + "\n")
                self.capture.flush()
        if not self.quiet:
            stamp = time.strftime("%H:%M:%S")
            with self.output_lock:
                if valid:
                    details = describe(frame, self.stream)
                else:
                    details = f"INVALIDA: {reason} | {frame.hex(' ').upper()}"
                print(f"{stamp} {self.label:<16} {details}", flush=True)


def open_port(url, baud, wait_s):
    deadline = time.monotonic() + wait_s
    last_error = None
    while time.monotonic() <= deadline:
        try:
            return serial.serial_for_url(
                url,
                baudrate=baud,
                bytesize=serial.EIGHTBITS,
                parity=serial.PARITY_NONE,
                stopbits=serial.STOPBITS_ONE,
                timeout=0.05,
            )
        except (serial.SerialException, OSError, ValueError) as exc:
            last_error = exc
            print(f"Esperando {url} ...", flush=True)
            time.sleep(1)
    raise RuntimeError(
        f"No se pudo abrir {url}: {last_error}\n"
        "Confirma que la simulacion Wokwi esta corriendo y que wokwi.toml "
        "tiene el puerto RFC2217 habilitado."
    )


def pump(src, dst, sniffer, stop):
    while not stop.is_set():
        try:
            data = src.read(src.in_waiting or 1)
            if data:
                dst.write(data)
                dst.flush()
                sniffer.feed(data)
        except (serial.SerialException, OSError) as exc:
            if not stop.is_set():
                print(f"[{sniffer.label}] error: {exc}", flush=True)
                stop.set()


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--collar", required=True, help="RFC2217 URL del collar")
    parser.add_argument("--unit", required=True, help="RFC2217 URL de la unidad")
    parser.add_argument("--baud", type=int, default=115200, help="baudrate (default: 115200)")
    parser.add_argument("--capture", help="archivo de captura hexadecimal opcional")
    parser.add_argument("--wait", type=int, default=60, help="espera maxima por puerto (s)")
    parser.add_argument("--quiet", action="store_true", help="no imprimir tramas decodificadas")
    args = parser.parse_args()

    if args.wait < 0 or args.baud <= 0:
        parser.error("--wait no puede ser negativo y --baud debe ser positivo")

    capture = open(args.capture, "w", encoding="ascii") if args.capture else None
    capture_lock = threading.Lock()
    output_lock = threading.Lock()
    collar = unit = None
    stop = threading.Event()
    threads = []
    try:
        collar = open_port(args.collar, args.baud, args.wait)
        unit = open_port(args.unit, args.baud, args.wait)
        print("Puente activo; Ctrl+C para terminar.", flush=True)

        threads = [
            threading.Thread(
                target=pump,
                args=(
                    collar,
                    unit,
                    Sniffer("collar -> unidad", capture, capture_lock, output_lock, args.quiet),
                    stop,
                ),
                daemon=True,
            ),
            threading.Thread(
                target=pump,
                args=(
                    unit,
                    collar,
                    Sniffer("unidad -> collar", capture, capture_lock, output_lock, args.quiet),
                    stop,
                ),
                daemon=True,
            ),
        ]
        for thread in threads:
            thread.start()
        while not stop.wait(0.2):
            pass
    except KeyboardInterrupt:
        print("\nCerrando puente...", flush=True)
    except (RuntimeError, OSError) as exc:
        print(exc, file=sys.stderr)
        return 1
    finally:
        stop.set()
        for port in (collar, unit):
            if port is not None:
                port.close()
        for thread in threads:
            thread.join(timeout=1)
        if capture:
            capture.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

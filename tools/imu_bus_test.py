#!/usr/bin/env python3
"""Prova di stabilita' del bus I2C con il sensore inerziale.

Legge il sensore ICM20948 di continuo, come faceva Stereo Lab prima che la lettura diventasse a richiesta:
14 byte dal registro 0x2D, circa 100 volte al secondo. Ogni 5 secondi scrive su disco una riga con letture,
errori e tempo massimo di una lettura, cosi' il registro sopravvive a un riavvio brusco della Jetson.

Uso:  python3 tools/imu_bus_test.py [secondi] [pausa_ms]      (predefiniti: 2400 secondi, 8 ms)
Registro: data/imu-test.log
"""
import os
import signal
import struct
import sys
import time

import smbus2

BUS, ADDR = 7, 0x68
DURATION = float(sys.argv[1]) if len(sys.argv) > 1 else 2400.0
PAUSE = (float(sys.argv[2]) if len(sys.argv) > 2 else 8.0) / 1000.0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOG = open(os.path.join(ROOT, "data", "imu-test.log"), "a")


def out(msg):
    LOG.write(time.strftime("%d/%m %H:%M:%S ") + msg + "\n")
    LOG.flush()
    os.fsync(LOG.fileno())


def main():
    b = smbus2.SMBus(BUS)
    b.write_byte_data(ADDR, 0x7F, 0x00)             # banco 0
    who = b.read_byte_data(ADDR, 0x00)
    b.write_byte_data(ADDR, 0x06, 0x01)             # sveglia, come fa Stereo Lab
    time.sleep(0.05)
    out(f"inizio: bus {BUS}, indirizzo 0x{ADDR:02X}, WHO_AM_I 0x{who:02X}, durata {DURATION:.0f} s, pausa {PAUSE * 1000:.0f} ms, pid {os.getpid()}")
    stop = {"flag": False}
    signal.signal(signal.SIGTERM, lambda *_: stop.update(flag=True))
    t0 = t_last = time.monotonic()
    n = n_last = err = 0
    worst, slow, g, last_err = 0.0, 0, 0.0, ""
    while not stop["flag"] and time.monotonic() - t0 < DURATION:
        t = time.monotonic()
        try:
            d = b.read_i2c_block_data(ADDR, 0x2D, 14)
            n += 1
            ax, ay, az = struct.unpack(">3h", bytes(d[:6]))
            g = (ax * ax + ay * ay + az * az) ** 0.5 / 16384.0
        except OSError as exc:
            err += 1
            last_err = str(exc)
        dt = time.monotonic() - t
        worst = max(worst, dt)
        slow += dt > 0.02
        now = time.monotonic()
        if now - t_last >= 5.0:
            out(f"t={now - t0:5.0f}s letture={n} errori={err} al_secondo={(n - n_last) / (now - t_last):.0f} "
                f"lettura_max={worst * 1000:.1f}ms lente={slow} accelerazione={g:.3f}g" + (f" ultimo_errore={last_err}" if last_err else ""))
            t_last, n_last, worst = now, n, 0.0
        time.sleep(PAUSE)
    out(("interrotta" if stop["flag"] else "fine regolare") + f": t={time.monotonic() - t0:.0f}s letture={n} errori={err} lente={slow}")


if __name__ == "__main__":
    main()

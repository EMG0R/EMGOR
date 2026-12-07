"""OCTANOID serial flasher: compiles the sketch and pushes it through the running firmware's own
USB serial (the 'U' self-update command). No bootloader, so it works through the USB extender.
Saved settings are read first and restored after the update.

  uv run -q --python 3.12 --with pyserial python flash.py            # compile + flash
  uv run -q --python 3.12 --with pyserial python flash.py --no-build # flash existing build/
Recovery if anything ever goes wrong: plug in direct, double-tap reset, arduino-cli upload.
"""
import glob, json, os, subprocess, sys, time, zlib
import serial

HERE = os.path.dirname(os.path.abspath(__file__))
FQBN = "adafruit:samd:adafruit_feather_m4:usbstack=tinyusb"
BIN = os.path.join(HERE, "build", "octanoid_16ths.ino.bin")
PG = 512
SAVED = os.path.join(HERE, "settings_backup.json")


def die(msg):
    print("FAIL:", msg); sys.exit(1)


def find_port(wait=0.0):
    t = time.time()
    while True:
        p = sorted(glob.glob("/dev/cu.usbmodem*")) or sorted(glob.glob("/dev/ttyACM*"))   # Mac, else Linux (neuralgrid)
        if p: return p[0]
        if time.time() - t > wait: return None
        time.sleep(0.3)


def holder(port):
    try:
        r = subprocess.run(["lsof", port], capture_output=True, text=True)
    except FileNotFoundError:          # no lsof on the Pi: fuser lists holders instead
        r = subprocess.run(["fuser", port], capture_output=True, text=True)
        return r.stdout.split()
    return r.stdout.strip().splitlines()[1:] if r.stdout else []


def lines(s, until, timeout):
    """read lines until predicate(line) or timeout; returns matching line or None"""
    t, buf = time.time(), b""
    while time.time() - t < timeout:
        buf += s.read(s.in_waiting or 1)
        while b"\n" in buf:
            l, buf = buf.split(b"\n", 1)
            l = l.decode(errors="ignore").strip()
            if until(l): return l
    return None


def get_cfg(s):
    s.reset_input_buffer(); s.write(b"?\n")
    l = lines(s, lambda l: l.startswith('{"cfg"'), 3)
    return json.loads(l) if l else None


def restore(s, c):
    cmds = [f"s {k} {c[k]}" for k in ("bpm", "div", "pulse", "mode", "dens", "swing", "human", "vel",
                                       "mut", "rat", "poly", "len", "en") if k in c]
    cmds += [f"q {i} {v:x}" for i, v in enumerate(c.get("seq", []))]
    cmds += [f"e {i} {k} {n} {r}" for i, (k, n, r) in enumerate(zip(c.get("ek", []), c.get("eN", []), c.get("er", [])))]
    cmds += [f"t {i} {v}" for i, v in enumerate(c.get("apul", []))]   # per-arm strength (after 's pulse', which sets all)
    if "bias" in c: cmds.append(f"s bias {c['bias']}")
    cmds += [f"u {i} {v}" for i, v in enumerate(c.get("sit", []))]
    cmds += [f"l {i} {v}" for i, v in enumerate(c.get("lat", []))]   # per-arm align (v0105+)
    cmds += [f"s {k} {c[k]}" for k in ("wake", "wakeS") if k in c]
    cmds.append(f"s run {c.get('run', 1)}")
    for cm in cmds:
        s.write((cm + "\n").encode()); time.sleep(0.25)
        s.reset_input_buffer()   # drain the board's cfg echo, or its writes stall and the watchdog reboots it


def restore_only():
    c = json.load(open(SAVED)); port = find_port(5) or die("no Feather serial port")
    s = serial.Serial(port, 115200, timeout=0.2); time.sleep(0.4); restore(s, c); time.sleep(2.5)
    now = get_cfg(s); s.close(); print("restored:", {k: now.get(k) for k in ("apul", "sit", "bias", "bpm", "mode")})


def main():
    if "--restore" in sys.argv: return restore_only()
    if "--no-build" not in sys.argv:
        print("compiling...")
        r = subprocess.run(["arduino-cli", "compile", "--clean", "-b", FQBN, "--output-dir", "build", "."], cwd=HERE,
                           capture_output=True, text=True)
        if r.returncode: print(r.stdout[-2000:], r.stderr[-2000:]); die("compile")
    img = open(BIN, "rb").read()
    crc = zlib.crc32(img) & 0xFFFFFFFF
    port = find_port(3) or die("no Feather serial port")
    h = holder(port)
    if h: die(f"{port} is held by another app (close the OCTANOID page tab):\n  " + "\n  ".join(h))
    print(f"{port}  image {len(img)} B  crc {crc:08x}")

    s = serial.Serial(port, 115200, timeout=0.2)
    time.sleep(0.4)
    cfg = get_cfg(s)
    if cfg:
        with open(SAVED, "w") as fh: json.dump(cfg, fh)
        os.makedirs(os.path.join(HERE, "settings_history"), exist_ok=True)
        with open(os.path.join(HERE, "settings_history", time.strftime("%Y%m%d_%H%M%S") + ".json"), "w") as fh: json.dump(cfg, fh)
        print(f"settings read + saved to {SAVED} (+ settings_history/)")
    else:
        cfg = json.load(open(SAVED)) if os.path.exists(SAVED) and os.path.getsize(SAVED) else None
        print("warning: could not read settings; " + ("will restore last saved file" if cfg else "nothing to restore"))

    s.reset_input_buffer()
    s.write(f"U {len(img)} {crc:08x}\n".encode())
    r = lines(s, lambda l: '"upd"' in l, 10)
    if not r: die("no updater response (board still on old firmware? flash once direct with arduino-cli)")
    if "ready" not in r: die(r)

    n = (len(img) + PG - 1) // PG
    for i in range(n):
        s.write(img[i * PG:(i + 1) * PG]); s.flush()
        a = lines(s, lambda l: l == "k" or '"upd"' in l, 5)
        if a != "k": die(f"page {i}: {a or 'no ack'}")
        print(f"\r  {i + 1}/{n} pages", end="", flush=True)
    print()
    try:
        r = lines(s, lambda l: '"upd"' in l, 10)
    except serial.SerialException:
        r = "reset"   # board rebooted before the ok line was read; build stamp check below confirms
    if not r or ("ok" not in r and r != "reset"): die(f"verify: {r}")
    print("crc verified on board, installing + rebooting...")
    try: s.close()
    except Exception: pass

    time.sleep(1.5)
    port = find_port(20) or die("board did not come back on USB. Replug it, then run:  flash.py --restore")
    time.sleep(1.0)
    s = serial.Serial(port, 115200, timeout=0.2); time.sleep(0.4)
    if cfg:
        restore(s, cfg); time.sleep(2.5)   # autosave fires 1.5 s after the last change
    now = get_cfg(s)
    s.close()
    if not now: die("rebooted but no reply to '?'")
    if cfg and now.get("build") == cfg.get("build"):
        die(f"board still reports old build {now.get('build')} (install did not take)")
    same = cfg is None or all(now.get(k) == cfg.get(k) for k in cfg if k not in ("cfg", "build", "trim"))
    print("DONE: new firmware running" + ("" if same else " (some settings differ, check page)"))
    print(json.dumps({k: now[k] for k in ("build", "bpm", "pulse", "mode", "run", "addr") if k in now}))


if __name__ == "__main__":
    main()

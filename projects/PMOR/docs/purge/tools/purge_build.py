#!/usr/bin/env python3
"""Purge review catalogue builder (stdlib only; run it with a venv python on twink).

  python purge_build.py PMOR_ROOT BIN WORK OUT [render|encode|catalogue|all]

PMOR_ROOT  rsync copy of projects/PMOR (read for names, docs, drum_sounds.cpp)
BIN        build/purge_render
WORK       scratch dir for raw .f32 renders + metrics (not shipped)
OUT        output dir: audio/ + catalogue.json

render:    96 drum one-shots + 96 drum contexts + 128 FX ids x FSR {0,127} + the dry reference
encode:    trims, +9 dB uniform gain, Ogg Vorbis 96 kbps stereo via ffmpeg
catalogue: catalogue.json
"""
import array, json, math, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

ROOT, BIN, WORK, OUT = [os.path.abspath(a) for a in sys.argv[1:5]]
PHASES = sys.argv[5:] or ["all"]
SR = 48000
GAIN_DB = 9.0
GROUPS = ["KICK", "SNARE", "HAT", "PERC"]
JOBS = 4


def sh(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw).stdout


def kv(s):
    return dict(p.split("=", 1) for p in s.split())


# ------------------------------------------------------------------ names
def names():
    drums, fx = {}, {}
    for ln in sh([BIN, "names"]).splitlines():
        p = ln.split(" ", 4)
        if p[0] == "drum":
            drums[(int(p[1]), int(p[2]))] = p[4]
        elif p[0] == "fx":
            fx[int(p[1])] = p[2]
    return drums, fx


# ------------------------------------------------------------------ render
def render():
    os.makedirs(WORK, exist_ok=True)
    jl = []
    for g in range(4):
        for s in range(24):
            for mode in ("oneshot", "context"):
                out = f"{WORK}/drum_{g}_{s:02d}_{mode}.f32"
                jl.append((out, None, ["drum", str(g), str(s), out, mode]))
    for i in range(128):
        for fsr in (0, 127):
            out = f"{WORK}/fx_{i:03d}_fsr{fsr}.f32"
            jl.append((out, None, ["fx", str(i), str(fsr), out]))
    jl.append((f"{WORK}/dry.f32", None, ["fxdry", f"{WORK}/dry.f32"]))

    def go(j):
        out, _, args = j
        if os.path.exists(out + ".txt"):
            return
        with open(out + ".txt.tmp", "w") as f:
            subprocess.run(["nice", "-n", "19", BIN] + args, check=True, stdout=f)
        os.replace(out + ".txt.tmp", out + ".txt")

    with ThreadPoolExecutor(JOBS) as ex:
        list(ex.map(go, jl))
    # FX metrics vs the dry reference
    for i in range(128):
        for fsr in (0, 127):
            out = f"{WORK}/fx_{i:03d}_fsr{fsr}.f32"
            m = out + ".cmp"
            if not os.path.exists(m):
                with open(m, "w") as f:
                    subprocess.run([BIN, "cmp", f"{WORK}/dry.f32", out], check=True, stdout=f)


# ------------------------------------------------------------------ trim + encode
def load_f32(p):
    a = array.array("f")
    with open(p, "rb") as f:
        a.frombytes(f.read())
    return a


def trim_seconds(path, lo, hi, floor_db=-50.0):
    """End of audible content: last 10 ms window whose rms is above floor_db re the loudest window, + 50 ms; clamped to [lo, hi]."""
    a = load_f32(path)
    n = len(a) // 2
    w = SR // 100
    rms = []
    for k in range(0, n - w, w):
        e = 0.0
        for i in range(2 * k, 2 * (k + w)):
            e += a[i] * a[i]
        rms.append(math.sqrt(e / (2 * w)))
    pk = max(rms) if rms else 0.0
    last = 0
    if pk > 0:
        thr = pk * 10 ** (floor_db / 20)
        for i, r in enumerate(rms):
            if r > thr:
                last = i
    return max(lo, min(hi, (last + 1) * 0.01 + 0.05))


def encode_one(job):
    src, dst, dur = job
    if os.path.exists(dst):
        return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    fade = 0.04
    af = f"volume={GAIN_DB}dB,afade=t=out:st={dur - fade:.3f}:d={fade},alimiter=limit=0.95"
    sh(["nice", "-n", "19", "ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", src,
        "-t", f"{dur:.3f}", "-af", af, "-c:a", "libvorbis", "-b:a", "96k", dst + ".tmp.ogg"])
    os.replace(dst + ".tmp.ogg", dst)


def jobs_list():
    """(src f32, relative ogg path, trim seconds) for every item; trimming is measured, so this is the slow part."""
    out = {}
    for g in range(4):
        for s in range(24):
            for mode, lo, hi in (("oneshot", 1.5, 3.0), ("context", 3.84, 5.0)):
                src = f"{WORK}/drum_{g}_{s:02d}_{mode}.f32"
                out[(g, s, mode)] = (src, f"audio/drums/{GROUPS[g]}/{s:02d}_{mode}.ogg", lo, hi)
    for i in range(128):
        for fsr in (0, 127):
            out[("fx", i, fsr)] = (f"{WORK}/fx_{i:03d}_fsr{fsr}.f32", f"audio/fx/{i:03d}_fsr{fsr}.ogg", 7.0, 7.0)
    return out


def encode():
    jl = jobs_list()
    durs = {}

    def mk(kv_):
        k, (src, rel, lo, hi) = kv_
        d = lo if lo == hi else trim_seconds(src, lo, hi)
        durs[k] = d
        return (src, os.path.join(OUT, rel), d)

    with ThreadPoolExecutor(JOBS) as ex:
        encs = list(ex.map(mk, jl.items()))
        list(ex.map(encode_one, encs))
    json.dump({"|".join(map(str, k)): v for k, v in durs.items()}, open(f"{WORK}/durations.json", "w"))


# ------------------------------------------------------------------ notes
def parse_drum_defs():
    """kind / pmode / a few facts per (group, sound) from pmor_core/drum_sounds.cpp (row order == name order)."""
    txt = open(f"{ROOT}/pmor_core/drum_sounds.cpp").read()
    start = txt.index("DRUM_DEFS[DG_COUNT][DRUM_SOUNDS]")
    body = txt[start:]
    secs = re.split(r"// -+ DG_(KICK|SNARE|HAT|PERC)\n", body)
    rows = {}
    for gi in range(1, len(secs), 2):
        g = GROUPS.index(secs[gi])
        chunk = secs[gi + 1]
        ms = list(re.finditer(r"/\*(\d+) [^*]*\*/", chunk))
        for k, m in enumerate(ms):
            end = ms[k + 1].start() if k + 1 < len(ms) else len(chunk)
            r = chunk[m.end():end]
            d = {"kind": (re.search(r"\.kind\s*=\s*(VK_\w+)", r) or [0, "?"])[1]}
            pm = re.search(r"\.pmode\s*=\s*(PM_\w+)", r)
            d["pmode"] = pm[1] if pm else "PM_FIXED"
            for fld in ("gain", "satDrive", "t60_0", "f0", "crushBits", "gfChaos", "retrigN", "bN", "xSnap", "xBody", "xDrive", "xCrush"):
                f = re.search(r"\." + fld + r"\s*=\s*(-?[0-9.]+)", r)
                if f:
                    d[fld] = float(f[1])
            d["crush"] = bool(re.search(r"\.crush\s*=\s*true", r))
            rows[(g, int(m[1]))] = d
    assert len(rows) == 96, len(rows)
    return rows


KIND_TXT = {
    "VK_RESON": "pinged resonators (modal)", "VK_DUAL": "two tonal layers + noise", "VK_SWEEP": "pitch-swept osc + noise",
    "VK_CLAP": "noise-burst clap", "VK_NOISE": "filtered noise", "VK_METAL": "metal bank (hat/cymbal)", "VK_FM": "2-op FM",
    "VK_COWBELL": "cowbell pair", "VK_GLITCH": "glitch bursts", "VK_GENFM": "generative FM (re-rolled every hit)",
    "VK_LEGACY": "EMGOR v2 legacy voice (sine + partial, one-pole pitch drop, LCG noise, tanh)",
}
ROLE = {
    0: "context: this sound on every quarter note, default snare (2, 4) and hats (8ths) underneath at low level",
    1: "context: this sound on 2 and 4, default kick (1, 3) and hats (8ths) underneath at low level",
    2: "context: this sound in its role (see notes), default kick and snare underneath at low level",
    3: "context: this sound in a figure, default kick, snare and hats underneath at low level",
}
TOMS = {"TOML", "TOMM", "TOMH", "LZTOM", "TOM9", "TOMLO", "TOMHI", "CONGA", "CONG2", "BONGO"}
HAT_CYM = {"CRASH", "WASH", "ECYM", "FMCYM", "TRSH"}
HAT_OPEN = {"HOP", "OH808", "OH909", "NOH", "OPEN2", "SIZZL"}


def drum_notes(g, s, name, d):
    n = [f"voice kind {d['kind']} ({KIND_TXT.get(d['kind'], '?')}), pitch mode {d['pmode']}"]
    if d["pmode"] == "PM_KEYROOT":
        n.append("pitch tracks the session scale root")
    if d["pmode"] == "PM_TOMDEG":
        n.append("pitch is a random scale degree every hit: the render is one draw")
    if "f0" in d and d["kind"] != "VK_RESON":
        n.append(f"f0 {d['f0']:g} Hz")
    if "t60_0" in d:
        n.append(f"main decay t60 {d['t60_0']:g} s")
    if "satDrive" in d:
        n.append(f"saturator drive {d['satDrive']:g}")
    if "gain" in d:
        n.append(f"level trim gain {d['gain']:g}")
    if d.get("crush"):
        n.append("bit-crush layer on")
    if d["kind"] == "VK_GENFM":
        n.append(f"chaos {d.get('gfChaos', 0):g}: carrier, ratio, index, decay and drop re-rolled every hit")
    if d["kind"] == "VK_LEGACY" and name in ("BLIP", "COSMO"):
        n.append("random pitch 300-2400 Hz per hit")
    if g == 3:
        n.append("pan randomised per hit (PERC)")
    if g == 2:
        n.append("hat pad pan alternates L/R by pad")
    n.append("velocity maps to exciter accent 0.5 + 0.5*vel (vel 0.8 = 0.9); render vel 0.8 (MIDI 102), no engine params changed")
    n.append("engine drum polyphony cap 4 voices (audit 22 1.1)")
    if g == 0 and s == 0:
        n.append("one-shot is the raw KSUB preset on pad 8 with NO engine defaults; live neuralgrid note 44 plays a 'chill' variant (TUNE 0.90, ATKMS 4, OT0 1.6 ... see FX_AUDIT.md kick)")
    return "; ".join(n)


def ctx_role(g, name):
    if g == 0:
        return "kick on quarters"
    if g == 1:
        return "snare on 2 and 4"
    if g == 2:
        if name in HAT_CYM:
            return "one hit per bar on the 1 (cymbal)"
        if name in HAT_OPEN:
            return "off-beat 8ths (open hat)"
        if name == "SHAKE":
            return "16ths with accents (shaker)"
        return "8ths, alternate accent"
    if name in TOMS:
        return "tom/conga figure, 9 hits over 2 bars"
    return "off-beat accent figure, 8 hits over 2 bars"


# FX notes: from audit docs 20 / 21 (repo copy) + the render's own metrics
ENGINE_OWNED = {0: "ST4", 1: "ST8", 2: "ST16", 3: "ST32", 10: "BZZ", 8: "HALF", 9: "DBL", 15: "STOP", 95: "LOOP"}
NEEDF = {24, 25, 26, 48, 49, 66, 85, 95, 50, 72, 39, 34, 14, 7, 40, 13}      # ng_router.h fxSync: FSR floored at 0.6 while held
BUGS = {
    0: "B1: engine-owned audio-loop stutter (post_fx.h), not the firmware note retrigger; sounds different from hardware",
    1: "B1: engine-owned audio-loop stutter (post_fx.h), not the firmware note retrigger",
    2: "B1: engine-owned audio-loop stutter (post_fx.h), not the firmware note retrigger",
    3: "B1: engine-owned audio-loop stutter (post_fx.h), not the firmware note retrigger",
    10: "B1: engine BZZ is a fixed 0.5-step loop identical to ST32; firmware's random 2/3/4/6/8 division and FSR bias are lost",
    8: "B1: engine-owned two-tap tape shifter on the whole output (rate 0.5), not the firmware clock slowdown; pitch changes everything incl. tails",
    9: "B1: engine-owned two-tap tape shifter on the whole output (rate 2), not the firmware clock change",
    15: "B1: engine-owned tape shifter (rate 0.06), DC +0.031 measured (audit 21 #8)",
    95: "B1: core E6_LOOP is pass-through by construction (fx_v2.cpp:860-866 firmware bug); engine-owned P_LOOP replaces it",
    84: "B2: firmware latches `static int frozen` and never clears it: after the first hold every press replays the first captured 250 ms bed (also on hardware); wet mix = lidar (router sets 0.7 while held)",
    90: "B3: at FSR 0 read speed target is 1.0 = constant delay, no glide, output summed to mono; not in the router FSR floor list",
    91: "B3: at FSR 0 read speed target is 1.0 = constant delay, no dive, output summed to mono; not in the router FSR floor list",
    88: "B4: depth = 250*F*sin: at FSR 0 a static ~6 ms comb with no modulation; not in the router FSR floor list",
    66: "B6: gate window 0.33*F step on odd steps: about 0.2 step at the 0.6 floor, subtle (audit 21 #9, diff 0.292)",
    93: "B6: read rate 0.5 = an octave down, not a fifth; misnamed in firmware",
    16: "B7: DUB time is locked to 80 ms at lidar 0 (no lidar from neuralgrid), feedback 0.45",
    13: "B8: WASH only lengthens the release of synth voices that END while held; nothing happens to drums or sustained notes (audit 21 #6, diff 0.046); tail 4.3 s by design",
    14: "DC offset -0.093 on the pad path (asymmetric tanh, audit 21 #1)",
    27: "DC offset -0.025 (floorf quantiser half-step bias, audit 21 #7)",
    77: "DC offset -0.027 (random slice repeat of non-zero-mean slices, audit 21 #8)",
    11: "silent by design (hard mute, ~4 ms ramp)",
    85: "weak at the 0.6 floor: diff 0.308 plain vs 0.997 at CC64=127 (audit 21 #4)",
    72: "weak at the 0.6 floor (diff 0.121 plain vs 0.402 at 127), stereo collapses to mono (fx_v2.cpp:733-736) (audit 21 #4)",
    50: "weak at the 0.6 floor (diff 0.179 plain vs 0.449 at 127); a bit-crush at FSR 0 is 8-bit: inert without the floor (audit 21 #4)",
    26: "weak with this material at the floor: diff 0.050 (kills only >3 kHz, 8 % of the dry energy; audit 21 #5)",
    25: "weak at the floor: diff 0.131 (leaky 6 dB/oct crossover; audit 21 #5)",
    24: "weak at the floor: diff 0.558 plain vs 0.968 at 127 (audit 21 #4)",
    48: "weak at the floor: diff 0.807 plain vs 1.31 at 127 (audit 21 #4)",
    49: "weak at the floor: diff 0.969 plain vs 1.50 at 127 (audit 21 #4)",
    39: "weak at the floor: diff 0.203 plain vs 0.283 at 127; stereo spread is nearly invisible in a mono sum (audit 21 #11)",
}
UNMAPPED_NOTE = "no grid slot: unreachable from neuralgrid, web UI / PMOR ch5 only; never audited before this render (audit 20)"


def parse_doc20():
    rows = {}
    for ln in open(f"{ROOT}/docs/glitch_research/20_audit_fx_port.md"):
        m = re.match(r"\| (\d+) \| (\S+) \| (FX\d) pad (\d+) \| (.*?) \| (.*?) \| (.*?) \| (CC\d+|-) \| (.*) \|\s*$", ln)
        if m:
            rows[int(m[1])] = dict(name=m[2], bank=m[3], pad=int(m[4]), what=m[5], params=m[6], hw=m[7], slot=m[8], status=m[9])
    assert len(rows) == 128, len(rows)
    return rows


def parse_fxmap():
    inv = {}
    for ln in open(f"{ROOT}/neptr_engine/data/fxmap.tsv"):
        p = ln.split()
        if len(p) == 3 and p[0] == "slot" and p[2] != "-":
            inv[int(p[2])] = int(p[1])
    return inv


# ------------------------------------------------------------------ catalogue
def catalogue():
    dn, fn = names()
    defs = parse_drum_defs()
    d20 = parse_doc20()
    inv = parse_fxmap()
    durs = json.load(open(f"{WORK}/durations.json"))
    items = []
    dup = {}
    for i, n in fn.items():
        dup.setdefault(n, []).append(i)
    for g in range(4):
        for s in range(24):
            name = dn[(g, s)]
            one = open(f"{WORK}/drum_{g}_{s:02d}_oneshot.f32.txt").read()
            ctx = open(f"{WORK}/drum_{g}_{s:02d}_context.f32.txt").read()
            o, c = kv(one), kv(ctx)
            note = drum_notes(g, s, name, defs[(g, s)])
            note += f"; {ROLE[g]}; role: {ctx_role(g, name)}; 125 BPM, 2 bars; one-shot raw peak {float(o['peak']):.3f} rms {float(o['rms']):.4f} (bus clamps at 0.285, before the +{GAIN_DB:g} dB review gain)"
            if g == 0:
                note += "; pad 8 (note 44)"
            else:
                note += f"; pad {[8, 10, 2, 0][g]} (note {[44, 46, 38, 36][g]})"
            items.append(dict(
                id=f"drum-{GROUPS[g]}-{s:02d}", kind="drum", name=name, group_or_bank=GROUPS[g], slot=None, index=s,
                files={"oneshot": f"audio/drums/{GROUPS[g]}/{s:02d}_oneshot.ogg", "context": f"audio/drums/{GROUPS[g]}/{s:02d}_context.ogg"},
                duration_s={"oneshot": round(durs[f"{g}|{s}|oneshot"], 2), "context": round(durs[f"{g}|{s}|context"], 2)},
                notes=note))
    for i in range(128):
        r = d20[i]
        m0 = kv(open(f"{WORK}/fx_{i:03d}_fsr0.f32.cmp").read())
        m1 = kv(open(f"{WORK}/fx_{i:03d}_fsr127.f32.cmp").read())
        slot = inv.get(i)
        n = [r["what"]]
        if r["params"] and r["params"] != "none":
            n.append("params: " + r["params"])
        n.append("hardware control: " + r["hw"])
        if slot is None:
            n.append(UNMAPPED_NOTE)
        else:
            n.append(f"grid slot CC{slot}")
        if i in ENGINE_OWNED:
            n.append("engine-owned (post_fx.h): rendered through the engine pad path")
        flo = []
        if i in NEEDF:
            flo.append("router floors FSR at 0.6 while held, so the FSR 0 render equals a 0.6 squeeze")
        if i == 84:
            flo.append("router sets lidar 0.7 while held (wet mix = lidar)")
        if flo:
            n.append("; ".join(flo))
        if i in BUGS:
            n.append("known: " + BUGS[i])
        if len(dup[fn[i]]) > 1:
            n.append("same display name as id " + ",".join(str(x) for x in dup[fn[i]] if x != i) + " (different DSP)")
        if i in (20, 22, 28, 43, 70):
            n.append("also reads lidar (no lidar source: the render has lidar 0, bank floor only)")
        for lab, mm in (("0", m0), ("127", m1)):
            if mm["status"] == "IDENTICAL":
                n.append(f"FINDING: bit-identical to dry at FSR {lab} (inert on this input)")
            elif mm["status"] == "SILENT" and i not in (11, 111, 127):
                n.append(f"FINDING: output silent at FSR {lab} (not a mute pad)")
        n.append(f"measured vs dry (2.25-6 s window, harness cmp): FSR0 {m0['status']} diff {m0['diff']}, FSR127 {m1['status']} diff {m1['diff']}; DC {m1['dcL']}; peak {m1['peak']} (bus clamp 0.285 before review gain); release to bit-dry FSR0 {m0['bitdry_ms']} ms; side/dry {m1['side_ratio']}")
        n.append("input: kick/snare/hats ch9 + 2-note arp ch11 at 120 BPM; dry 0-2 s, held 2-6 s, released 6-7 s")
        items.append(dict(
            id=f"fx-{i:03d}", kind="fx", name=r["name"], group_or_bank=r["bank"], slot=slot, index=i, pad=r["pad"],
            engine_owned=i in ENGINE_OWNED,
            files={"fsr0": f"audio/fx/{i:03d}_fsr0.ogg", "fsr127": f"audio/fx/{i:03d}_fsr127.ogg"},
            measured={"fsr0": {k: m0[k] for k in ("status", "diff", "held_peak", "dcL", "bitdry_ms")}, "fsr127": {k: m1[k] for k in ("status", "diff", "held_peak", "dcL", "bitdry_ms")}},
            notes="; ".join(n)))
    meta = dict(
        generated="2026-12-10", source="EMGOR repo main at HEAD 358e265 (projects/PMOR), rendered offline on twink through Router -> EngineCore -> pmor_core, notes-only, 48 kHz",
        review_gain_db=GAIN_DB, codec="Ogg Vorbis stereo 96 kbps (libvorbis)",
        drums={"count": 96, "oneshot": "vel 0.8, 1.5 s min, tail to -50 dB up to 3 s", "context": "2 bars at 125 BPM"},
        fx={"count": 128, "loop": "dry 0-2 s, held 2-6 s, released 6-7 s", "fsr": "CC64 sent just before the press: 0 and 127"})
    json.dump({"meta": meta, "items": items}, open(f"{OUT}/catalogue.json", "w"), indent=1)
    print(len(items), "items")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    ph = PHASES if PHASES != ["all"] else ["render", "encode", "catalogue"]
    if "render" in ph:
        render()
    if "encode" in ph:
        encode()
    if "catalogue" in ph:
        catalogue()

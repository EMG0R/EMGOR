// ng_router.h -- ONE merged MIDI stream (the shared Demiurge pool, Midi Through 14:0) -> engine events, partitioned BY CHANNEL.
// The pool strips the sender, so a source is identified by the channels it owns (EMGOR 2026-11-26: "shared midi pool ... make sure pmor and neuralgrid dont conflict"):
//   PMOR hardware   ch1-6 (idx0-5): ch1 drum notes 36+pad, ch2 synth notes + bend, ch3 sampler notes, ch4 CC1-6 sensors + CC110-113 seed, ch5 CC = FX id engage, ch6 FX/perform CCs
//   neuralgrid (contract v2, one drum + one synth track)  ch9 drums (36..51), ch11 synth notes + Program Change 0-7 = algo, ch15 control (CC0-63 FX slots, CC64 FSR, CC112-115 macros). CC20-27 are FX SLOTS 20-27 here: there is no separate raw-softpot CC on ch15 (a touched softpot already replaces the FSR value grid-side, via CC64).
//                   ch10, 12, 13, 14 are dropped: ignored
//   everything else (ch7 DUODECIMUS, ch8, ch16 except Demiurge's tempo wire CC120/121, Teensy body ch1 CCs) is not ours: ignored. ch1 CCs are ignored (PMOR sends only notes on ch1).
// Realtime: FA = re-anchor the engine's own grid, FC = release held synth notes, F8/FB/F2 ignored; the engine can never emit clock, so it cannot become a master.
// Per-source bookkeeping lets two sources share voices: a synth note is released only when no channel still holds it; sourceGone() releases everything one source holds.
// Cross-source double-trigger guard (coalesceMs, `run` default 8 ms, Router default 0 = off): the SAME drum pad struck by PMOR (ch1) and neuralgrid (ch9), or the same synth note
// struck by both, within the window is ONE hit (the first); see PMOR_BODY.md rule C3. Same-source repeats are never touched.
// Single-threaded by contract (one MIDI reader thread / one test thread).
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <string>
#include <mutex>
#include <atomic>
#include <time.h>
#include "engine_core.h"

namespace neptr {

enum Src { SRC_PMOR = 0, SRC_NG = 1 };

class Router {
public:
    explicit Router(EvSink& s) : out_(s) {
        memset(held_, 0, sizeof held_); memset(cnt_, 0, sizeof cnt_); memset(padHeld_, 0, sizeof padHeld_); memset(p5_, 0, sizeof p5_);
        memset(applied_, 0, sizeof applied_); memset(engApplied_, 0, sizeof engApplied_);
        for (int i = 0; i < 16; i++) { dT_[i] = -1; dS_[i] = -1; } for (int i = 0; i < 128; i++) { nT_[i] = -1; nS_[i] = -1; }
        for (int i = 0; i < 64; i++) map_[i] = -1;
        loadDefaults();
        for (int k = 0; k < 4; k++) { mv_[k] = 64; mact_[k] = false; } warpV_ = 64;
    }

    // ---- config
    bool followClock = true;      // FA re-anchor + Demiurge's ch16 tempo wire CC120/121
    float octProb = 0.f;          // neuralgrid synth: probability a note moves +-1 octave (default 0: already applied grid-side)
    unsigned long long dropped = 0, ignored = 0, coalesced = 0;
    uint32_t coalesceMs = 0;                                   // cross-source same-pad / same-note guard window (0 = off)
    int64_t (*nowFn)() = &Router::monoMs;                      // injectable clock (tests)
    static int64_t monoMs() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }

    void loadDefaults() {          // centre 4x4 = PMOR bank 1 (slot = y*8+x, x,y in 2..5) -> ids 0-15; the rest unmapped until a table is loaded
        for (int i = 0; i < 64; i++) map_[i] = -1;
        for (int y = 2; y < 6; y++) for (int x = 2; x < 6; x++) map_[y * 8 + x] = (int16_t)((y - 2) * 4 + (x - 2));
        mlo_[0] = 0; mhi_[0] = 2; mlo_[1] = 8; mhi_[1] = 5; mlo_[2] = 7; mhi_[2] = 14; mlo_[3] = 8; mhi_[3] = 9;
    }
    bool loadMap(const char* path, std::string* err = nullptr) {
        FILE* f = fopen(path, "r"); if (!f) { if (err) *err = std::string("cannot open ") + path; return false; }
        int16_t m[64]; for (auto& x : m) x = -1; int16_t lo[4] = {mlo_[0], mlo_[1], mlo_[2], mlo_[3]}, hi[4] = {mhi_[0], mhi_[1], mhi_[2], mhi_[3]};
        char line[256]; int ln = 0; bool ok = true;
        while (fgets(line, sizeof line, f)) {
            ln++; char* h = strchr(line, '#'); if (h) *h = 0;
            char a[16] = {0}, b[16] = {0}, c[16] = {0}, d[16] = {0}; int n = sscanf(line, "%15s %15s %15s %15s", a, b, c, d);
            if (n <= 0) continue;
            if (!strcmp(a, "slot") && n == 3) { int s = atoi(b); int e = strcmp(c, "-") ? atoi(c) : -1; if (s < 0 || s > 63 || e > 127) { ok = false; if (err) *err = "bad slot line " + std::to_string(ln); } else m[s] = (int16_t)e; }
            else if (!strcmp(a, "macro") && n == 4) { int k = atoi(b) - 112; int l = atoi(c), hh = atoi(d); if (k < 0 || k > 3 || l < 0 || l > 127 || hh < 0 || hh > 127) { ok = false; if (err) *err = "bad macro line " + std::to_string(ln); } else { lo[k] = (int16_t)l; hi[k] = (int16_t)hh; } }
            else { ok = false; if (err) *err = "bad line " + std::to_string(ln); }
        }
        fclose(f); if (!ok) return false;
        for (int i = 0; i < 64; i++) map_[i] = m[i]; for (int k = 0; k < 4; k++) { mlo_[k] = lo[k]; mhi_[k] = hi[k]; }
        return true;
    }
    // ---- persistence: NOTHING of neuralgrid's momentary state is remembered (pads and macros are momentary; an effect is never restored after a restart).
    // Kept as an empty shell so state_store.h / old state files keep parsing; only the synth algo + engine params (EngineCore::paramSnapshot) persist.
    struct Persist { bool held[64]; int16_t mv[4]; bool mset[4]; int base; Persist() { memset(held, 0, sizeof held); for (int k = 0; k < 4; k++) { mv[k] = 64; mset[k] = false; } base = -1; } };
    std::atomic<uint32_t> persistVer {0};
    Persist persist() { return Persist(); }
    void restore(const Persist&) {}
    int fxForSlot(int s) const { return (s >= 0 && s < 64) ? map_[s] : -1; }

    // ---- input: one channel message. PC passes d2 = 0.
    std::atomic<bool> active {true};            // false = the engine is OFF (no neuralgrid session): every pool message is dropped at the door
    void in(int st, int d1, int d2) {
        if (!active.load(std::memory_order_relaxed)) return;
        std::lock_guard<std::recursive_mutex> lk(mu_);
        if (st < 0x80 || st >= 0xF0) { realtime((uint8_t)st); return; }
        const int c = st & 15, kind = st & 0xF0;
        d1 &= 127; d2 &= 127;
        if (c <= 5) { SrcScope sc(PS_PMOR); pmor(c, kind, d1, d2); return; }
        if (c == 8 || c == 10 || c == 14) { SrcScope sc(PS_NG); ng(c, kind, d1, d2); return; }
        if (c == 15) { SrcScope sc(PS_ENGINE); tempoWire(kind, d1, d2); return; }
        ignored++;
    }
    void realtime(uint8_t b) {
        if (!active.load(std::memory_order_relaxed)) return;
        std::lock_guard<std::recursive_mutex> lk(mu_);
        if (b == 0xFC) { releaseAllNotes(); out_.ev(EX_STOP, 0, 0.f); }
        else if (b == 0xFA && followClock) out_.ev(EX_START, 0, 0.f);
    }

    // ---- web / control-interface hold (a third source next to PMOR ch5 and neuralgrid slots; called from the control thread, so everything here takes mu_).
    // Momentary like the other two: the FX is wanted while any source holds it. The control interface releases a client's holds when its connection drops.
    void webFx(int id, bool on) { if (id < 0 || id > 127) return; std::lock_guard<std::recursive_mutex> lk(mu_); if (webHeld_[id] == on) return; webHeld_[id] = on; fxSync(); }
    void webMacro(int k, int v) { if (k < 0 || k > 3) return; std::lock_guard<std::recursive_mutex> lk(mu_); macro(k, v < 0 ? 0 : v > 127 ? 127 : v); }
    void webFsr(int v) { std::lock_guard<std::recursive_mutex> lk(mu_); if (v < 0) { if (!haveBase_) return; haveBase_ = false; base_ = 0.f; } else { base_ = (v > 127 ? 127 : v) / 127.f; haveBase_ = true; } fsrSync(); }
    // what is engaged right now (any thread): FX ids held by anyone (core ids + engine-owned pad ids), macro values, CC64 amount, notes held.
    struct View { bool fx[128]; int16_t macro[4]; bool macroAct[4]; int fsr; int notes; bool web[128]; };
    void view(View& o) {
        std::lock_guard<std::recursive_mutex> lk(mu_);
        static const int ENG_ID[9] = {0, 1, 2, 3, 10, 8, 9, 15, 95};
        for (int i = 0; i < 128; i++) { o.fx[i] = applied_[i]; o.web[i] = webHeld_[i]; }
        for (int c = 0; c < 9; c++) if (engApplied_[c]) o.fx[ENG_ID[c]] = true;
        for (int k = 0; k < 4; k++) { o.macro[k] = (int16_t)mv_[k]; o.macroAct[k] = mact_[k]; }
        o.fsr = haveBase_ ? (int)(base_ * 127.f + 0.5f) : -1;
        int n = 0; for (int i = 0; i < 128; i++) if (cnt_[i]) n += cnt_[i]; o.notes = n;
    }

    // ---- a source vanished (unplug / port exit / session closed): release everything it holds, reset what it controls.
    void sourceGone(Src s) {
        std::lock_guard<std::recursive_mutex> lk(mu_);
        if (s == SRC_PMOR) {
            releaseChannel(1); memset(p5_, 0, sizeof p5_); out_.ev(pmorhc::HE_BEND, 0, 0.f);
            for (int k = 1; k <= 6; k++) out_.ev(pmorhc::HE_CTL, (uint16_t)k, 0.f);     // sensors back to rest (bipolar axes decode to 0 at centre)
            out_.ev(EX_PERFRESET, 0, 0.f);                                              // ch6 perform state (tilt, octave, env macro, throws, engine, FSR amount) back to the boot defaults
            for (int i = 0; i < 16; i++) { dT_[i] = -1; dS_[i] = -1; }
            fxSync();
        } else {
            releaseChannel(10);
            for (int i = 0; i < 16; i++) { dT_[i] = -1; dS_[i] = -1; }
            memset(padHeld_, 0, sizeof padHeld_); haveBase_ = false; needFsr_ = false;
            for (int k = 0; k < 4; k++) if (mv_[k] != 64 || mact_[k]) { mv_[k] = 64; mact_[k] = false; out_.ev(EX_MACRO, (uint16_t)k, 64.f); }
            if (warpV_ != 64) { warpV_ = 64; out_.ev(EX_WARP, 0, 64.f); }
            fxSync(); fsrSync();
        }
    }
    void releaseAllNotes() { std::lock_guard<std::recursive_mutex> lk(mu_); for (int c = 0; c < 16; c++) releaseChannel(c); }

private:
    EvSink& out_;
    std::recursive_mutex mu_;       // the MIDI thread owns the router; the control interface (webFx/webMacro/webFsr/view) is the only other caller
    bool webHeld_[128] = {false};
    uint8_t  held_[16][128];      // per channel: 0 = not held, else the actual note sounded + 1 (octave shifts remembered)
    uint8_t  cnt_[128];           // how many channels hold the actual note
    bool     padHeld_[64];        // neuralgrid ch15 FX slots held
    bool     p5_[128];            // PMOR ch5 FX engage
    bool     engApplied_[9]; bool needFsr_ = false, drone_ = false;
    bool     applied_[128];       // FX ids currently engaged in the engine by this router
    int16_t  map_[64]; int16_t mlo_[4], mhi_[4];
    int      warpV_ = 64;                      // TIME WARP last CC116 value
    int      mv_[4]; bool mact_[4];            // macro values (64 neutral) + active (hysteresis)
    bool haveBase_ = false; float base_ = 0.f;
    float    lastFsr_ = -1.f;
    uint32_t seed_[4] {0, 0, 0, 0};
    int      tmsb_ = -1;
    uint32_t rng_ = 0x9E3779B9u;
    int64_t  dT_[16]; int8_t dS_[16]; int64_t nT_[128]; int8_t nS_[128];   // last strike time + source per drum pad / per actual synth note (coalescing)

    float rnd_() { rng_ ^= rng_ << 13; rng_ ^= rng_ >> 17; rng_ ^= rng_ << 5; return (rng_ & 0xFFFFFF) / 16777216.f; }

    // ---- synth notes with per-channel tracking
    static int srcOf(int ch) { return ch == 1 ? 0 : 1; }
    void noteOn(int ch, int note, int shift, float vel) {
        if (held_[ch][note]) noteOff(ch, note);
        int a = note + shift; if (a < 0 || a > 127) a = note;
        const int src = srcOf(ch); const int64_t t = coalesceMs ? nowFn() : 0;
        const bool dup = coalesceMs && cnt_[a] > 0 && nS_[a] >= 0 && nS_[a] != src && t - nT_[a] <= (int64_t)coalesceMs;     // the other source struck this very note a moment ago and still holds it
        held_[ch][note] = (uint8_t)(a + 1); cnt_[a]++;
        if (dup) { coalesced++; return; }                              // one voice: both sources hold it, it is released when the last holder lets go
        nT_[a] = t; nS_[a] = (int8_t)src;
        out_.ev(pmorhc::HE_SYN_ON, (uint16_t)a, vel);
    }
    void drumHit(int src, int pad, float vel) {
        if (coalesceMs) {
            const int64_t t = nowFn();
            if (dS_[pad] >= 0 && dS_[pad] != src && t - dT_[pad] <= (int64_t)coalesceMs) { coalesced++; return; }
            dT_[pad] = t; dS_[pad] = (int8_t)src;
        }
        if (!out_.ev(pmorhc::HE_DRUM, (uint16_t)pad, vel)) dropped++;
    }
    void noteOff(int ch, int note) {
        int h = held_[ch][note]; if (!h) return;
        int a = h - 1; held_[ch][note] = 0;
        if (cnt_[a] && --cnt_[a] == 0) out_.ev(pmorhc::HE_SYN_OFF, (uint16_t)a, 0.f);
    }
    void releaseChannel(int ch) { for (int n = 0; n < 128; n++) if (held_[ch][n]) noteOff(ch, n); }

    // ---- PMOR
    void pmor(int c, int kind, int d1, int d2) {
        const bool on = kind == 0x90 && d2 > 0, off = kind == 0x80 || (kind == 0x90 && d2 == 0);
        if (c == 0 && on) { drumHit(0, (d1 - 36) & 15, d2 / 127.f); return; }                    // ch1 drum pad (same mapping as pmorhc::decode)
        if (c == 1 && (on || off)) { if (on) noteOn(1, d1, 0, d2 / 127.f); else noteOff(1, d1); return; }
        if (c == 4 && kind == 0xB0) { p5_[d1] = d2 >= 64; fxSync(); return; }                    // ch5: CC id = FX engage (tracked so two sources share holds)
        if (c == 3 && kind == 0xB0 && d1 >= 110 && d1 <= 113) {                                  // ch4 seed CC110..113 (28 bit, applied on 113)
            seed_[d1 - 110] = (uint32_t)d2;
            if (d1 == 113) out_.ev(EX_RESEED, 0, (float)(((seed_[0] << 21) | (seed_[1] << 14) | (seed_[2] << 7) | seed_[3]) & 0x0FFFFFFFu));
            return;
        }
        if (c == 0 && kind != 0x90 && kind != 0x80) { ignored++; return; }                        // ch1: notes only (the Teensy body owns ch1 CCs)
        pmorhc::Ev e; if (pmorhc::decode(kind | c, d1, d2, e)) { if (!out_.ev(e.t, e.id, e.v)) dropped++; } else ignored++;
    }

    // ---- neuralgrid
    void ng(int c, int kind, int d1, int d2) {
        const bool on = kind == 0x90 && d2 > 0, off = kind == 0x80 || (kind == 0x90 && d2 == 0);
        if (kind == 0xB0 && (d1 == 123 || d1 == 120) && c != 14) { releaseChannel(c); return; }   // all-notes-off on OUR channels only
        if (c == 8) {                                                                             // drums: note 36+pad
            if (on && d1 >= 36 && d1 <= 51) drumHit(1, d1 - 36, d2 / 127.f); else if (!off) ignored++;
            return;
        }
        if (c == 10) {                                                                            // synth
            if (kind == 0xC0) { if (d1 < ALG_COUNT) out_.ev(pmorhc::HE_PARAM, pmorParamId(PD_SYNTH, 256), (float)d1); return; }
            if (on) { int sh = 0; if (octProb > 0.f && rnd_() < octProb) sh = rnd_() < 0.5f ? 12 : -12; noteOn(c, d1, sh, d2 / 127.f); }
            else if (off) noteOff(c, d1);
            else ignored++;
            return;
        }
        if (c == 14 && kind == 0xB0) { ctl15(d1, d2); return; }
        ignored++;
    }

    void ctl15(int cc, int v) {
        if (cc < 64) { if (padHeld_[cc] != (v >= 64)) { padHeld_[cc] = v >= 64; fxSync(); } return; }
        if (cc == 64) { base_ = v / 127.f; haveBase_ = true; fsrSync(); return; }
        if (cc >= 112 && cc <= 115) { macro(cc - 112, v); return; }
        if (cc == 116) { if (v != warpV_) { warpV_ = v; out_.ev(EX_WARP, 0, (float)v); } return; }   // TIME WARP: 64 normal, 32 HALF, 96 DBL, 0 REV; resent with every FA (deduped here)
        ignored++;
    }
    // macros: continuous. The value goes to the engine (PostFx) which owns the wet/dry law; 64 = neutral = bit-dry. No threshold, no FX engage.
    void macro(int k, int v) { if (v == mv_[k]) return; mv_[k] = v; mact_[k] = (v != 64); out_.ev(EX_MACRO, (uint16_t)k, (float)v); }
    // Engine-owned pad effects (post_fx.h): ids the notes-only core cannot play. Only neuralgrid holds map here; PMOR's ch5 holds still go to the core (PMOR sequences its own retriggers).
    static int engCode(int id) { switch (id) { case 0: return 0; case 1: return 1; case 2: return 2; case 3: return 3; case 10: return 4; case 8: return 5; case 9: return 6; case 15: return 7; case 95: return 8; default: return -1; } }
    // wanted FX = PMOR ch5 holds | neuralgrid slot holds (momentary); engage/release only on edges
    void fxSync() {
        bool want[128]; bool eng[9]; bool ids[128]; memset(want, 0, sizeof want); memset(eng, 0, sizeof eng); memset(ids, 0, sizeof ids);
        for (int i = 0; i < 128; i++) want[i] = p5_[i];
        for (int s = 0; s < 64; s++) if (padHeld_[s] && map_[s] >= 0) ids[map_[s]] = true;      // neuralgrid slot holds, as FX ids
        for (int i = 0; i < 128; i++) if (webHeld_[i]) ids[i] = true;                            // control-interface holds: same treatment as neuralgrid's
        for (int i = 0; i < 128; i++) if (ids[i]) { int c = engCode(i); if (c >= 0) eng[c] = true; else want[i] = true; }
        for (int i = 0; i < 128; i++) if (want[i] != applied_[i]) { applied_[i] = want[i]; out_.ev(want[i] ? pmorhc::HE_FX_ON : pmorhc::HE_FX_OFF, (uint16_t)i, 0.f); }
        // pads whose core effect scales with the FSR amount (s = max(FSR, bank amt) in fx_v2.cpp) are inert at FSR 0: a pad press with no CC64 squeeze did nothing (ISO-LO/MD/HI, OCT+/-, SHUF, FREEZ).
        // While one is held the engine floors the FSR at 0.6; neuralgrid's own CC64 (when higher) wins. DRONE mixes by the LIDAR value: held = lidar 0.7.
        // 2026-12-10 audit (fx_audit slotf, diff vs dry at CC64 = 0 / 127): DSTRY 0.003 / 0.449 (a bit-crush at s = 0 is 8-bit: inert), LPF 0.09 / 0.40 (cutoff stays open), HAAS 0.11 / 0.28, PONG 0.25 / 0.75, DIST 0.39 / 0.76,
        // CRUSH, VIBRA, WASH likewise weak without a squeeze: same floor as the pads above.
        const bool needF = ids[24] || ids[25] || ids[26] || ids[48] || ids[49] || ids[66] || ids[85] || ids[95] || ids[50] || ids[72] || ids[39] || ids[34] || ids[14] || ids[7] || ids[40] || ids[13], drone = ids[84];
        if (needF != needFsr_) { needFsr_ = needF; fsrSync(); }
        if (drone != drone_) { drone_ = drone; out_.ev(pmorhc::HE_CTL, 2, drone ? 0.7f : 0.f); }
        for (int c = 0; c < 9; c++) if (eng[c] != engApplied_[c]) { engApplied_[c] = eng[c]; out_.ev(EX_PAD, (uint16_t)c, eng[c] ? 1.f : 0.f); }
    }
    void fsrSync() {
        float t = haveBase_ ? base_ : 0.f; if (needFsr_ && t < 0.6f) t = 0.6f;       // CC64 (the grid already substitutes a touched softpot into it)
        if (t != lastFsr_ && (lastFsr_ >= 0.f || t > 0.f)) { lastFsr_ = t; out_.ev(EX_FSR, 0, t); }
    }
    // Demiurge's canonical tempo wire (demiurge-transport.h): ch16 CC120 MSB + CC121 LSB, bpm = 40 + w * 360 / 16383
    void tempoWire(int kind, int d1, int d2) {
        if (!followClock || kind != 0xB0) { ignored++; return; }
        if (d1 == 120) tmsb_ = d2;
        else if (d1 == 121 && tmsb_ >= 0) { int w = (tmsb_ << 7) | d2; out_.ev(EX_BPM, 0, (float)(40.0 + (double)w * 360.0 / 16383.0)); }
        else ignored++;
    }
};

}  // namespace neptr

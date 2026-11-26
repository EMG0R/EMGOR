// test_body.cpp -- PMOR body + neuralgrid on ONE engine (PMOR_BODY.md). Simulated PMOR (pmor_sim_pty over a pty, never a real tty) + a simulated neuralgrid stream, interleaved.
//   usage: test_body [PMOR_SIM_PTY]     without the sim path only the pure part runs (router / core / BodySync); with it the CDC part runs too.
//   pure part:  C3 cross-source double-trigger guard, C5 PMOR-gone perform reset, C4 FSR = max(PMOR ch6 CC1, neuralgrid CC64), C1 BPM/CLKLEAD ownership, C2 algo / patch-load / FX-latch
//               precedence, hot-plug stress (random interleave, both sources vanish -> silence), BodySync (TEMPO dedup, JOIN conditions + position, master guard), resync-storm timing.
//   CDC part:   the real CdcHost + SlotWire + BodySync wired exactly as run_rt.h does it, against the simulator: TEMPO reaches PMOR, JOIN at a 16th with wake latency, PMOR BPM never
//               reaches the grid, remembered state is never pushed back (0 SET_PARAM), PMOR value wins over a restored one, unplug/replug, Teensy never opened.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <unistd.h>
#include <fcntl.h>
#include <signal.h>
#include <sys/wait.h>
#include <chrono>
#include <thread>
#include <vector>
#include <algorithm>
#include <string>
#include "ng_router.h"
#include "body_sync.h"
#include "cdc_host.h"
#include "slotwire.h"
#include "state_store.h"

using namespace neptr; using namespace pmorhc;
static int pass = 0, fail = 0;
#define CHECK(c, ...) do { if (c) pass++; else { fail++; printf("  FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); fflush(stdout); } } while (0)

struct Rec : EvSink {
    struct E { uint8_t t; uint16_t id; float v; };
    std::vector<E> e;
    bool ev(uint8_t t, uint16_t id, float v) override { e.push_back({t, id, v}); return true; }
    int count(uint8_t t, int id = -1) const { int n = 0; for (auto& x : e) if (x.t == t && (id < 0 || x.id == id)) n++; return n; }
    void clear() { e.clear(); }
};
static const uint16_t ALGO = (uint16_t)((PD_SYNTH << 10) | 256);
static int64_t g_now = 0; static int64_t fakeNow() { return g_now; }
static void on(Router& r, int ch, int n, int v = 100) { r.in(0x90 | (ch - 1), n, v); }
static void off(Router& r, int ch, int n) { r.in(0x80 | (ch - 1), n, 0); }
static void cc(Router& r, int ch, int c, int v) { r.in(0xB0 | (ch - 1), c, v); }
static void blocks(EngineCore& c, int n) { float L[BLOCK], R[BLOCK]; for (int i = 0; i < n; i++) c.renderBlock(L, R, BLOCK); }
static double rmsBlocks(EngineCore& c, int n) { float L[BLOCK], R[BLOCK]; double s = 0; size_t k = 0; for (int i = 0; i < n; i++) { c.renderBlock(L, R, BLOCK); for (int j = 0; j < BLOCK; j++) { s += (double)L[j] * L[j] + (double)R[j] * R[j]; k += 2; } } return k ? sqrt(s / k) : 0; }
static void sh(const std::string& cmd) { if (system(cmd.c_str()) != 0) { /* best effort */ } }
static bool loadTable(Router& r) { std::string err; bool ok = r.loadMap(NEPTR_FXMAP, &err); if (!ok) printf("fxmap: %s\n", err.c_str()); return ok; }
static float pget(uint16_t id) { float v = -1e9f; pmorParamGet(id, &v); return v; }

// ---------------------------------------------------------------- C3: the same voice struck by both sources
static void test_coalesce() {
    printf("[C3 cross-source double trigger]\n");
    Rec s; Router r(s); r.coalesceMs = 8; r.nowFn = fakeNow;
    g_now = 1000; on(r, 1, 36); g_now = 1003; on(r, 9, 36);
    CHECK(s.count(HE_DRUM, 0) == 1 && r.coalesced == 1, "PMOR ch1 pad0 then neuralgrid ch9 note 36 (3 ms later) = ONE hit (%d, coalesced %llu)", s.count(HE_DRUM, 0), r.coalesced);
    g_now = 1020; on(r, 9, 36); CHECK(s.count(HE_DRUM, 0) == 2, "20 ms after the first: a new hit");
    g_now = 1025; on(r, 9, 36); CHECK(s.count(HE_DRUM, 0) == 3, "same source twice inside the window (5 ms): never coalesced (a roll is a roll)");
    g_now = 2000; on(r, 9, 37); g_now = 2005; on(r, 1, 37); CHECK(s.count(HE_DRUM, 1) == 1, "neuralgrid first, PMOR 5 ms later: still one hit");
    g_now = 3000; on(r, 1, 38); g_now = 3001; on(r, 9, 39); CHECK(s.count(HE_DRUM, 2) == 1 && s.count(HE_DRUM, 3) == 1, "different pads inside the window both fire");
    g_now = 3100; on(r, 3, 36); g_now = 3101; on(r, 9, 36); CHECK(s.count(HE_SMP, 0) == 1 && s.count(HE_DRUM, 0) == 4, "PMOR ch3 (sampler) is not a drum pad: never coalesced with ch9");
    // synth: same note, both hold it
    s.clear(); g_now = 4000; on(r, 2, 60); g_now = 4004; on(r, 11, 60);
    CHECK(s.count(HE_SYN_ON, 60) == 1, "same synth note struck by both within 8 ms = one voice (%d)", s.count(HE_SYN_ON, 60));
    off(r, 2, 60); CHECK(s.count(HE_SYN_OFF, 60) == 0, "PMOR lets go: neuralgrid still holds the single voice");
    off(r, 11, 60); CHECK(s.count(HE_SYN_OFF, 60) == 1, "the last holder releases it");
    g_now = 5000; on(r, 11, 62); g_now = 5004; on(r, 2, 62); off(r, 11, 62); off(r, 2, 62); CHECK(s.count(HE_SYN_ON, 62) == 1 && s.count(HE_SYN_OFF, 62) == 1, "reverse order: one voice, one release");
    g_now = 6000; on(r, 2, 64); g_now = 6050; on(r, 11, 64); CHECK(s.count(HE_SYN_ON, 64) == 2, "50 ms apart: the second strike re-attacks the held note");
    off(r, 2, 64); off(r, 11, 64);
    // sourceGone forgets the window; coalesce off = the old behaviour
    s.clear(); g_now = 7000; on(r, 1, 40); r.sourceGone(SRC_PMOR); g_now = 7001; on(r, 9, 40); CHECK(s.count(HE_DRUM, 4) == 2, "PMOR gone: the next neuralgrid hit is never swallowed by a ghost");
    { Rec q; Router r0(q); r0.nowFn = fakeNow; g_now = 9000; on(r0, 1, 36); g_now = 9001; on(r0, 9, 36); CHECK(q.count(HE_DRUM, 0) == 2, "coalesce_ms = 0 (Router default): both fire, as before"); }
}

// ---------------------------------------------------------------- C5: PMOR leaves; its perform state must not stay latched in the engine
static void test_perf_reset() {
    printf("[C5 PMOR gone: ch6 perform state back to defaults]\n");
    EngineCore c; c.boot(true); Router r(c); loadTable(r);
    cc(r, 6, 2, 0); cc(r, 6, 3, 127); cc(r, 6, 35, 127); cc(r, 6, 4, 0); cc(r, 6, 8, 127); cc(r, 6, 11, 100); cc(r, 6, 12, 1); cc(r, 6, 1, 100); blocks(c, 4);
    CHECK(fx.tilt_t == 0.f && syn.perf_octave > 1.9f && syn.perf_env_macro == 0.f && fx.perf_up > 0.99f && fx.perf_left > 0.7f && fx.perf_engine == 1 && fabsf(fx.ext_fsr - 100 / 127.f) < 1e-6f,
          "PMOR perform state applied (tilt %.2f oct %.2f env %.2f up %.2f left %.2f eng %d fsr %.3f)", fx.tilt_t, syn.perf_octave, syn.perf_env_macro, fx.perf_up, fx.perf_left, fx.perf_engine, fx.ext_fsr);
    r.sourceGone(SRC_PMOR); blocks(c, 4);
    CHECK(fx.tilt_t == 1.f && syn.perf_octave == 0.f && syn.perf_env_macro == 0.5f && fx.perf_up == 0.f && fx.perf_right == 0.f && fx.perf_down == 0.f && fx.perf_left == 0.f && fx.perf_engine == 0xFF && fx.ext_fsr == 0.f,
          "after PMOR left: tilt %.2f oct %.2f env %.2f up %.2f left %.2f eng %d fsr %.3f = boot defaults", fx.tilt_t, syn.perf_octave, syn.perf_env_macro, fx.perf_up, fx.perf_left, fx.perf_engine, fx.ext_fsr);
    cc(r, 6, 3, 64); cc(r, 6, 35, 0); blocks(c, 2); CHECK(fabsf(syn.perf_octave) < 1e-3f, "after replug the octave CC pair starts from the neutral 14 bit state (%.4f)", syn.perf_octave);
    // neuralgrid's FSR survives PMOR leaving
    cc(r, 15, 64, 127); blocks(c, 120); const float held = fx.ext_fsr; r.sourceGone(SRC_PMOR); blocks(c, 4);
    CHECK(held > 0.99f && fx.ext_fsr > 0.99f, "neuralgrid FSR (CC64 127) is not cleared by PMOR leaving (%.3f -> %.3f)", held, fx.ext_fsr);
}

// ---------------------------------------------------------------- C4: one FSR amount macro, two writers
static void test_fsr_max() {
    printf("[C4 FSR amount = max(PMOR ch6 CC1, neuralgrid CC64 / macros)]\n");
    EngineCore c; c.boot(true); Router r(c); loadTable(r);
    cc(r, 6, 1, 100); blocks(c, 4); const float pm = 100 / 127.f; CHECK(fabsf(fx.ext_fsr - pm) < 1e-6f, "PMOR alone: %.4f", fx.ext_fsr);
    cc(r, 15, 64, 30); blocks(c, 200); CHECK(fabsf(fx.ext_fsr - pm) < 1e-4f, "neuralgrid CC64 30 (0.236) under PMOR 0.787: stays at PMOR's (%.4f)", fx.ext_fsr);
    cc(r, 15, 64, 127); blocks(c, 200); CHECK(fabsf(fx.ext_fsr - 1.f) < 1e-3f, "neuralgrid CC64 127 wins: %.4f", fx.ext_fsr);
    cc(r, 15, 64, 0); blocks(c, 300); CHECK(fabsf(fx.ext_fsr - pm) < 1e-4f, "neuralgrid lets go: the amount falls to PMOR's held 0.787, not to 0 (%.4f)", fx.ext_fsr);
    cc(r, 6, 1, 0); blocks(c, 4); CHECK(fx.ext_fsr == 0.f, "PMOR lets go: 0 (%.4f)", fx.ext_fsr);
    cc(r, 15, 64, 90); blocks(c, 200); cc(r, 6, 1, 127); blocks(c, 200); CHECK(fabsf(fx.ext_fsr - 1.f) < 1e-3f, "PMOR 1.0 over neuralgrid 0.71 while neuralgrid owns the macro: 1.0 (%.4f)", fx.ext_fsr);
    cc(r, 6, 1, 20); blocks(c, 200); CHECK(fabsf(fx.ext_fsr - 90 / 127.f) < 1e-3f, "PMOR drops to 0.157: neuralgrid's 0.709 shows (%.4f)", fx.ext_fsr);
}

// ---------------------------------------------------------------- C1/C2: ownership and precedence
static void test_ownership() {
    printf("[C1 tempo / lead ownership, C2 algo / patch load / FX latch precedence]\n");
    { EngineCore c; c.boot(true); c.dropBpmParam = true; c.lockOn = true; c.baseLeadMs = 2.f; c.reseed(0);
      const float b0 = clk.bpm; c.queue(HE_PARAM, EngineCore::ID_BPM, 77.f); blocks(c, 2);
      CHECK(fabsf(clk.bpm - b0) < 1e-6f && c.bpmDropped == 1, "PMOR BPM param dropped while Demiurge owns the tempo (clk %.2f, dropped %u)", clk.bpm, c.bpmDropped.load());
      c.queue(EX_BPM, 0, 131.f); blocks(c, 2); CHECK(fabsf(clk.bpm - 131.f) < 0.02f, "Demiurge tempo wire still applies (%.3f)", clk.bpm);
      c.queue(HE_PARAM, EngineCore::ID_BPM, 99.f); blocks(c, 2); CHECK(fabsf(clk.bpm - 131.f) < 0.02f, "and PMOR cannot move it afterwards (%.3f)", clk.bpm);
      c.queue(HE_PARAM, EngineCore::ID_CLKLEAD, 5.f); CHECK(fabsf(c.lock.leadMs - 7.f) < 1e-6f, "PMOR CLKLEAD 5 + conf lead 2 = 7 ms (%.1f)", c.lock.leadMs);
      c.queue(HE_PARAM, EngineCore::ID_CLKLEAD, -30.f); CHECK(fabsf(c.lock.leadMs + 20.f) < 1e-6f, "clamped to -20 (%.1f)", c.lock.leadMs);
      static float hooked = 0; c.onBpm = [](float b) { hooked = b; }; c.queue(EX_BPM, 0, 120.f); CHECK(hooked == 120.f, "onBpm hook sees the tempo (%.1f)", hooked);
      c.dropBpmParam = false; c.queue(HE_PARAM, EngineCore::ID_BPM, 88.f); blocks(c, 2); CHECK(fabsf(clk.bpm - 88.f) < 0.02f, "dropBpmParam off (follow_clock = off): PMOR BPM applies (%.2f)", clk.bpm); }
    { EngineCore c; c.boot(true); Router r(c); loadTable(r); c.reseed(0);
      c.queue(HE_PARAM, ALGO, 3); blocks(c, 2); CHECK(pget(ALGO) == 3.f, "PMOR algo knob (CDC P push) -> THIEF..: 3");
      r.in(0xC0 | 10, 5, 0); blocks(c, 2); CHECK(pget(ALGO) == 5.f, "neuralgrid PC 5 afterwards: last writer wins (%g)", pget(ALGO));
      c.queue(HE_PARAM, ALGO, 6); blocks(c, 2); CHECK(pget(ALGO) == 6.f, "PMOR knob after that: wins again (%g)", pget(ALGO));
      cc(r, 15, 27, 127); blocks(c, 2); const uint16_t FX5 = (uint16_t)((PD_FX << 10) | 5); CHECK(pget(FX5) == 1.f, "neuralgrid latches slot 27 = FX 5");
      // PMOR patch load = GET_PARAMS dump of everything, including FX engage = 0 and the algo of the new patch
      for (size_t i = 0; i < pmorSchemaCount(); i++) { const PmorParamDesc* d = pmorSchemaAt(i); float v = d->def; if (d->id == ALGO) v = 1.f; c.queue(HE_PARAM, d->id, v); }
      blocks(c, 8); CHECK(pget(ALGO) == 1.f, "PMOR patch load: its algo (1) replaces neuralgrid's (rule C2: a patch load is PMOR's decision)");
      CHECK(pget(FX5) == 1.f, "PMOR patch load does NOT drop neuralgrid's FX latch (engage is owned by ch5 / ch15, never by the param dump)");
      cc(r, 15, 27, 0); blocks(c, 2); CHECK(pget(FX5) == 0.f, "neuralgrid releases it"); }
    { EngineCore c; c.boot(true); Router r(c); loadTable(r);       // a ch5 hold and a ch15 latch on the same FX: bank 1 behaves as on PMOR (one engage, last holder releases)
      cc(r, 5, 4, 127); cc(r, 15, 26, 127); blocks(c, 2); cc(r, 5, 4, 0); blocks(c, 2); CHECK(pget((uint16_t)((PD_FX << 10) | 4)) == 1.f, "PMOR REV released while neuralgrid slot 26 holds it: stays on");
      cc(r, 15, 26, 0); blocks(c, 2); CHECK(pget((uint16_t)((PD_FX << 10) | 4)) == 0.f, "both released: off"); }
}

// ---------------------------------------------------------------- hot-plug stress, both controllers, random interleave
static void test_stress() {
    printf("[hot-plug stress: PMOR + neuralgrid interleaved, random plug/unplug, everything vanishes -> silence]\n");
    EngineCore c; c.boot(true); c.reseed(0); Router r(c); loadTable(r); r.coalesceMs = 8; c.dropBpmParam = true;
    unsigned x = 12345; auto rnd = [&]() { x = x * 1664525u + 1013904223u; return x >> 8; };
    size_t sent = 0; float L[BLOCK], R[BLOCK]; bool finite = true; double worst = 0; int pmorIn = 1, ngIn = 1;
    for (int step = 0; step < 4000; step++) {
        for (int k = 0; k < 6; k++) {
            const unsigned a = rnd(); sent++;
            switch (a % 14) {
                case 0: if (pmorIn) on(r, 1, 36 + (a >> 4) % 16, 1 + (a >> 9) % 127); break;
                case 1: if (pmorIn) on(r, 2, 40 + (a >> 4) % 40); break;
                case 2: if (pmorIn) off(r, 2, 40 + (a >> 4) % 40); break;
                case 3: if (pmorIn) on(r, 3, 36 + (a >> 4) % 16); break;
                case 4: if (pmorIn) cc(r, 5, (a >> 4) % 128, (a >> 12) & 1 ? 127 : 0); break;
                case 5: if (pmorIn) cc(r, 6, 1 + (a >> 4) % 12, (a >> 12) % 128); break;
                case 6: if (ngIn) on(r, 9, 36 + (a >> 4) % 16, 1 + (a >> 9) % 127); break;
                case 7: if (ngIn) on(r, 11, 40 + (a >> 4) % 40); break;
                case 8: if (ngIn) off(r, 11, 40 + (a >> 4) % 40); break;
                case 9: if (ngIn) cc(r, 15, (a >> 4) % 65, (a >> 12) & 1 ? 127 : 0); break;
                case 10: if (ngIn) r.in(0xC0 | 10, (a >> 4) % 8, 0); break;
                case 11: c.queue(HE_PARAM, EngineCore::ID_BPM, 60.f + (a >> 4) % 100); break;
                case 12: if (a % 97 == 0) { r.sourceGone(SRC_PMOR); pmorIn = (a >> 12) & 1; } break;
                case 13: if (a % 89 == 0) { r.sourceGone(SRC_NG); ngIn = (a >> 12) & 1; } break;
            }
        }
        c.renderBlock(L, R, BLOCK); for (int i = 0; i < BLOCK; i++) { finite &= std::isfinite(L[i]) && std::isfinite(R[i]); double m = fabs(L[i]) > fabs(R[i]) ? fabs(L[i]) : fabs(R[i]); if (m > worst) worst = m; }
    }
    CHECK(finite, "finite output through %zu random events", sent); CHECK(worst > 0.01, "audible during the run (peak %.3f)", worst);
    r.sourceGone(SRC_PMOR); r.sourceGone(SRC_NG); for (int i = 0; i < 4; i++) { cc(r, 15, 64, 0); } for (int s2 = 0; s2 < 64; s2++) cc(r, 15, s2, 0); blocks(c, 48000 * 9 / BLOCK);
    CHECK(rmsBlocks(c, 48000 / BLOCK) < 1e-4, "both controllers gone: silent after the tails (no stuck notes, no latched FX)");
    CHECK(c.dropped == 0, "no event lost to a full queue (%u)", c.dropped.load());
}

// ---------------------------------------------------------------- BodySync
struct BS { BodySync b; std::vector<std::string> ev; int64_t t = 0; bool ready = true; std::vector<std::string> logs;
    BS() { b.nowFn = fakeNow; b.sendTempo = [this](double x) { char s[32]; snprintf(s, sizeof s, "T%.3f", x); ev.push_back(s); }; b.sendJoinPrep = [this]() { ev.push_back("P"); }; b.sendJoin = [this](int p) { ev.push_back("J" + std::to_string(p)); };
           b.linkReady = [this]() { return ready; }; b.log = [this](const std::string& s) { logs.push_back(s); }; }
    void status(int running, const char* mode = "STUDIO", const char* policy = "AUTO", const char* role = "follow") { std::map<std::string, std::string> m; m["running"] = std::to_string(running); m["mode"] = mode; m["role"] = role; m["policy"] = policy; m["cm"] = "0/0"; b.status(m); }
    void ticks(int n) { for (int i = 0; i < n; i++) { g_now += 20; b.clockEvent(BodySync::TICK); } }
    std::string joined() { std::string s; for (auto& e : ev) s += e + " "; return s; } };
static void test_bodysync() {
    printf("[BodySync: TEMPO, JOIN, master guard]\n");
    { BS s; g_now = 100000; s.b.bpm(124.f); s.b.bpm(124.f); s.b.bpm(124.0004f); s.b.bpm(125.f); CHECK(s.joined() == "T124.000 T125.000 ", "tempo: deduplicated to the 1/1000 BPM Client uses (%s)", s.joined().c_str()); s.b.bpm(10.f); s.b.bpm(500.f); CHECK(s.ev.size() == 2, "out-of-range tempo ignored"); }
    { BS s; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::START); s.ticks(1);               // tick 0 = boundary 0: prep
      CHECK(s.joined() == "P ", "first boundary after Start: joinPrep only (%s)", s.joined().c_str()); s.ticks(5); CHECK(s.joined() == "P ", "no JOIN inside the 16th"); s.ticks(1);
      CHECK(s.joined() == "P J1 ", "next 16th boundary (6 ticks later): JOIN with spp16 = 1 (%s)", s.joined().c_str());
      s.ticks(12); CHECK(s.joined() == "P J1 ", "not again inside retry window (4 s) even though STATUS still says running=0 (%s)", s.joined().c_str());
      s.b.joined(true, 1, "812"); s.ticks(400); CHECK(s.joined() == "P J1 ", "after an OK JOIN PMOR counts as running: nothing more"); }
    { BS s; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::START); s.ticks(7); g_now += 4100; s.status(0); s.ticks(12);
      CHECK(s.joined() == "P J1 P J3 ", "STATUS still running=0 after retryMs: a second attempt (%s)", s.joined().c_str()); }
    { BS s; g_now = 100000; s.status(1); s.b.clockEvent(BodySync::START); s.ticks(60); CHECK(s.ev.empty(), "PMOR already running (it got the Start itself): never joined"); }
    { BS s; g_now = 100000; s.status(0); s.ticks(60); CHECK(s.ev.empty(), "F8 flowing but no Start seen: transport unknown, nothing joined (wrong bar is worse)"); }
    { BS s; g_now = 100000; s.b.clockEvent(BodySync::START); s.ticks(60); CHECK(s.ev.empty(), "no STATUS yet: nothing"); }
    { BS s; g_now = 100000; s.status(0); g_now += 4000; s.b.clockEvent(BodySync::START); s.ticks(14); CHECK(s.ev.empty(), "stale STATUS (4 s): nothing"); }
    { BS s; g_now = 100000; s.status(0); s.ready = false; s.b.clockEvent(BodySync::START); s.ticks(60); CHECK(s.ev.empty(), "CDC link not READY: nothing"); s.ready = true; s.b.linkLost(); s.b.clockEvent(BodySync::TICK); s.ticks(60); CHECK(s.ev.empty(), "link lost clears the STATUS: nothing until a fresh one"); }
    { BS s; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::START); s.ticks(1); s.status(1); s.ticks(6); CHECK(s.joined() == "P ", "STATUS flipped to running between prep and JOIN: no JOIN (%s)", s.joined().c_str()); }
    { BS s; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::START); s.ticks(1); s.b.clockEvent(BodySync::STOP); s.ticks(12); CHECK(s.joined() == "P ", "Stop: no JOIN while Demiurge is stopped (%s)", s.joined().c_str()); }
    { BS s; g_now = 100000; s.b.clockEvent(BodySync::START); s.ticks(6 * 20); s.b.clockEvent(BodySync::STOP); s.status(0); s.b.clockEvent(BodySync::CONT); s.ticks(1); s.ticks(6); s.b.clockEvent(BodySync::TICK);
      CHECK(s.joined() == "P J21 ", "Continue resumes at the stop position (20 sixteenths in): JOIN 21 (%s)", s.joined().c_str()); }
    { BS s; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::SPP, 64); s.b.clockEvent(BodySync::CONT); s.ticks(1); s.ticks(6); CHECK(s.joined() == "P J65 ", "SPP 64 + Continue: JOIN 65 (%s)", s.joined().c_str()); }
    { BS s; g_now = 100000; s.status(0, "STUDIO", "AUTO", "master"); CHECK(s.b.masterWarns == 0, "policy AUTO: no warning even if the Client inferred role=master (no bus clock yet)");
      s.status(0, "STUDIO", "MASTER", "master"); CHECK(s.b.masterWarns == 1 && s.logs.size() == 1, "policy MASTER in STUDIO: one warning"); g_now += 3000; s.status(0, "STUDIO", "INTERNAL"); CHECK(s.b.masterWarns == 1, "rate limited (10 s)");
      g_now += 8000; s.status(0, "EDIT", "INTERNAL"); CHECK(s.b.masterWarns == 2, "and again after 10 s (INTERNAL in EDIT)"); g_now += 20000; s.status(0, "NEPTR", "MASTER"); CHECK(s.b.masterWarns == 2, "MASTER outside a STUDIO/EDIT session is normal: no warning"); }
    { BS s; s.b.enabled = false; g_now = 100000; s.status(0); s.b.clockEvent(BodySync::START); s.ticks(60); s.b.bpm(120); CHECK(s.ev.empty(), "body_sync = off: inert"); }
}

// ---------------------------------------------------------------- resync storm: a patch load dumps every schema param into the queue at once
static void test_storm() {
    printf("[burst cost on the audio thread: a PMOR patch load = every schema param + 16 sample slots at once]\n");
    auto now = []() { return std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now().time_since_epoch()).count(); };
    // 16 cached samples of the maximum length (2 s)
    char tmpl[] = "/tmp/neptr_storm_XXXXXX"; if (!mkdtemp(tmpl)) return; std::string D = tmpl; std::vector<std::string> files;
    for (int k = 0; k < 16; k++) { std::string f = D + "/s" + std::to_string(k) + ".aud"; FILE* fp = fopen(f.c_str(), "wb"); for (int i = 0; i < 96000; i++) { int16_t v = (int16_t)(8000 * sin(i * 0.01 * (k + 1))); fwrite(&v, 2, 1, fp); } fclose(fp); files.push_back(f); }
    struct Row { uint32_t pb, sb; double quiet, worst; int drain; };
    std::vector<Row> rows;
    for (uint32_t pb : {0u, 128u, 64u, 32u}) {
        EngineCore c; c.boot(true); c.reseed(0); c.paramBudget = pb; c.slotBudget = pb ? 1 : 0; float L[BLOCK], R[BLOCK];
        double quiet = 0; for (int i = 0; i < 300; i++) { double t = now(); c.renderBlock(L, R, BLOCK); t = now() - t; if (i > 20 && t > quiet) quiet = t; }
        size_t n = pmorSchemaCount(), q = 0; for (size_t i = 0; i < n; i++) { const PmorParamDesc* d = pmorSchemaAt(i); if (c.queue(HE_PARAM, d->id, d->def)) q++; }
        for (int k = 0; k < 16; k++) c.slots.post(k, files[k]);
        double worst = 0; int drain = 0; for (int i = 0; i < 400; i++) { double t = now(); c.renderBlock(L, R, BLOCK); t = now() - t; if (t > worst) worst = t; if (c.pendingParams() == 0 && c.slots.any.load() == 0 && !drain) drain = i + 1; }
        rows.push_back({pb, pb ? 1u : 0u, quiet, worst, drain});
        printf("  budget params/slots per block = %u/%u: %zu params + 16 slots queued; worst quiet block %.0f us, worst block during the burst %.0f us, burst drained in %d blocks (%.1f ms)\n", pb, pb ? 1u : 0u, q, quiet, worst, drain, drain * 64 / 48.0);
        CHECK(q == n && c.dropped == 0, "the whole dump fits the queue (%zu of %zu, dropped %u)", q, n, c.dropped.load());
    }
    sh("rm -rf " + D);
    CHECK(rows[0].worst > 1333.0 || rows[0].worst > 2 * rows[1].worst, "unbudgeted burst: %.0f us in one block (budget 1333 us): this is why `run` bounds it", rows[0].worst);
    CHECK(rows[1].worst < 700.0, "run's budget (128 params + 1 slot per block): worst burst block %.0f us < 700 us (half of a 1333 us block)", rows[1].worst);
    CHECK(rows[1].drain > 0 && rows[1].drain * 64 / 48.0 < 40.0, "and the burst is fully applied within 40 ms (%d blocks)", rows[1].drain);
}

// ======================================================================= CDC part (needs the pty simulator)
static std::string R;
static uint32_t nowMs() { return (uint32_t)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
static pid_t simPid; static FILE *simIn, *simOut;
static std::string simLine(const char* prefix) { char b[512]; while (fgets(b, sizeof b, simOut)) { if (!strncmp(b, prefix, strlen(prefix))) { std::string s = b; while (!s.empty() && s.back() == '\n') s.pop_back(); return s; } } return ""; }
static void simCmd(const std::string& c) { fprintf(simIn, "%s\n", c.c_str()); fflush(simIn); }
static std::string simQ() { simCmd("q"); return simLine("Q "); }
static std::string field(const std::string& l, const char* k) { size_t p = l.find(std::string(" ") + k + "="); if (p == std::string::npos) return ""; p += strlen(k) + 2; return l.substr(p, l.find(' ', p) - p); }
static void startSim(const char* bin) {
    int a[2], b[2]; if (pipe(a) || pipe(b)) { perror("pipe"); exit(1); }
    simPid = fork(); if (!simPid) { dup2(a[0], 0); dup2(b[1], 1); close(a[1]); close(b[0]); execl(bin, bin, (char*)nullptr); _exit(127); }
    close(a[0]); close(b[1]); simIn = fdopen(a[1], "w"); simOut = fdopen(b[0], "r");
}
static EngineCore* g_core = nullptr;
static bool waitFor(std::function<bool()> p, int ms) { uint32_t t0 = nowMs(); float L[BLOCK], Rr[BLOCK]; while (nowMs() - t0 < (uint32_t)ms) { g_core->renderBlock(L, Rr, BLOCK); if (p()) return true; usleep(1333); } g_core->renderBlock(L, Rr, BLOCK); return p(); }

static void test_cdc(const char* simBin) {
    printf("[CDC part: real CdcHost + SlotWire + BodySync (as run_rt.h wires them) against the simulated PMOR on a pty]\n");
    char tmpl[] = "/tmp/neptr_body_XXXXXX"; if (!mkdtemp(tmpl)) { perror("mkdtemp"); return; } R = tmpl;
    static EngineCore core; g_core = &core; core.boot(true); core.reseed(0); core.dropBpmParam = true; core.lockOn = true; core.baseLeadMs = 0.f;
    startSim(simBin); std::string pty = simLine("PTY ").substr(4);
    // fake USB tree: PMOR (cafe, named) on ttyACM9 + a Teensy (16c0) whose tty is a dangling link (opening it would fail loudly) + a second cafe device that does not call itself PMOR
    sh("mkdir -p " + R + "/sys/devices/usb1/1-1/1-1:1.0 " + R + "/sys/devices/usb1/1-2/1-2:1.0 " + R + "/sys/devices/usb1/1-3/1-3:1.0 " + R + "/sys/class/tty/ttyACM9 " + R + "/sys/class/tty/ttyACM3 " + R + "/sys/class/tty/ttyACM5 " + R + "/dev/serial/by-id");
    sh("echo cafe > " + R + "/sys/devices/usb1/1-1/idVendor; echo 'Pocket OpGorator' > " + R + "/sys/devices/usb1/1-1/product; echo 16c0 > " + R + "/sys/devices/usb1/1-2/idVendor; echo cafe > " + R + "/sys/devices/usb1/1-3/idVendor; echo 'Other Project' > " + R + "/sys/devices/usb1/1-3/product");
    sh("ln -sfn " + R + "/sys/devices/usb1/1-1/1-1:1.0 " + R + "/sys/class/tty/ttyACM9/device; ln -sfn " + R + "/sys/devices/usb1/1-2/1-2:1.0 " + R + "/sys/class/tty/ttyACM3/device; ln -sfn " + R + "/sys/devices/usb1/1-3/1-3:1.0 " + R + "/sys/class/tty/ttyACM5/device");
    sh("ln -sfn " + pty + " " + R + "/dev/ttyACM9; ln -sfn ../../ttyACM9 " + R + "/dev/serial/by-id/usb-EMGOR_SYNTH_Pocket_OpGorator_004700493333511832383435-if02");
    sh("ln -sfn " + R + "/dev/NOSUCH_TEENSY " + R + "/dev/ttyACM3; ln -sfn ../../ttyACM3 " + R + "/dev/serial/by-id/usb-Teensyduino_Teensy_MIDI_19910760-if00; ln -sfn " + R + "/dev/NOSUCH_OTHER " + R + "/dev/ttyACM5");
    { auto v = findPmorPorts(R); CHECK(v.size() == 1 && v[0].tty == "ttyACM9" && v[0].product == "Pocket OpGorator", "two cafe devices + a Teensy: only the one that names itself PMOR (%zu)", v.size()); }

    static CdcHost host; host.port = "auto"; host.root = R; auto& c = host.client();
    static SlotWire wire(c, core, R + "/cache");
    static BodySync body; body.enabled = true; static std::vector<std::string> logs; body.log = [](const std::string& s) { logs.push_back(s); };
    static int setParams = 0, synced = 0; static std::vector<std::pair<std::string, uint32_t>> txJoin;
    static std::vector<double> joinLat; static uint32_t joinCallAt = 0;
    core.onBpm = [](float b) { body.bpm(b); };
    body.sendTempo = [](double b) { host.setTempo(b); }; body.sendJoinPrep = []() { host.joinPrep(); };
    body.sendJoin = [](int spp) { joinCallAt = nowMs(); host.join(spp); };
    body.linkReady = []() { return host.state.load() == pmorhost::Client::READY; };
    c.onStatus = [](const std::map<std::string, std::string>& m) { body.status(m); };
    c.onJoin = [](bool ok, int spp, const std::string& t) { body.joined(ok, spp, t); };
    c.send = [](const std::string& s) { if (s.find(" SET_PARAM ") != std::string::npos) setParams++; if (s.find(" JOIN ") != std::string::npos && joinCallAt) { joinLat.push_back((double)(nowMs() - joinCallAt)); joinCallAt = 0; } };
    c.onSynced = []() { synced++; };
    host.log = [](const std::string& s) { logs.push_back("cdc: " + s); };

    // remembered state from "yesterday": algo 2 (neuralgrid PC) + a PMOR-owned value; it must NOT travel to PMOR, and PMOR's own value must replace it
    const uint16_t VOL = pmorParamId(PD_SYNTH, 257); float simVol = 0; { std::string q = simQ(); simVol = (float)atof(field(q, "val").substr(field(q, "val").find(':') + 1).c_str()); }
    core.queue(HE_PARAM, ALGO, 2.f); core.queue(HE_PARAM, VOL, simVol > 0.5f ? 0.1f : 0.9f); blocks(core, 2);

    host.start();
    CHECK(waitFor([&] { return host.state == pmorhost::Client::READY && synced >= 1; }, 8000), "READY + synced (state %d)", host.state.load());
    CHECK(setParams == 0, "connect + full resync sent 0 SET_PARAM although the engine held remembered params (%d): the host never pushes state to PMOR", setParams);
    waitFor([&] { return fabsf(pget(VOL) - simVol) < 1e-4f; }, 1500); CHECK(fabsf(pget(VOL) - simVol) < 1e-4f, "PMOR's value replaced the remembered one (engine %.4f, PMOR %.4f)", pget(VOL), simVol);

    // TEMPO: Demiurge's wire -> PMOR (the sim records the seed)
    core.queue(EX_BPM, 0, 118.f); waitFor([&] { return false; }, 300); { std::string q = simQ(); CHECK(field(q, "seeded") == "118000", "TEMPO 118000 reached PMOR (%s)", q.c_str()); }
    core.queue(EX_BPM, 0, 131.5f); waitFor([&] { return false; }, 300); { std::string q = simQ(); CHECK(field(q, "seeded") == "131500", "tempo change follows (%s)", field(q, "seeded").c_str()); }

    // PMOR's own BPM never reaches the grid (sim: edit BPM -> P push)
    { const float before = clk.bpm; simCmd("edit " + std::to_string(EngineCore::ID_BPM) + " 99"); waitFor([&] { return false; }, 500); blocks(core, 4);
      CHECK(fabsf(clk.bpm - before) < 1e-3f && fabsf(clk.bpm - 99.f) > 1.f, "PMOR BPM 99 pushed over CDC: the engine grid stays at %.2f (dropped %u)", clk.bpm, core.bpmDropped.load()); }
    // a PMOR knob edit does arrive (P push -> engine)
    { simCmd("edit " + std::to_string(VOL) + " 0.321"); CHECK(waitFor([&] { return fabsf(pget(VOL) - 0.321f) < 1e-3f; }, 1500), "PMOR knob move (P push) reaches the engine (%.4f)", pget(VOL)); CHECK(setParams == 0, "and is not echoed back (%d SET_PARAM)", setParams); }

    // JOIN at a Demiurge 16th: the sim's STATUS says running=0 forever, which is exactly "PMOR connected while Demiurge plays"
    waitFor([&] { return false; }, 2600);                                   // STATUS poll every 2 s while idle: make sure a fresh running=0 is known
    body.clockEvent(BodySync::START);
    for (int i = 0; i < 60 && !(body.joinsSent.load() && !joinLat.empty()); i++) { body.clockEvent(BodySync::TICK); waitFor([] { return false; }, 20); }          // ~20 ms per tick
    waitFor([&] { return false; }, 200);
    { std::string q = simQ(); CHECK(body.joinsSent.load() == 1, "one JOIN sent (%u)", body.joinsSent.load()); CHECK(field(q, "joins") == "1" && field(q, "lastjoin") == "1", "PMOR got JOIN spp16=1 (%s)", q.c_str());
      printf("  JOIN host latency (call -> frame written): %.0f ms\n", joinLat.empty() ? -1.0 : joinLat[0]);
      CHECK(!joinLat.empty() && joinLat[0] <= 4.0, "JOIN left the host within %.0f ms of the 16th boundary (eventfd wake; a bare 10 ms poll slice would not)", joinLat.empty() ? -1.0 : joinLat[0]); }

    // patch load on PMOR while neuralgrid has set the algo and latched an FX: PMOR's patch wins the algo, neuralgrid's latch survives, still nothing pushed to PMOR
    { Router rt(core); loadTable(rt); const uint16_t FX5 = (uint16_t)((PD_FX << 10) | 5);
      rt.in(0xC0 | 10, 5, 0); cc(rt, 15, 27, 127); blocks(core, 4); CHECK(pget(ALGO) == 5.f && pget(FX5) == 1.f, "neuralgrid: PC 5 + FX 5 latched (algo %g)", pget(ALGO));
      const int p0 = synced; simCmd("patch 7");
      CHECK(waitFor([&] { return synced > p0; }, 8000), "PMOR changed patch: PATCH_CHANGED -> GET_PATCH -> synced");
      waitFor([&] { return false; }, 200); CHECK(pget(ALGO) != 5.f, "PMOR's patch algo replaced neuralgrid's PC (algo %g, rule C2)", pget(ALGO));
      CHECK(pget(FX5) == 1.f, "neuralgrid's FX latch survived the patch load"); CHECK(setParams == 0, "patch load: 0 SET_PARAM (%d)", setParams); }

    // unplug: link lost, no JOIN while down, nothing stuck; replug: full resync, TEMPO again
    simCmd("unplug"); simLine("UNPLUGGED");
    CHECK(waitFor([&] { return host.state != pmorhost::Client::READY; }, 8000), "link lost on unplug"); body.linkLost();
    const uint32_t sentBefore = body.joinsSent.load(); for (int i = 0; i < 40; i++) { body.clockEvent(BodySync::TICK); waitFor([] { return false; }, 5); } CHECK(body.joinsSent.load() == sentBefore, "no JOIN while PMOR is down");
    simCmd("replug"); std::string pty2 = simLine("PTY ").substr(4); sh("ln -sfn " + pty2 + " " + R + "/dev/ttyACM9");
    synced = 0; CHECK(waitFor([&] { return host.state == pmorhost::Client::READY && synced >= 1; }, 10000), "replug: READY again + full resync");
    core.queue(EX_BPM, 0, 140.f); waitFor([&] { return false; }, 400); { std::string q = simQ(); CHECK(field(q, "seeded") == "140000", "TEMPO after replug (%s)", field(q, "seeded").c_str()); }
    CHECK(setParams == 0, "still 0 SET_PARAM across unplug/replug (%d)", setParams);
    for (auto& l : logs) if (l.find("WARNING") != std::string::npos) { CHECK(false, "unexpected guard warning: %s", l.c_str()); }
    host.stop(); simCmd("quit"); int st; waitpid(simPid, &st, 0); sh("rm -rf " + R);
}

int main(int argc, char** argv) {
    test_coalesce(); test_perf_reset(); test_fsr_max(); test_ownership(); test_bodysync(); test_stress(); test_storm();
    if (argc > 1) test_cdc(argv[1]); else printf("[CDC part skipped: no simulator path]\n");
    printf("test_body: %d passed, %d failed\n", pass, fail);
    return fail ? 1 : 0;
}

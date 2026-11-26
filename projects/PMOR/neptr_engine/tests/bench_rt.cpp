// bench_rt.cpp -- worst-case render cost of the engine path at 256 frames (the live JACK period), offline, one scenario per process (pmor_core is process-global).
//   bench_rt SCENARIO   SCENARIO = idle | play | slot:N | slots | macros:A | all
//     idle   no input                     play   fixed musical input (drums ch9 + two-note arpeggio ch11, 120 BPM), no FX
//     slot:N play + ch15 CC N held        slots  play + all 64 slots held at once (worst FX stack the grid can ask for)
//     macros:A  play + CC112-115 at the extremes, A = 0 (113 low = slow-down, 114 low = crush) or 1 (113 high = chorus, 114 high = dist); 112 = 127, 115 = 127 (rate 2) / 0 (rate 0.5) by A
//     all    dense: 16 drum pads every 16th + 12 held synth notes re-struck, all 64 slots, all macros (A = 1)
// Prints: scenario mean/p50/p99/p99.9/max in microseconds and as % of the 256-frame budget (5333 us), plus peak output.
// Same configuration as `pmor-engine run` (rev_gate, dropBpmParam, param/slot budgets, coalesce 8 ms, lock on), minus JACK/ALSA. Timing = wall clock around EngineCore::process(), as rtProcess() does.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <vector>
#include <string>
#include <algorithm>
#include "ng_router.h"
#include "engine_defaults.h"

using namespace neptr;
static int64_t g_ms = 0; static int64_t fakeNow() { return g_ms; }
struct Msg { int64_t at; int st, d1, d2; };
static double nowUs() { struct timespec t; clock_gettime(CLOCK_MONOTONIC_RAW, &t); return t.tv_sec * 1e6 + t.tv_nsec * 1e-3; }

int main(int argc, char** argv) {
    if (argc < 2) { fprintf(stderr, "usage: bench_rt idle|play|slot:N|slots|macros:A|all\n"); return 2; }
    const std::string sc = argv[1]; const int SR_ = 48000, NF = 256, TOTAL = 8 * SR_, WARM = SR_ / 2 / NF;
    static EngineCore core; core.boot(true); core.revGate = true; core.dropBpmParam = true; core.paramBudget = 128; core.slotBudget = 1; core.lockOn = true;
    applyEngineDefaults(core);
    static Router router(core); router.followClock = true; router.coalesceMs = 8; router.nowFn = &fakeNow;
    std::string err; if (!router.loadMap(NEPTR_FXMAP, &err)) { fprintf(stderr, "fxmap: %s\n", err.c_str()); return 2; }
    std::vector<Msg> m;
    const int beat = SR_ / 2;
    if (sc != "idle") for (int b = 0; b < 17; b++) {
        const int t = b * beat;
        m.push_back({t, 0x98, b % 2 == 0 ? 44 : 46, 120}); m.push_back({t, 0x98, 38, 90}); m.push_back({t + beat / 2, 0x98, 38, 70});
        static const int arp[4] = {48, 55, 60, 63}; const int n = arp[b % 4];
        m.push_back({t, 0x9A, n, 100}); m.push_back({t + beat * 3 / 4, 0x8A, n, 0}); m.push_back({t + beat / 2, 0x9A, n + 12, 90}); m.push_back({t + beat / 2 + beat / 4, 0x9A, n + 12, 0});
    }
    const int T_ON = 1 * SR_;
    if (sc.rfind("slot:", 0) == 0) m.push_back({T_ON, 0xBE, atoi(sc.c_str() + 5), 127});
    if (sc == "slots" || sc == "all") for (int s = 0; s < 64; s++) m.push_back({T_ON + s * 8, 0xBE, s, 127});
    if (sc.rfind("macros:", 0) == 0 || sc == "all") {
        const int a = sc == "all" ? 1 : atoi(sc.c_str() + 7);
        m.push_back({T_ON, 0xBE, 112, 127}); m.push_back({T_ON, 0xBE, 113, a ? 127 : 0}); m.push_back({T_ON, 0xBE, 114, a ? 127 : 0}); m.push_back({T_ON, 0xBE, 115, a ? 127 : 0});
    }
    if (sc == "all") {                                          // dense: every 16th all 16 drum pads, a held 12-note chord re-struck every beat
        const int st = beat / 4;
        for (int t = 0; t < TOTAL; t += st) for (int p = 0; p < 16; p++) m.push_back({t, 0x98, 36 + p, 127});
        for (int t = 0; t < TOTAL; t += beat) for (int i = 0; i < 12; i++) { m.push_back({t, 0x9A, 40 + i * 3, 110}); m.push_back({t + beat - 2000, 0x8A, 40 + i * 3, 0}); }
    }
    std::stable_sort(m.begin(), m.end(), [](const Msg& a, const Msg& b) { return a.at < b.at; });
    std::vector<float> L(NF), R(NF); std::vector<double> us; us.reserve(TOTAL / NF); size_t i = 0; float pk = 0.f; bool fin = true;
    for (int c = 0; c < TOTAL / NF; c++) {
        g_ms = (int64_t)c * NF * 1000 / SR_;
        while (i < m.size() && m[i].at / NF <= c) { const Msg& e = m[i++]; router.in(e.st, e.d1, e.d2); }
        const double a = nowUs(); core.process(L.data(), R.data(), NF); const double b = nowUs();
        if (c >= WARM) us.push_back(b - a);
        for (int k = 0; k < NF; k++) { pk = std::max(pk, std::max(fabsf(L[k]), fabsf(R[k]))); if (!std::isfinite(L[k]) || !std::isfinite(R[k])) fin = false; }
    }
    std::sort(us.begin(), us.end()); double mean = 0; for (double v : us) mean += v; mean /= us.size();
    auto q = [&](double p) { return us[std::min(us.size() - 1, (size_t)(p * us.size()))]; };
    const double bud = NF * 1e6 / SR_;
    printf("%-10s mean %7.1f us (%5.2f%%)  p50 %7.1f  p99 %7.1f (%5.2f%%)  p99.9 %7.1f  max %7.1f us (%5.2f%% of %.0f us)  peak %.3f %s dropped=%u\n", sc.c_str(), mean, 100 * mean / bud, q(.5), q(.99), 100 * q(.99) / bud, q(.999), us.back(), 100 * us.back() / bud, bud, pk, fin ? "finite" : "NONFINITE", core.dropped.load());
    return 0;
}

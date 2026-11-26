// test_clocklock: the grid phase lock (clock_lock.h) driving the REAL pmor_core clock through EngineCore, fed a synthetic Demiurge clock stream.
// Time = the engine's sample domain. Tick k of the true stream is at T0 + k*per; an event "arrives" at true time + one-way delay (late only) and is stamped with its arrival sample,
// then applied at the top of the next 64-frame block (exactly the live path: MIDI thread stamps, audio thread drains the ring).
// Measured: the instant each 16th boundary actually fires (clockNextStepSample() read before the block that crosses it) vs the true 16th, after acquisition.
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include <vector>
#include <algorithm>
#include <random>
#include "engine_core.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)

struct Ev { double arrive; ClockLock::Kind k; uint16_t spp; };
struct Sim {
    EngineCore core; double bpm; double per;                 // per = samples per tick
    std::vector<Ev> ev; size_t ne = 0; uint32_t block = 0;
    struct Bd { double t; uint32_t gstep; }; std::vector<Bd> bd;     // boundary instants and the step that fired
    void init(double bpm_, float engineBpm = 120.f) { core.boot(true); core.lockOn = true; core.silenceMetro = true; clockSetBpm(engineBpm); bpm = bpm_; per = 60.0 * 48000.0 / (24.0 * bpm_); }
    void ticks(double t0, int n, double sigmaMs, std::mt19937& g, bool bunch = false) {
        std::normal_distribution<double> nd(0.0, 1.0); double lastArr = 0;
        for (int i = 0; i < n; i++) { double t = t0 + i * per; double d = sigmaMs > 0 ? fabs(nd(g)) * sigmaMs * 48.0 : 0.0;
            double a = t + d; if (bunch && (i % 7) == 3) a += 1.0 * per;                 // 1 in 7 ticks held back one tick and delivered with the next (bunching; the Pi's ALSA path measured 0.25..27 ms around a 25 ms tick)
            if (a < lastArr) a = lastArr; lastArr = a; ev.push_back({a, ClockLock::TICK, 0}); }
    }
    void at(double t, ClockLock::Kind k, uint16_t spp = 0) { ev.push_back({t, k, spp}); }
    void run(double secs) {
        std::stable_sort(ev.begin(), ev.end(), [](const Ev& a, const Ev& b) { return a.arrive < b.arrive; });
        float L[64], R[64]; const uint32_t nb = (uint32_t)(secs * 48000 / 64);
        for (; block < nb; block++) {
            const uint32_t B = block * 64;
            while (ne < ev.size() && ev[ne].arrive <= B) { core.pushClock(ev[ne].k, (uint32_t)llround(ev[ne].arrive), ev[ne].spp); ne++; }
            const uint32_t nextStep = clockNextStepSample(); const uint32_t g0 = clk.gstep; const bool reanch = clk.phase_reanchor_pending;
            core.renderBlock(L, R, 64);
            if (clk.sample_now != B) { static bool w = false; if (!w) { printf("   note: clk.sample_now %u != block start %u\n", clk.sample_now, B); w = true; } }
            if (clk.gstep != g0 || reanch) bd.push_back({(double)clockNextStepSample() - (double)clockStepSamplesQ32() / 4294967296.0, clk.gstep});   // the boundary that fired = next_step now minus one step (right also in a re-anchor/nudge block)
            (void)nextStep;
        }
    }
};
// error of boundary b against the true grid defined by (tOrigin, period in samples), in samples, wrapped to +-period/2
static double wrapErr(double t, double origin, double period) { double e = fmod(t - origin, period); if (e > period / 2) e -= period; if (e < -period / 2) e += period; return e; }
static void stats(const std::vector<double>& e, double* mean, double* p99, double* mx) {
    std::vector<double> a; for (double x : e) a.push_back(fabs(x)); std::sort(a.begin(), a.end()); double s = 0; for (double x : a) s += x;
    *mean = a.empty() ? 0 : s / a.size(); *p99 = a.empty() ? 0 : a[(size_t)(a.size() * 0.99)]; *mx = a.empty() ? 0 : a.back();
}

// pmor_core's clock lives in process globals (s_sample_now never resets): ONE scenario per process. Usage: test_clocklock N   (0..3 Start+stream variants, 4 join, 5 transport)
int main(int argc, char** argv) {
    const int only = argc > 1 ? atoi(argv[1]) : -1; std::mt19937 g(20261126 + only);
    const double BPM = 124.0;
    // ---- 1. Start + 24 PPQN, clean stream, engine starts at 120 BPM
    for (int variant = 0; variant < 4; variant++) { if (only != variant) continue;
        const char* name[] = {"clean", "jitter 0.5 ms (half-normal, late only)", "jitter 1.0 ms", "bunching + jitter 0.5 ms"}; const double sig[] = {0, 0.5, 1.0, 0.5};
        Sim s; s.init(BPM); const double T0 = 24000.0;                   // FA and tick 0 at 0.5 s
        s.at(T0, ClockLock::START, 0); s.ticks(T0, 24 * 40, sig[variant], g, variant == 3);
        s.run(22.0);
        const double P = 6 * s.per; std::vector<double> e; double acq = T0 + 5.0 * 48000;                      // acquisition: 5 s (~10 beats)
        for (auto& b : s.bd) if (b.t > acq) e.push_back(wrapErr(b.t, T0, P));
        double mean, p99, mx; stats(e, &mean, &p99, &mx); uint32_t fm, fp, fx; s.core.lock.ferr(&fm, &fp, &fx);
        printf("   [%s] n=%zu phase error |mean| %.1f us  p99 %.1f us  max %.1f us   (lock ferr %u/%u/%u us, snaps %u slews %u, bpm %.3f)\n", name[variant], e.size(), mean / 48.0 * 1000, p99 / 48.0 * 1000, mx / 48.0 * 1000, fm, fp, fx, s.core.lock.snaps, s.core.lock.slews, clk.bpm);
        CHECK(e.size() > 40 && mean < 48.0, "Start + 24 PPQN, %s: mean |error| %.0f us < 1000 us after acquisition", name[variant], mean / 48.0 * 1000);
        CHECK(fabs(clk.bpm - BPM) < 0.3, "tempo followed from F8 (engine started at 120): %.3f vs %.1f", clk.bpm, BPM);
        // step labels: first boundary after FA carries gstep 0, then 1,2,3...
        if (variant == 0) { std::vector<Sim::Bd> a; for (auto& b : s.bd) if (b.t >= T0 - 2.0) a.push_back(b); bool ok = a.size() > 20; for (size_t i = 0; i < 16 && i < a.size(); i++) if (a[i].gstep != (i % (clk.loop_len ? clk.loop_len : 16))) ok = false; CHECK(ok, "FA: first boundary is step 0, then 1,2,3.. (steps %u %u %u %u..)", a[0].gstep, a[1].gstep, a[2].gstep, a[3].gstep); }
    }
    // ---- 2. join mid-run with no Start: the grid must land on SOME tick (phase vs the tick comb), not drift
    if (only == 4) {
        Sim s; s.init(BPM); const double T0 = 9000.0 + 777.0; s.ticks(T0, 24 * 40, 0.5, g); s.run(20.0);
        std::vector<double> e; for (auto& b : s.bd) if (b.t > T0 + 5.0 * 48000) e.push_back(wrapErr(b.t, T0, s.per));
        double mean, p99, mx; stats(e, &mean, &p99, &mx); printf("   [join, no Start] n=%zu |mean| %.1f us p99 %.1f us\n", e.size(), mean / 48.0 * 1000, p99 / 48.0 * 1000);
        CHECK(e.size() > 30 && mean < 48.0, "join without Start: grid boundaries sit on the tick comb, mean |error| %.0f us < 1000 us", mean / 48.0 * 1000);
    }
    // ---- 3. Stop / SPP / Continue / mid-run SPP / Continue without SPP
    if (only == 5) {
        Sim s; s.init(BPM); const double T0 = 24000.0; const double P = 6 * s.per;
        s.at(T0, ClockLock::START, 0); s.ticks(T0, 24 * 60, 0.3, g);
        const double tStop = T0 + 12 * P + 0.4 * P;                                                   // stop during step 12
        s.at(tStop, ClockLock::STOP);
        const double tSpp = tStop + 2 * P; s.at(tSpp, ClockLock::SPP, 8);                              // SPP 8 while stopped
        const double tCont = tSpp + 3.3 * P; s.at(tCont, ClockLock::CONT);
        const double tSpp2 = tCont + 7.5 * P; s.at(tSpp2, ClockLock::SPP, 3);                          // SPP while running
        const double tStop2 = tSpp2 + 5.2 * P; s.at(tStop2, ClockLock::STOP);
        const double tCont2 = tStop2 + 4.1 * P; s.at(tCont2, ClockLock::CONT);                         // Continue with no SPP: resumes where Stop left the grid
        s.run(14.0);
        auto firstAfter = [&](double t) -> const Sim::Bd* { for (auto& b : s.bd) if (b.t > t) return &b; return (const Sim::Bd*)nullptr; };
        auto* c = firstAfter(tCont - 2.0); CHECK(c && c->gstep == 8, "SPP 8 + Continue: first boundary after Continue is step %u (want 8)", c ? c->gstep : 999);
        if (c) { auto* c2 = firstAfter(c->t + P * 0.5); CHECK(c2 && c2->gstep == 9, "...then step %u (want 9)", c2 ? c2->gstep : 999); }
        auto* sp = firstAfter(tSpp2 - 2.0); CHECK(sp && sp->gstep == 3, "SPP 3 while running: next boundary is step %u (want 3)", sp ? sp->gstep : 999);
        // the step the grid was on when Stop #2 arrived
        uint32_t onStop = 0; for (auto& b : s.bd) if (b.t <= tStop2) onStop = b.gstep;
        auto* c3 = firstAfter(tCont2 - 2.0); CHECK(c3 && c3->gstep == onStop, "Continue without SPP resumes at the stop position: step %u (want %u)", c3 ? c3->gstep : 999, onStop);
        // phase after each re-anchor: the boundary after Continue is within a tick of the Continue stamp
        if (c) { auto* c2 = firstAfter(c->t + P * 0.5); CHECK(c2 && fabs(wrapErr(c2->t, T0, s.per)) < 48.0 * 1.5, "second boundary after Continue snapped onto the tick comb (|err| %.0f us)", c2 ? fabs(wrapErr(c2->t, T0, s.per)) / 48.0 * 1000 : -1.0); }
    }
    printf("%d failed\n", fails); return fails ? 1 : 0;
}

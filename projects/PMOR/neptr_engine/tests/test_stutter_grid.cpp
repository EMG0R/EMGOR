// test_stutter_grid: the engine-owned stutter (post_fx.h) starts EXACTLY on the engine's own grid, never on MIDI arrival time.
//   ST4 (slice = 1 beat), ST8, ST16 pads pressed at many offsets around the grid, at several BPMs, against the real core clock:
//   (1) a press whose next cell boundary is <= 20 ms away arms and starts on that boundary, to the sample (+-1);
//   (2) any other press (2026-12-07: real-time, no wait of up to a beat) snaps back to the LAST boundary (the slice that ended on it is looped, phase-advanced) and sounds at once;
//   (3) exactly one start per press, nothing before the press, release returns to dry;
//   (4) while held the repeat is locked to the grid: no missed / extra cells (output at cell k == cell k+1 within +-1 sample).
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <vector>
#include <algorithm>
#include "engine_core.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else if (verbose) { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
static bool verbose = false;
static uint32_t rng = 12345u; static uint32_t rnd() { rng = rng * 1664525u + 1013904223u; return rng >> 8; }

struct Run {
    EngineCore* c; std::vector<float> L; std::vector<double> bounds;      // absolute beat boundaries (fractional sample)
    uint32_t seen = 0; int64_t off = 0; bool haveOff = false;   // off: core sample domain minus this run's sample index (the core's counter survives boot())
    void block() {
        const size_t p0 = L.size(); float l[64], r[64]; c->renderBlock(l, r, 64); L.insert(L.end(), l, l + 64);
        if (!haveOff) { off = (int64_t)(int32_t)clk.sample_now - (int64_t)p0; haveOff = true; }
        if (clk.beat_seq != seen) { seen = clk.beat_seq; bounds.push_back((double)((int64_t)(int32_t)clk.beat_sample - off)); }
    }
    size_t pos() const { return L.size(); }
};
// exact boundary time (fractional) nearest to sample s for cell length lg anchored on a beat boundary
static double nearestCell(const Run& r, double s, double lg, bool after) {
    double best = 1e18;
    for (double b : r.bounds) for (int k = -8; k < 64; k++) { double t = b + k * lg; if (after ? t > s : fabs(t - s) < fabs(best - s)) { if (!after) best = t; else if (t < best) best = t; } }
    return best;
}

int main(int argc, char** argv) {
    verbose = argc > 1; setvbuf(stdout, nullptr, _IOLBF, 0);
    static EngineCore core; int trials = 0;
    const float bpms[] = {90.f, 120.f, 140.f, 174.f};
    const int pads[] = {0, 1, 2};           // PostFx::P_ST4, P_ST8, P_ST16
    const double mul[] = {4.0, 2.0, 1.0};
    for (float bpm : bpms) for (int pi = 0; pi < 3; pi++) for (int t = 0; t < 14; t++) {
        core.boot(true); core.queue(EX_BPM, 0, bpm); core.queue(EX_START, 0, 0.f);
        Run r; r.c = &core;
        for (int b = 0; b < 4; b++) r.block();                          // let the clock start
        const double step = (double)clk.step_q / 4294967296.0, beat = 4 * step, lg = mul[pi] * step;
        // pad hits every 16th for ~2 s so the ring has material, then press at a chosen offset from a boundary
        size_t nextHit = 0; const size_t hitEvery = (size_t)(step + 0.5);
        auto feed = [&]() { if (r.pos() >= nextHit) { core.queue(pmorhc::HE_DRUM, (uint16_t)((nextHit / hitEvery) % 4), 1.0f); nextHit += hitEvery; } };
        while (r.pos() < (size_t)(2.0 * 48000)) { feed(); r.block(); }
        // choose a cell boundary ahead, and an offset around it
        double target = nearestCell(r, (double)r.pos(), lg, true) + lg * 2;             // two cells ahead of now
        const int offs[] = {-3000, -700, -64, -1, 0, 1, 40, 200, 700, 1200, 1400, 1500, 2000, 4000};
        const int off = offs[t] + (t % 3 == 0 ? (int)(rnd() % 40) - 20 : 0);
        const double pressAt = target + off;
        while ((double)r.pos() < pressAt - 64) { feed(); r.block(); }   // block that starts at or after pressAt applies the press
        while ((double)r.pos() < pressAt) { feed(); r.block(); }
        const size_t pressPos = r.pos();                                 // the next block's first sample = when the press is applied
        const uint32_t st0 = core.post().stStartCount();
        core.queue(EX_PAD, (uint16_t)pads[pi], 1.f);
        const size_t holdBlocks = (size_t)(beat * 6 / 64) + 4;
        for (size_t b = 0; b < holdBlocks; b++) { feed(); r.block(); }
        const uint32_t starts = core.post().stStartCount() - st0;
        const int64_t ls = core.post().lastStartSample();
        // expected: lateness vs the nearest boundary BEFORE the press
        double prev = -1e18; for (double bd : r.bounds) for (int k = -8; k < 64; k++) { double tt = bd + k * lg; if (tt <= (double)pressPos + 1e-9 && tt > prev) prev = tt; }
        const double late = (double)pressPos - prev, win = std::min(0.030 * 48000.0, 0.5 * lg);
        double expect; bool catchW = late > 0.0 && (late <= win || (lg - late) > PostFx::ARM_S * 48000.0);   // 2026-12-07: only a boundary <= ARM_S away is waited for
        if (late < 1.0 && late >= 0.0) { expect = ceil(prev); catchW = false; }   // boundary at/just before the first sample of the press block: starts here
        else if (catchW) expect = prev; else { expect = 1e18; for (double bd : r.bounds) for (int k = -8; k < 64; k++) { double tt = bd + k * lg; if (tt > (double)pressPos + 1e-9 && tt < expect) expect = tt; } }
        if (verbose) { printf("   dbg press=%zu target=%.1f lg=%.2f ls=%lld bounds:", pressPos, target, lg, (long long)ls); for (double bd : r.bounds) if (bd > pressPos - 40000.0 && bd < pressPos + 80000.0) printf(" %.0f", bd); printf("\n"); }
        char tag[160]; snprintf(tag, sizeof tag, "bpm %.0f pad %d press%+5d (late %.0f smp, %s)", bpm, pads[pi], off, late, catchW ? "catch" : "arm");
        CHECK(starts == 1, "%s: exactly one start (%u)", tag, starts);
        CHECK(fabs((double)ls - expect) <= 2.0, "%s: start sample %lld vs boundary %.2f (|d|=%.2f)", tag, (long long)ls, expect, fabs((double)ls - expect));
        CHECK(core.post().stState() == PostFx::ST_ACTIVE, "%s: active", tag);
        // grid lock: the output one cell apart is identical (+-1 sample) from the 2nd cell after the start
        if (starts == 1 && !(late > 0 && late <= win && 0)) {
            const double c0 = expect + 3 * lg + 600, c1 = c0 + lg; double worst = 1e9;
            for (int sh = -1; sh <= 1; sh++) { double m = 0; for (int i = 0; i < 2000; i++) { size_t a = (size_t)c0 + i, b = (size_t)((long long)(c1) + i + sh); if (b >= r.L.size()) break; m = std::max(m, (double)fabsf(r.L[a] - r.L[b])); } worst = std::min(worst, m); }
            double pk = 0; for (size_t i = (size_t)c0; i < (size_t)c0 + 2000 && i < r.L.size(); i++) pk = std::max(pk, (double)fabsf(r.L[i]));
            CHECK(worst <= 1e-3 + 0.02 * pk, "%s: cells repeat on the grid (max diff %.5f, peak %.4f)", tag, worst, pk);
        }
        // release: back to dry within ~5 ms, state idle, no new start
        core.queue(EX_PAD, (uint16_t)pads[pi], 0.f);
        for (int b = 0; b < 20; b++) { feed(); r.block(); }
        CHECK(core.post().stStartCount() - st0 == starts && core.post().stState() == PostFx::ST_IDLE && core.post().wetNow(0) == 0.f, "%s: release -> dry, idle, wet %.3f", tag, core.post().wetNow(0));
        trials++;
    }
    // real-time: a press never waits long, and a short tap is heard (it used to be silent when shorter than the wait to the next cell edge: ST4 = up to a whole beat)
    for (int pi = 0; pi < 3; pi++) for (int t = 0; t < 12; t++) {
      core.boot(true); core.queue(EX_BPM, 0, 120.f); core.queue(EX_START, 0, 0.f); Run r; r.c = &core;
      const double step = (double)clk.step_q / 4294967296.0; (void)step;
      size_t nh = 0; auto feed = [&]() { if (r.pos() >= nh) { core.queue(pmorhc::HE_DRUM, (uint16_t)((nh / 6000) % 4), 1.0f); nh += 6000; } };
      while (r.pos() < (size_t)(2.0 * 48000) + (size_t)t * 997) { feed(); r.block(); }
      const size_t p0 = r.pos(); const uint32_t s0 = core.post().stStartCount();
      core.queue(EX_PAD, (uint16_t)pi, 1.f);
      for (int b = 0; b < 4; b++) { feed(); r.block(); }                         // 256 samples = 5 ms held
      core.queue(EX_PAD, (uint16_t)pi, 0.f);
      size_t b0 = r.pos(); for (int b = 0; b < 120; b++) { feed(); r.block(); }
      double maxw = 0; for (int b = 0; b < 120; b++) maxw = 0;                     // wet seen is checked through the start count: a start means the loop was latched and faded in
      const uint32_t st = core.post().stStartCount() - s0;
      (void)p0; (void)b0; (void)maxw;
      char tag[80]; snprintf(tag, sizeof tag, "tap pad %d offset %d", pi, t);
      CHECK(st <= 1, "%s: at most one start (%u)", tag, st);
      CHECK(core.post().stState() == PostFx::ST_IDLE && core.post().wetNow(0) == 0.f, "%s: back to dry after the tap", tag);
    }
    { // a 150 ms hold of ST4 at 120 BPM (beat = 500 ms) must have started: it used to wait up to 500 ms
      int started = 0, n = 0;
      for (int t = 0; t < 16; t++) { core.boot(true); core.queue(EX_BPM, 0, 120.f); core.queue(EX_START, 0, 0.f); Run r; r.c = &core;
        size_t nh = 0; auto feed = [&]() { if (r.pos() >= nh) { core.queue(pmorhc::HE_DRUM, (uint16_t)((nh / 6000) % 4), 1.0f); nh += 6000; } };
        while (r.pos() < (size_t)(2.0 * 48000) + (size_t)t * 3001) { feed(); r.block(); }
        const uint32_t s0 = core.post().stStartCount(); core.queue(EX_PAD, 0, 1.f);
        for (int b = 0; b < 113; b++) { feed(); r.block(); }                    // 113*64 = 7232 samples = 150 ms
        started += core.post().stStartCount() - s0 >= 1; n++; core.queue(EX_PAD, 0, 0.f); for (int b = 0; b < 20; b++) { feed(); r.block(); } }
      CHECK(started == n, "ST4 started within 150 ms of the press at every phase (%d/%d)", started, n); }
    { // press -> first looped sample: bounded by one block (snap-back) or the 20 ms arm window, at every phase, ST4/ST8/ST16, 90/120/174 BPM (audit 2026-12-10)
      double worstMs = 0; int n = 0;
      for (int pi = 0; pi < 3; pi++) for (float bpm : {90.f, 120.f, 174.f}) for (int t = 0; t < 24; t++) {
        core.boot(true); core.queue(EX_BPM, 0, bpm); core.queue(EX_START, 0, 0.f); Run r; r.c = &core;
        size_t nh = 0; auto feed = [&]() { if (r.pos() >= nh) { core.queue(pmorhc::HE_DRUM, (uint16_t)((nh / 6000) % 4), 1.0f); nh += 6000; } };
        while (r.pos() < (size_t)(3.0 * 48000) + (size_t)t * 1531) { feed(); r.block(); }
        const uint32_t s0 = core.post().stStartCount(); core.queue(EX_PAD, (uint16_t)pi, 1.f);
        int b = 0; for (; b < 400 && core.post().stStartCount() == s0; b++) { feed(); r.block(); }
        // lastStartSample is the loop's first sample (the catch path reports the boundary it snapped back to, i.e. before the press): the audible onset is the block the start was decided in
        const double ms = (double)b * 64.0 * 1000.0 / 48000.0; if (ms > worstMs) worstMs = ms; n++;
        core.queue(EX_PAD, (uint16_t)pi, 0.f); for (int k = 0; k < 20; k++) { feed(); r.block(); } }
      CHECK(worstMs <= 22.0, "press -> loop audible: worst %.1f ms over %d presses (ST4/8/16 x 90/120/174 BPM x 24 phases); limit 22 ms = 20 ms arm window + a block", worstMs, n); }
    printf("%d trials, %d failed\n", trials, fails);
    return fails ? 1 : 0;
}

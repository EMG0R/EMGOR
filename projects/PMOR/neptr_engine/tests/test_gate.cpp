// test_gate: the OFF gate (2026-12-07, EMGOR: no neuralgrid session = digital PMOR is off). Offline, real pmor_core, no audio device, no MIDI.
//   EngineCore::process() with gateOn = false: tail (the callback keeps rendering so reverb/delay decay), then ASLEEP = exact zeros, no DSP, only HE_PARAM applied; reopening renders again.
//   Router::active = false drops every message. The default (gateOn true) path is the one the goldens and takes already cover; D below re-proves it is untouched.
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <vector>
#include "engine_core.h"
#include "ng_router.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
static const size_t N = 256;       // the live callback size (quantum 256)
static double energy(const std::vector<float>& a, size_t s, size_t e) { double q = 0; for (size_t i = s; i < e && i < a.size(); i++) q += (double)a[i] * a[i]; return q; }
static void cb(EngineCore& c, std::vector<float>& out, size_t calls) { std::vector<float> L(N), R(N); for (size_t i = 0; i < calls; i++) { c.process(L.data(), R.data(), N); out.insert(out.end(), L.begin(), L.end()); } }
static double nowUs() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e6 + t.tv_nsec * 1e-3; }

int main() {
    static EngineCore core; core.boot(true); core.offTailSamples = 48000;          // 1 s tail for the test
    std::vector<float> o;
    core.queue(pmorhc::HE_DRUM, 0, 1.0f); cb(core, o, 20);                          // 107 ms of a kick, gate open
    CHECK(energy(o, 0, o.size()) > 1.0, "gate open: a drum hit sounds (energy %.2f)", energy(o, 0, o.size()));
    CHECK(!core.asleepNow, "awake");
    // close the gate right after another hit: the tail keeps rendering, then exact silence
    core.queue(pmorhc::HE_DRUM, 0, 1.0f); core.gateOn = false; o.clear(); cb(core, o, 10);   // 53 ms: inside the 1 s tail
    CHECK(energy(o, 0, o.size()) > 1.0 && !core.asleepNow, "gate closed: the tail still renders (energy %.2f), not asleep yet", energy(o, 0, o.size()));
    o.clear(); cb(core, o, 200);                                                    // 1.07 s more: tail over
    CHECK(core.asleepNow && core.sleeps == 1, "asleep after the tail (sleeps=%u)", core.sleeps.load());
    CHECK(energy(o, o.size() - 40 * N, o.size()) == 0.0, "asleep: output is exact zeros");
    // events while asleep: drum dropped, HE_PARAM applied (drained), nothing queues up
    const uint16_t pid = (uint16_t)((PD_GLOBAL << 10) | 5); (void)pid;
    core.queue(pmorhc::HE_DRUM, 3, 1.0f); core.queue(EX_START, 0, 0.f); core.queue(pmorhc::HE_PARAM, EngineCore::ID_CLKLEAD, 0.f);
    for (int i = 0; i < 50; i++) core.queue(pmorhc::HE_PARAM, (uint16_t)((PD_GLOBAL << 10) | 7), (float)(i % 3));
    o.clear(); cb(core, o, 4);
    CHECK(core.pendingParams() == 0, "asleep: queued params are drained (pending %u)", core.pendingParams());
    CHECK(energy(o, 0, o.size()) == 0.0, "asleep: the dropped drum hit stays silent");
    // reopen: the next callback renders; the old drum hit must NOT replay; a fresh one sounds
    core.gateOn = true; o.clear(); cb(core, o, 20);
    CHECK(!core.asleepNow && energy(o, 0, o.size()) < 1e-6, "reopened: awake, and nothing replays from while it was off (energy %.2g)", energy(o, 0, o.size()));
    core.queue(pmorhc::HE_DRUM, 0, 1.0f); o.clear(); cb(core, o, 20);
    CHECK(energy(o, 0, o.size()) > 1.0, "reopened: a fresh hit sounds (energy %.2f)", energy(o, 0, o.size()));
    // reopen during the tail (flap): no sleep at all, tail counter re-armed
    core.gateOn = false; cb(core, o, 20); core.gateOn = true; o.clear(); cb(core, o, 300);
    CHECK(core.sleeps == 1 && !core.asleepNow, "gate flap inside the tail: never went to sleep (sleeps still %u)", core.sleeps.load());
    core.gateOn = false; o.clear(); cb(core, o, 300); CHECK(core.asleepNow && core.sleeps == 2, "closes again -> sleeps=%u", core.sleeps.load());
    // CPU: asleep vs awake (one callback of 256 frames), same machine, same run
    std::vector<float> L(N), R(N); const int K = 20000; double t0 = nowUs(); for (int i = 0; i < K; i++) core.process(L.data(), R.data(), N); const double asleepUs = (nowUs() - t0) / K;
    core.gateOn = true; core.queue(pmorhc::HE_DRUM, 0, 1.0f); t0 = nowUs(); for (int i = 0; i < 2000; i++) core.process(L.data(), R.data(), N); const double awakeUs = (nowUs() - t0) / 2000;
    printf("   (per 256-frame callback: asleep %.3f us, awake %.1f us = %.0fx; budget 5333 us)\n", asleepUs, awakeUs, awakeUs / (asleepUs > 0 ? asleepUs : 1e-3));
    CHECK(asleepUs < 5.0, "asleep callback costs < 5 us (%.3f)", asleepUs);
    // B: startClosed(): boots straight into OFF, first callback already silent
    static EngineCore c2; c2.boot(true); c2.startClosed(); c2.queue(pmorhc::HE_DRUM, 0, 1.0f); std::vector<float> o2; cb(c2, o2, 10);
    CHECK(c2.asleepNow && energy(o2, 0, o2.size()) == 0.0, "startClosed: silent from the first callback");
    // C: router door
    struct Rec : EvSink { int n = 0; bool ev(uint8_t, uint16_t, float) override { n++; return true; } } rec; Router rt(rec);
    rt.in(0x98, 36, 100); const int on = rec.n; rt.active = false; rt.in(0x98, 38, 100); rt.in(0xBE, 20, 127); rt.realtime(0xFA); rt.in(0x91, 60, 90);
    CHECK(on > 0 && rec.n == on, "router inactive: ch9/ch15/ch2/FA dropped at the door (%d events before, %d after)", on, rec.n);
    rt.active = true; rt.in(0x98, 38, 100); CHECK(rec.n > on, "router active again: passes");
    // D: gate on (default) is the untouched path: process() == renderBlock() sequence, bit for bit
    // (pmor_core's state is process-global: the two renders run one after the other on the same core object)
    static EngineCore a; std::vector<float> pa, pb;
    a.boot(true); a.queue(pmorhc::HE_DRUM, 1, 1.0f); cb(a, pa, 40);
    a.boot(true); a.queue(pmorhc::HE_DRUM, 1, 1.0f); { std::vector<float> l(64), r(64); for (size_t i = 0; i < 40 * N / 64; i++) { a.renderBlock(l.data(), r.data(), 64); for (int k = 0; k < 64; k++) { pb.push_back(l[k]); } } }
    // process() interleaves nothing: compare the left channel only (renderBlock path above collects L)
    std::vector<float> paL; { std::vector<float> L(N), R(N); a.boot(true); a.queue(pmorhc::HE_DRUM, 1, 1.0f); for (int i = 0; i < 40; i++) { a.process(L.data(), R.data(), N); paL.insert(paL.end(), L.begin(), L.end()); } }
    pa = paL;
    CHECK(pa.size() == pb.size() && memcmp(pa.data(), pb.data(), pa.size() * sizeof(float)) == 0, "gate open: process() is bit-identical to the plain render path");
    printf("%d failed\n", fails); return fails ? 1 : 0;
}

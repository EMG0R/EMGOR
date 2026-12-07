// test_warp: TIME WARP on the engine's sampler voices (EX_WARP = neuralgrid ch15 CC116: 64 normal, 32 HALF, 96 DBL, 0 REV).
//   The slot holds a linear ramp, so the output value IS the read position: slope sign = direction, size = rate.
//   (1) REV on a sounding voice reads the sample BACKWARDS (negative slope, the same ramp values replayed in reverse);
//   (2) HALF 0.5x / DBL 2x slope; (3) release lands exactly on the shadow: output == the never-warped reference run, after the 7 ms crossfade;
//   (4) a hit that STARTS under REV plays the whole sample reversed from its end; (5) warp 64 / never sent = bit-identical to no warp at all.
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <vector>
#include "engine_core.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
static const uint32_t LEN = 48000;
struct Ev { double t; float warp; bool hit; };
static std::vector<float> run(const std::vector<Ev>& ev, double secs, bool sendInit = false) {
    static EngineCore core; core.boot(true);
    for (uint32_t i = 0; i < LEN; i++) smp_buf[0][i] = 0.8f * (float)i / (float)LEN;          // ramp 0 .. 0.8
    smp.len[0] = LEN; smp.volume = 1.f; smp.polyphony = 1.f; smp.width = 0.f;
    std::vector<float> out; size_t ne = 0; float L[64], R[64]; const size_t blocks = (size_t)(secs * 48000 / 64);
    if (sendInit) core.queue(EX_WARP, 0, 64.f);
    for (size_t b = 0; b < blocks; b++) {
        while (ne < ev.size() && (size_t)(ev[ne].t * 48000) <= b * 64) { if (ev[ne].hit) core.queue(pmorhc::HE_SMP, 0, 1.f); else core.queue(EX_WARP, 0, ev[ne].warp); ne++; }
        core.renderBlock(L, R, 64); for (int i = 0; i < 64; i++) out.push_back(L[i] + R[i]);
    }
    return out;
}
static double g_unit = 1.0;
static double slope(const std::vector<float>& o, double t0, double t1) { size_t a = (size_t)(t0 * 48000), b = (size_t)(t1 * 48000); return (o[b] - o[a]) / (double)(b - a) / g_unit; }   // read positions per sample; g_unit = output value per sample of the unwarped reference (voice gain x output stage)
int main() {
    std::vector<Ev> base = { {0.05, 0, true} };
    auto ref = run(base, 0.9);
    { size_t a = (size_t)(0.30 * 48000), b = (size_t)(0.40 * 48000); g_unit = (ref[b] - ref[a]) / (double)(b - a); }
    double refMax = 0; for (size_t i = 0; i < (size_t)(0.9 * 48000) && i < ref.size(); i++) refMax = fmax(refMax, ref[i]);   // ~value at the end of the ramp
    // slope of an unwarped forward read = 1 sample/sample
    CHECK(fabs(slope(ref, 0.30, 0.40) - 1.0) < 0.02, "reference: forward read, 1.0 pos/sample (%.3f)", slope(ref, 0.30, 0.40));
    std::vector<Ev> rev = base; rev.push_back({0.30, 0.f, false}); rev.push_back({0.50, 64.f, false});
    auto o = run(rev, 0.9);
    CHECK(slope(o, 0.33, 0.48) < -0.97 && slope(o, 0.33, 0.48) > -1.03, "REV held: the sounding sample plays BACKWARDS at its own rate (%.3f pos/sample)", slope(o, 0.33, 0.48));
    CHECK(o[(size_t)(0.45 * 48000)] < o[(size_t)(0.31 * 48000) + 100] - 0.003, "REV: values fall back through the ramp (%.3f -> %.3f)", o[(size_t)(0.31 * 48000) + 100], o[(size_t)(0.45 * 48000)]);
    double md = 0; for (size_t i = (size_t)(0.53 * 48000); i < ref.size(); i++) md = fmax(md, fabs(o[i] - ref[i]));
    CHECK(md < 1e-6, "release: snaps back onto the shadow position exactly after the crossfade (max diff %.2g)", md);
    std::vector<Ev> half = base; half.push_back({0.30, 32.f, false}); half.push_back({0.50, 64.f, false});
    auto oh = run(half, 0.9);
    CHECK(fabs(slope(oh, 0.33, 0.48) - 0.5) < 0.02, "HALF: 0.5x rate (%.3f)", slope(oh, 0.33, 0.48));
    md = 0; for (size_t i = (size_t)(0.53 * 48000); i < ref.size(); i++) md = fmax(md, fabs(oh[i] - ref[i])); CHECK(md < 1e-6, "HALF release lands on the shadow (max diff %.2g)", md);
    std::vector<Ev> dbl = base; dbl.push_back({0.30, 96.f, false}); dbl.push_back({0.50, 64.f, false});
    auto od = run(dbl, 0.9);
    CHECK(fabs(slope(od, 0.33, 0.48) - 2.0) < 0.04, "DBL: 2x rate (%.3f)", slope(od, 0.33, 0.48));
    md = 0; for (size_t i = (size_t)(0.53 * 48000); i < ref.size(); i++) md = fmax(md, fabs(od[i] - ref[i])); CHECK(md < 1e-6, "DBL release lands on the shadow (max diff %.2g)", md);
    // a hit that starts while REV is held: plays the sample from its END backwards
    std::vector<Ev> ns = { {0.02, 0.f, false}, {0.10, 0, true}, {0.60, 64.f, false} };
    auto on = run(ns, 0.8);
    CHECK(slope(on, 0.20, 0.30) < -0.97, "hit started under REV plays backwards (%.3f)", slope(on, 0.20, 0.30));
    CHECK(on[(size_t)(0.13 * 48000)] > 0.9 * refMax, "...from the END of the sample (value %.4f at +30 ms vs ramp end %.4f)", on[(size_t)(0.13 * 48000)], refMax);
    // 64 sent first = no change at all
    auto o64 = run(base, 0.9, true); CHECK(o64.size() == ref.size() && memcmp(o64.data(), ref.data(), ref.size() * sizeof(float)) == 0, "CC116 = 64: bit-identical to never sent");
    printf("%d failed\n", fails); return fails ? 1 : 0;
}

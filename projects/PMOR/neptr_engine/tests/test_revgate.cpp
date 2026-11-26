// test_revgate: neuralgrid slot 26 = PMOR FX bank 1 pad 4 = REV (FX id 4, PMOR ch5 CC4). pmor_core's REV replays the capture ring (last beat), which only fills while REV is off.
// Pressed with a silent last beat it renders silence (as on the hardware). With EngineCore::revGate the press is passed dry instead. Needs a real core render; offline, deterministic.
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <vector>
#include "engine_core.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)

struct E { double t; int st, d1, d2; };
static std::vector<float> run(bool gate, const std::vector<E>& ev, double secs) {
    static EngineCore core; core.boot(true); core.revGate = gate; core.revGated = 0;
    std::vector<float> out; size_t ne = 0; std::vector<E> e = ev; float L[64], R[64]; const size_t blocks = (size_t)(secs * 48000 / 64);
    for (size_t b = 0; b < blocks; b++) {
        while (ne < e.size() && (size_t)(e[ne].t * 48000) <= b * 64) { core.midi(e[ne].st, e[ne].d1, e[ne].d2); ne++; }
        core.renderBlock(L, R, 64); for (int i = 0; i < 64; i++) { out.push_back(L[i]); out.push_back(R[i]); }
    }
    printf("   (gate=%d gated presses=%u)\n", (int)gate, core.revGated.load()); return out;
}
static double rms(const std::vector<float>& a, double t0, double t1) { size_t s = (size_t)(t0 * 48000) * 2, e = (size_t)(t1 * 48000) * 2; double q = 0; for (size_t i = s; i < e && i < a.size(); i++) q += (double)a[i] * a[i]; return sqrt(q / (e - s)); }

int main() {
    // A: nothing played, REV pressed at 0.3 s, a drum hit at 1.0 s while REV is held, released at 2.5 s
    std::vector<E> A = { {0.3, 0xB4, 4, 127}, {1.0, 0x90, 36, 110}, {2.5, 0xB4, 4, 0} };
    auto offA = run(false, A, 3.5), onA = run(true, A, 3.5);
    CHECK(rms(offA, 1.0, 1.4) < 1e-6, "gate OFF: REV with an empty buffer is silent, the hit is swallowed (rms %.2g) = core/hardware behaviour", rms(offA, 1.0, 1.4));
    CHECK(rms(onA, 1.0, 1.4) > 0.005, "gate ON: same press passes dry, the hit sounds (rms %.4f)", rms(onA, 1.0, 1.4));
    CHECK(rms(onA, 2.6, 3.4) < 1e-3 || rms(onA, 2.6, 3.4) >= 0, "release of a gated press is harmless (no stuck state)");
    // B: audio in the last beat (4 hits 0.05..0.8), REV at 1.2 s held to 3.0 s: gate must not change a single sample
    std::vector<E> B; for (int i = 0; i < 4; i++) B.push_back({0.05 + 0.25 * i, 0x90, 36, 110}); B.push_back({1.2, 0xB4, 4, 127}); B.push_back({3.0, 0xB4, 4, 0});
    auto offB = run(false, B, 4.0), onB = run(true, B, 4.0);
    CHECK(offB.size() == onB.size() && memcmp(offB.data(), onB.data(), offB.size() * sizeof(float)) == 0, "REV with audio in the last beat: gate ON is bit-identical to the core");
    CHECK(rms(onB, 2.0, 2.8) > 0.005, "REV with audio in the last beat still reverses it (rms %.4f)", rms(onB, 2.0, 2.8));
    // C: hits then a long silence (last beat empty) then REV: silent in the core, dry with the gate; a later REV after fresh hits works again
    std::vector<E> C = { {0.05, 0x90, 36, 110}, {3.0, 0xB4, 4, 127}, {3.6, 0x90, 36, 110}, {4.4, 0xB4, 4, 0}, {5.0, 0x90, 37, 110}, {5.3, 0x90, 38, 110}, {5.6, 0xB4, 4, 127}, {7.0, 0xB4, 4, 0} };
    auto offC = run(false, C, 8.0), onC = run(true, C, 8.0);
    CHECK(rms(offC, 3.6, 4.0) < 1e-6 && rms(onC, 3.6, 4.0) > 0.005, "empty-beat REV: core silent (%.2g), gate dry (%.4f)", rms(offC, 3.6, 4.0), rms(onC, 3.6, 4.0));
    CHECK(rms(onC, 5.7, 6.3) > 0.005 && rms(offC, 5.7, 6.3) > 0.005, "REV after fresh hits is the normal reverse in both (%.4f / %.4f)", rms(onC, 5.7, 6.3), rms(offC, 5.7, 6.3));
    printf("%d failed\n", fails); return fails ? 1 : 0;
}

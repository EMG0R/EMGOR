// fx_audit.cpp -- offline FX / macro / synth-envelope audit of the engine path (Router -> EngineCore -> pmor_core), exactly the `run` configuration minus JACK/ALSA.
//   fx_audit run dry OUT.f32                 fixed musical input (drums ch9 + synth ch11), no FX
//   fx_audit run slot N OUT.f32              ch15 CC N 127 at 2.0 s, CC N 0 at 4.0 s (momentary pad)
//   fx_audit run macro K V OUT.f32           ch15 CC (112+K) = V at 2.0 s, back to 64 at 4.0 s
//   fx_audit run synth ALGO OUT.f32 [path]   envelope probe notes on ch11 (path: router | direct)
//   fx_audit cmp DRY.f32 X.f32               one table row: diff / silent / nan / clip / release settle
// pmor_core keeps process-global state: ONE render per process (the driver script loops).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <vector>
#include <string>
#include <algorithm>
#include <unistd.h>
#include "ng_router.h"
#include "engine_defaults.h"

using namespace neptr;
static const int SRATE = 48000, TOTAL = 9 * SRATE, T_ON = 2 * SRATE, T_OFF = 4 * SRATE;
static int64_t g_ms = 0;
static int64_t fakeNow() { return g_ms; }
struct Msg { int64_t at; int st, d1, d2; };

static void musical(std::vector<Msg>& m) {                    // 120 BPM: beat = 24000 samples
    const int beat = SRATE / 2;
    for (int b = 0; b < 17; b++) {
        const int t = b * beat;
        if (b % 2 == 0) { m.push_back({t, 0x98, 44, 120}); }                       // kick A (pad 8) beats 1,3
        else            { m.push_back({t, 0x98, 46, 110}); }                       // snare (pad 10) beats 2,4
        m.push_back({t, 0x98, 38, 90}); m.push_back({t + beat / 2, 0x98, 38, 70});  // hats on the 8ths
        static const int arp[4] = {48, 55, 60, 63};
        const int n = arp[b % 4];
        m.push_back({t, 0x9A, n, 100}); m.push_back({t + beat * 3 / 4, 0x8A, n, 0});
        const int n2 = n + 12; m.push_back({t + beat / 2, 0x9A, n2, 90}); m.push_back({t + beat / 2 + beat / 4, 0x9A, n2, 0});   // second note ends with note-on vel 0
    }
}

static int render(std::vector<Msg>& m, const char* out, int total = TOTAL, bool direct = false, bool defaults = false) {
    static EngineCore core; core.boot(true); core.revGate = true; core.dropBpmParam = true; core.paramBudget = 128; core.slotBudget = 1;
    if (defaults) { applyEngineDefaults(core);
        if (const char* e = getenv("KICKP")) { std::string q = e; size_t i = 0; while (i < q.size()) { size_t j = q.find(',', i); if (j == std::string::npos) j = q.size(); std::string kv = q.substr(i, j - i); i = j + 1; size_t eq = kv.find('='); if (eq == std::string::npos) continue;
            for (size_t k = 0; k < SDEF_NPARAMS; k++) if (kv.substr(0, eq) == SDEF_PARAMS[k].name) core.queue(pmorhc::HE_PARAM, engDrumParamId(8, k), (float)atof(kv.c_str() + eq + 1)); } } }
    static Router router(core); router.followClock = true; router.coalesceMs = 8; router.nowFn = &fakeNow;
    std::string err; if (!router.loadMap(NEPTR_FXMAP, &err)) { fprintf(stderr, "fxmap: %s\n", err.c_str()); return 2; }
    std::stable_sort(m.begin(), m.end(), [](const Msg& a, const Msg& b) { return a.at < b.at; });
    FILE* f = fopen(out, "wb"); if (!f) return 2;
    float L[BLOCK], R[BLOCK], il[2 * BLOCK]; size_t i = 0;
    for (int b = 0; b < total / BLOCK; b++) {
        g_ms = (int64_t)b * BLOCK * 1000 / SRATE;
        while (i < m.size() && m[i].at / BLOCK <= b) {
            const Msg& e = m[i++];
            if (direct) {                                       // the same notes straight into pmor_core's host decoder (ch11 -> PMOR ch2 mapping), no router
                const int kind = e.st & 0xF0, ch = e.st & 15; if (kind == 0xC0) { core.queue(pmorhc::HE_PARAM, pmorParamId(PD_SYNTH, 256), (float)e.d1); continue; } int st2 = (ch == 10 ? 0x01 : ch == 8 ? 0x00 : 0xFF); if (st2 == 0xFF) continue;
                core.midi(kind | st2, e.d1, e.d2);
            } else router.in(e.st, e.d1, e.d2);
        }
        core.renderBlock(L, R, BLOCK);
        for (int k = 0; k < BLOCK; k++) { il[2 * k] = L[k]; il[2 * k + 1] = R[k]; }
        fwrite(il, sizeof(float), 2 * BLOCK, f);
    }
    fclose(f); return 0;
}

static bool load(const char* p, std::vector<float>& v) {
    FILE* f = fopen(p, "rb"); if (!f) return false; fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET); v.resize(n / 4); size_t r = fread(v.data(), 4, v.size(), f); (void)r; fclose(f); return true;
}
static double rms(const std::vector<float>& a, size_t s, size_t e, const std::vector<float>* b = nullptr) {
    double acc = 0; size_t n = 0; for (size_t i = s * 2; i < e * 2 && i < a.size(); i++) { double x = a[i] - (b ? (*b)[i] : 0.f); acc += x * x; n++; } return n ? sqrt(acc / n) : 0;
}

static int cmp(const char* dryp, const char* xp) {
    std::vector<float> d, x; if (!load(dryp, d) || !load(xp, x) || d.size() != x.size()) { printf("load error\n"); return 2; }
    bool nan = false; float pk = 0; for (float v : x) { if (!std::isfinite(v)) nan = true; else pk = std::max(pk, fabsf(v)); }
    const size_t a = T_ON + SRATE / 4, b = T_OFF;                // engaged window (skip the first 250 ms: slews)
    const double rd = rms(d, a, b), rx = rms(x, a, b), rdiff = rms(x, a, b, &d), rel = rd > 0 ? rdiff / rd : 0;
    // post-release: per 64-frame block diff rms relative to the dry rms of the whole render; settle = first block after which every block stays under -80 dB (1e-4), and bit-exact settle
    const double rdAll = rms(d, 0, d.size() / 2); const size_t nb = d.size() / 2 / BLOCK, rb = T_OFF / BLOCK;
    long settle = -1, exact = -1; double tailDb = -200;
    for (size_t k = nb; k-- > rb;) {                              // walk back from the end
        double e = 0; bool ex = true; for (int j = 0; j < 2 * BLOCK; j++) { double dd = x[k * 2 * BLOCK + j] - d[k * 2 * BLOCK + j]; e += dd * dd; if (dd != 0) ex = false; }
        e = sqrt(e / (2 * BLOCK)) / (rdAll > 0 ? rdAll : 1);
        if (e > 1e-4) { if (settle < 0) settle = (long)(k + 1 - rb); }
        if (!ex) { if (exact < 0) exact = (long)(k + 1 - rb); }
        if (settle >= 0 && exact >= 0) break;
    }
    if (settle < 0) settle = 0; if (exact < 0) exact = 0;
    { double e = rms(x, d.size() / 2 - SRATE / 2, d.size() / 2, &d) / (rdAll > 0 ? rdAll : 1); tailDb = e > 0 ? 20 * log10(e) : -200; }
    const char* st = nan ? "NAN" : (rd > 1e-4 && rx < 1e-5) ? "SILENT" : rel < 1e-6 ? "IDENTICAL" : pk >= 0.999f ? "CLIP" : "ok";
    printf("%-9s diff=%7.3f rms_dry=%.4f rms_fx=%.4f peak=%.3f settle80dB=%ldblk(%.0fms) bitexact=%ldblk(%.0fms) tail_last0.5s=%.0fdB\n", st, rel, rd, rx, pk, settle, settle * 64000.0 / SRATE, exact, exact * 64000.0 / SRATE, tailDb);
    return 0;
}

// envelope probe: a lone ch11 note, held 1.5 s, released; measures attack / sustain / release from the engine output
static void envProbe(std::vector<Msg>& m, int algo, bool glide) {
    (void)glide;
    m.push_back({0, 0xCA, algo, 0});                          // PC on ch11 = algo
    m.push_back({SRATE / 2, 0x9A, 60, 100}); m.push_back({SRATE / 2 + 3 * SRATE / 2, 0x8A, 60, 0});         // note-off
    m.push_back({4 * SRATE, 0x9A, 64, 100}); m.push_back({4 * SRATE + 3 * SRATE / 2, 0x9A, 64, 0});         // note-on vel 0 = off
    m.push_back({7 * SRATE, 0x9A, 67, 100}); m.push_back({7 * SRATE + SRATE / 10, 0x8A, 67, 0});           // 100 ms staccato
}

// ---- selftest: the macro / momentary-pad contract (fork-free: renders by re-executing this binary; pmor_core is one-render-per-process)
static int g_fail = 0;
#define CHECK(c, ...) do { if (!(c)) { g_fail++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
static std::vector<float> sub(const std::string& self, const std::string& args, const std::string& tmp) {
    std::string cmd = self + " run " + args + " " + tmp; if (system(cmd.c_str()) != 0) printf("render failed: %s\n", cmd.c_str()); std::vector<float> v; load(tmp.c_str(), v); return v;
}
static double winRms(const std::vector<float>& x, const std::vector<float>& d, size_t a, size_t b) { return rms(x, a, b, &d); }
static long exactAfter(const std::vector<float>& x, const std::vector<float>& d, size_t from) {          // blocks after `from` until every later sample equals dry bit for bit (-1 never)
    size_t last = 0; bool any = false; for (size_t i = from * 2; i < x.size(); i++) if (x[i] != d[i]) { last = i / 2; any = true; }
    return any ? (long)((last + 1 + BLOCK - 1) / BLOCK) - (long)(from / BLOCK) : 0;
}
static int selftest(const char* self) {
    const std::string tmp = std::string("/tmp/fxa_") + std::to_string(getpid()) + ".f32"; const int N_BLOCKS = 16;   // release contract: bit-dry within 16 blocks (21 ms) = 10 ms slew + margin
    std::vector<float> dry = sub(self, "dry", tmp);
    const char* mname[4] = {"CC112 stutter", "CC113 slow/chorus", "CC114 crush/dist", "CC115 speed"};
    const int dist[] = {2, 4, 8, 16, 32, 48, 63};
    for (int k = 0; k < 4; k++) {
        for (int side = 0; side < 2; side++) {
            double prev = -1; bool mono = true; char buf[160]; std::string line;
            for (int d : dist) {
                const int v = side ? 64 + d : 64 - d; snprintf(buf, sizeof buf, "macro %d %d", k, v);
                std::vector<float> x = sub(self, buf, tmp); const double e = winRms(x, dry, T_ON + SRATE / 4, T_OFF);
                if (e + 1e-9 < prev * 0.98) mono = false; prev = e; snprintf(buf, sizeof buf, " %.4f", e); line += buf;
            }
            CHECK(mono, "%s %s: wet energy (rms diff vs dry) is monotonic in |CC-64|:%s", mname[k], side ? "above 64" : "below 64", line.c_str());
        }
        char a[64]; snprintf(a, sizeof a, "macro %d 64", k); std::vector<float> x = sub(self, a, tmp);
        CHECK(memcmp(x.data(), dry.data(), x.size() * 4) == 0, "%s: CC at 64 is bit-identical to dry for the whole render", mname[k]);
        snprintf(a, sizeof a, "macro %d 127", k); x = sub(self, a, tmp); long n = exactAfter(x, dry, T_OFF);
        CHECK(n >= 0 && n <= N_BLOCKS, "%s: 127 -> back to 64 is bit-dry %ld blocks after the release (limit %d)", mname[k], n, N_BLOCKS);
        { float pk = 0.f; for (int v : {0, 127}) { snprintf(a, sizeof a, "macro %d %d", k, v); std::vector<float> y = sub(self, a, tmp); for (float f : y) pk = std::max(pk, fabsf(f)); }
          CHECK(pk < 1.0f, "%s: output peak at CC 0 and 127 = %.3f < 1.0 (no digital clip on the bus; CC114 high measured 1.133 before the x0.9 make-up)", mname[k], pk); }
        snprintf(a, sizeof a, "macro %d 0", k); x = sub(self, a, tmp); n = exactAfter(x, dry, T_OFF);
        CHECK(n >= 0 && n <= N_BLOCKS, "%s: 0 -> back to 64 is bit-dry %ld blocks after the release (limit %d)", mname[k], n, N_BLOCKS);
        // no clicks around the 64 boundary: the wet-minus-dry signal for CC 62..66 must have a tiny max sample step (the wet law starts from exactly 0)
        double worst = 0; for (int v : {62, 63, 65, 66}) { snprintf(a, sizeof a, "macro %d %d", k, v); x = sub(self, a, tmp); for (size_t i = 2; i < x.size() - 2; i += 2) { double s1 = fabs((x[i] - dry[i]) - (x[i - 2] - dry[i - 2])); if (s1 > worst) worst = s1; } }
        double dstep = 0; for (size_t i = 2; i < dry.size() - 2; i += 2) dstep = std::max(dstep, (double)fabsf(dry[i] - dry[i - 2]));
        CHECK(worst < 0.15 * dstep, "%s: max sample step of (wet - dry) at CC 62..66 = %.5f < 0.15 x the dry signal's own max step %.4f (no click at the 64 boundary: wet starts from exactly 0)", mname[k], worst, dstep);
    }
    // momentary pads the notes-only core could not play (engine-owned): audible while held, bit-dry N blocks after release
    struct P { int slot; const char* n; } pads[] = {{18, "ST4"}, {19, "ST8"}, {20, "ST16"}, {21, "ST32"}, {36, "BZZ"}, {34, "HALF"}, {35, "DBL"}, {45, "STOP"}, {15, "LOOP"}};
    for (auto& p : pads) {
        char a[64]; snprintf(a, sizeof a, "slot %d", p.slot); std::vector<float> x = sub(self, a, tmp);
        const double e = winRms(x, dry, T_ON + SRATE / 4, T_OFF); const long n = exactAfter(x, dry, T_OFF);
        CHECK(e > 0.02 * rms(dry, T_ON, T_OFF) && n >= 0 && n <= N_BLOCKS, "pad slot %d %s: audible while held (diff rms %.4f) and bit-dry %ld blocks after release (limit %d)", p.slot, p.n, e, n, N_BLOCKS);
    }
    // synth envelope / voice path: router path == direct core call (bit-exact), note-off and note-on vel 0 both release, no stuck voice after a >poly burst + re-strikes + coalesced double strike + CC123
    for (int a = 0; a < 8; a++) {
        char q[80]; snprintf(q, sizeof q, "synth %d", a); std::string t2 = tmp + ".d";
        std::vector<float> r = sub(self, q, tmp);
        snprintf(q, sizeof q, "synth %d", a); std::vector<float> dd; { std::string cmd = std::string(self) + " run synth " + std::to_string(a) + " " + t2 + " direct"; if (system(cmd.c_str()) != 0) {} load(t2.c_str(), dd); }
        CHECK(r.size() == dd.size() && memcmp(r.data(), dd.data(), r.size() * 4) == 0, "synth algo %d: ch11 router path is bit-identical to pmor_core's own note path (note-off, vel-0 off, staccato)", a);
        const double r0 = rms(r, 8 * SRATE, 8 * SRATE + SRATE / 5), r1 = rms(r, 9 * SRATE - SRATE / 5, 9 * SRATE); CHECK(r1 <= r0 && r1 < 2e-4, "synth algo %d: the release of the 100 ms staccato note decays to silence (rms %.2e at 8.0 s -> %.2e at 8.8 s)", a, r0, r1);
        snprintf(q, sizeof q, "stress %d", a); std::vector<float> st = sub(self, q, tmp); double pkAll = 0; for (float f : st) pkAll = std::max(pkAll, (double)fabsf(f));
        const double tail = rms(st, 7 * SRATE, 9 * SRATE); bool fin = true; for (float f : st) if (!std::isfinite(f)) fin = false;
        CHECK(fin && pkAll > 0.005 && tail < 1e-4 * std::max(pkAll, 1e-3), "synth algo %d burst/steal/re-strike/coalesce/CC123: finite, audible (peak %.4f), no stuck voice (tail rms %.2e < -80 dB re peak)", a, pkAll, tail);
    }
    // kick (job 7): chill kick = the engine default params; quieter, shorter, same hit; a restored / PMOR-set value is never overwritten; defaults are persisted params
    { std::string t1 = tmp + ".k0", t2 = tmp + ".k1"; std::string c0 = std::string(self) + " run kick " + t1, c1 = std::string(self) + " run kick " + t2 + " after"; if (system(c0.c_str()) != 0 || system(c1.c_str()) != 0) printf("kick render failed\n");
      std::vector<float> a, b; load(t1.c_str(), a); load(t2.c_str(), b);
      const double ra = rms(a, 0, SRATE / 2), rb = rms(b, 0, SRATE / 2), dDb = 20 * log10(rb / ra);
      CHECK(dDb <= -2.0 && dDb >= -3.5, "chill kick: loudness (rms of the first 0.5 s) %.1f dB vs before (want -2..-3.5)", dDb);
      auto tail = [&](const std::vector<float>& x) { double pk = 0; for (float f : x) pk = std::max(pk, (double)fabsf(f)); size_t t = 0; for (size_t i = x.size() / 2; i-- > 0;) if (fabsf(x[2 * i]) > pk * 0.01) { t = i; break; } return t * 1000.0 / SRATE; };
      CHECK(tail(b) < 0.6 * tail(a), "chill kick: boom tail to -40 dB %.0f ms vs %.0f ms before (shorter)", tail(b), tail(a));
      unlink(t1.c_str()); unlink(t2.c_str()); }
    { static EngineCore core; core.boot(true); const uint16_t idT = engDrumParamId(8, 5); core.queue(pmorhc::HE_PARAM, idT, 1.2f); applyEngineDefaults(core);
      std::vector<std::pair<uint16_t, float>> ps; core.paramSnapshot(ps); float tv = -1; int n = 0; for (auto& p : ps) { if (p.first == idT) tv = p.second; if ((p.first >> 10) == PD_DRUMSYN2) n++; }
      CHECK(tv == 1.2f && n == 9, "engine defaults: a value already set (restored state / PMOR) is kept (TUNE %.2f), the other %d defaults are in the persisted param set", tv, n - 1); }
    unlink(tmp.c_str()); printf("%d failed\n", g_fail); return g_fail != 0;
}

// synth envelope analysis of an envProbe render: three notes (see envProbe). Per note: attack to 90 % of the held peak, sustain level (rms 1.0-1.5 s into the hold, dB re peak),
// release: time from note-off until the 5 ms rms falls 40 dB below the held peak, and the level left 1 s after the off.
static double rmsWin(const std::vector<float>& x, size_t a, size_t n) { return rms(x, a, a + n); }
static int synthenv(const char* f, const char* tag) {
    std::vector<float> x; if (!load(f, x)) return 2; const size_t W = SRATE / 200;   // 5 ms
    struct N { size_t on, off, end; const char* nm; } notes[3] = {{SRATE / 2, SRATE / 2 + 3 * SRATE / 2, 4 * SRATE, "off(0x80)"}, {4 * SRATE, 4 * SRATE + 3 * SRATE / 2, 7 * SRATE, "off(vel0)"}, {7 * SRATE, 7 * SRATE + SRATE / 10, 9 * SRATE, "100ms"}};
    for (auto& n : notes) {
        double pk = 0; size_t pkAt = n.on; for (size_t i = n.on; i < n.off + SRATE / 4 && i + W < x.size() / 2; i += W / 5) { double r = rmsWin(x, i, W); if (r > pk) { pk = r; pkAt = i; } }
        size_t a90 = n.on; for (size_t i = n.on; i < pkAt + W; i += W / 5) if (rmsWin(x, i, W) >= 0.9 * pk) { a90 = i; break; }
        double sus = n.off - n.on > SRATE ? rmsWin(x, n.on + SRATE, SRATE / 2) : 0; double susDb = pk > 0 && sus > 0 ? 20 * log10(sus / pk) : -200;
        size_t rel = n.end; for (size_t i = n.off; i + W < n.end; i += W / 5) if (rmsWin(x, i, W) < pk * 0.01) { rel = i; break; }
        double left = rmsWin(x, n.off + SRATE, W); const double leftDb = pk > 0 && left > 0 ? 20 * log10(left / pk) : -200;
        double m = 0; for (size_t i = n.on * 2; i < n.end * 2; i++) m = std::max(m, (double)fabsf(x[i]));
        const char* st = pk < 1e-4 ? "SILENT" : (rel - n.off) * 1000.0 / SRATE < 5.0 && n.off - n.on > SRATE ? "CUT" : leftDb > -40 && rel >= n.end - W ? "STUCK" : "ok";
        printf("%-9s %-10s %-7s peak=%.4f attack90=%5.0fms sustain=%6.1fdB release-40dB=%6.0fms left@+1s=%6.1fdB max=%.3f\n", tag, n.nm, st, pk, (a90 - n.on) * 1000.0 / SRATE, susDb, (rel - n.off) * 1000.0 / SRATE, leftDb, m);
    }
    return 0;
}

// ---- kick: one ch9 note-44 hit (pad 8) through the engine path; analysis of what it sounds like
static int kickdump() {
    static EngineCore core; core.boot(true); drumsPadReload(8);
    for (size_t k = 0; k < SDEF_NPARAMS; k++) { const float* v = drumsPadSynthGet(8); printf("%3zu %-10s %-3s off=%3u value=%.6g  [%g..%g]\n", k, SDEF_PARAMS[k].name, "", SDEF_PARAMS[k].off, v[SDEF_PARAMS[k].off], SDEF_PARAMS[k].mn, SDEF_PARAMS[k].mx); }
    return 0;
}
static int kickanalyse(const char* f, const char* tag) {
    std::vector<float> x; if (!load(f, x)) return 2; const size_t n = x.size() / 2;
    std::vector<float> m(n); for (size_t i = 0; i < n; i++) m[i] = 0.5f * (x[2 * i] + x[2 * i + 1]);
    double pk = 0; for (float v : m) pk = std::max(pk, (double)fabsf(v));
    double c = 0; for (size_t i = 0; i < SRATE / 200 && i < n; i++) c = std::max(c, (double)fabsf(m[i]));                 // first 5 ms peak = click / transient
    auto r = [&](double a, double b) { double e = 0; size_t i0 = (size_t)(a * SRATE), i1 = (size_t)(b * SRATE), k = 0; for (size_t i = i0; i < i1 && i < n; i++, k++) e += m[i] * m[i]; return k ? sqrt(e / k) : 0.0; };
    size_t t40 = 0; for (size_t i = n; i-- > 0;) if (fabsf(m[i]) > pk * 0.01) { t40 = i; break; }                          // last sample above -40 dB
    int zc = 0; size_t a = (size_t)(0.03 * SRATE), b = (size_t)(0.12 * SRATE); for (size_t i = a + 1; i < b; i++) if ((m[i - 1] < 0) != (m[i] < 0)) zc++;
    const double f0 = zc / 2.0 / ((b - a) / (double)SRATE);
    const double rl = r(0, 0.5);
    printf("%-7s peak=%.4f (%.1f dBFS) rms0-0.5s=%.4f (%.1f dB) click5ms/peak=%.2f f0(30-120ms)~%.0f Hz tail(-40dB)=%.0f ms\n", tag, pk, 20 * log10(pk + 1e-12), rl, 20 * log10(rl + 1e-12), pk > 0 ? c / pk : 0, f0, t40 * 1000.0 / SRATE);
    return 0;
}
int main(int argc, char** argv) {
    if (argc >= 2 && !strcmp(argv[1], "kickdump")) return kickdump();
    if (argc >= 3 && !strcmp(argv[1], "kickanalyse")) return kickanalyse(argv[2], argc > 3 ? argv[3] : "");
    if (argc >= 4 && !strcmp(argv[1], "run") && !strcmp(argv[2], "kick")) {      // run kick OUT.f32 [after]
        std::vector<Msg> m; m.push_back({0, 0x98, 44, 110});
        return render(m, argv[3], 3 * SRATE, false, argc > 4 && !strcmp(argv[4], "after"));
    }
    if (argc >= 3 && !strcmp(argv[1], "synthenv")) return synthenv(argv[2], argc > 3 ? argv[3] : "");
    if (argc >= 2 && !strcmp(argv[1], "selftest")) return selftest(argv[0]);
    if (argc >= 2 && !strcmp(argv[1], "names")) { for (int i = 0; i < 128; i++) printf("%d %s\n", i, i < FX_TOTAL ? fxName((uint8_t)i) : "?"); return 0; }
    if (argc >= 3 && !strcmp(argv[1], "cmp")) return cmp(argv[2], argv[3]);
    if (argc >= 4 && !strcmp(argv[1], "run")) {
        std::vector<Msg> m; const std::string k = argv[2];
        if (k == "dry") { musical(m); return render(m, argv[3]); }
        if (k == "slot") { musical(m); int s = atoi(argv[3]); m.push_back({T_ON, 0xBE, s, 127}); m.push_back({T_OFF, 0xBE, s, 0}); return render(m, argv[4]); }
        if (k == "slotf") { musical(m); int s = atoi(argv[3]); m.push_back({T_ON - 1 < 0 ? 0 : T_ON - 1, 0xBE, 64, atoi(argv[4])}); m.push_back({T_ON, 0xBE, s, 127}); m.push_back({T_OFF, 0xBE, s, 0}); return render(m, argv[5]); }   // slotf SLOT FSR OUT: CC64 sent before the press (FSR-gated pads at a chosen strength)
        if (k == "macro") { musical(m); int c = 112 + atoi(argv[3]); m.push_back({T_ON, 0xBE, c, atoi(argv[4])}); m.push_back({T_OFF, 0xBE, c, 64}); return render(m, argv[5]); }
        if (k == "stress") {                                      // 14 notes (> poly 8 > 12 voices), staggered offs (half as note-on vel 0), re-strike without off, another source on the same notes, then silence
            m.push_back({0, 0xCA, atoi(argv[3]), 0});
            for (int i = 0; i < 14; i++) { m.push_back({SRATE / 2 + i * 150, 0x9A, 48 + i, 100}); m.push_back({2 * SRATE + i * 700, (i & 1) ? 0x9A : 0x8A, 48 + i, 0}); }
            m.push_back({3 * SRATE, 0x9A, 60, 100}); m.push_back({3 * SRATE + 4000, 0x9A, 60, 100}); m.push_back({3 * SRATE + 9000, 0x8A, 60, 0});      // re-strike without off: one release frees it
            m.push_back({3 * SRATE + 20000, 0x91, 72, 100}); m.push_back({3 * SRATE + 20200, 0x9A, 72, 100});                                            // PMOR ch2 then neuralgrid ch11, 4 ms apart: one voice (coalesce 8 ms)
            m.push_back({3 * SRATE + 40000, 0x81, 72, 0}); m.push_back({3 * SRATE + 41000, 0x8A, 72, 0});
            m.push_back({4 * SRATE, 0x9A, 55, 100}); m.push_back({4 * SRATE + 5000, 0xBA, 123, 0});                                                      // CC123 on ch11 releases what the channel holds
            return render(m, argv[4], 9 * SRATE); }
        if (k == "synth") { envProbe(m, atoi(argv[3]), false); const bool direct = argc > 5 && !strcmp(argv[5], "direct"); return render(m, argv[4], 9 * SRATE, direct); }
    }
    fprintf(stderr, "usage: see header\n"); return 2;
}

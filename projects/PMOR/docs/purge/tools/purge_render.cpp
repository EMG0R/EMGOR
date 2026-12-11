// purge_render.cpp -- offline renders for EMGOR's purge review (2026-12-10). A harness COPY: lives beside fx_audit.cpp in the build copy on twink
// (neptr_engine/tests/purge_render.cpp), never in the repo's neptr_engine/. Same engine path as fx_audit: Router -> EngineCore -> pmor_core, notes-only,
// 48 kHz, 64-frame blocks, rev_gate, coalesce 8 ms. One render per process (pmor_core is process-global).
//   purge_render drum G S OUT.f32 oneshot    G = 0 KICK 1 SNARE 2 HAT 3 PERC, S = sound 0..23; one hit, vel 0.8 (note vel 102), 3.2 s render
//   purge_render drum G S OUT.f32 context    2 bars at 125 BPM (3.84 s) + tail, the sound in its role over a quiet default backing kit
//   purge_render fx ID FSR OUT.f32           ID 0..127 engaged through Router::webFx (the web-UI path, momentary hold), FSR = CC64 sent just before the press
//   purge_render fxdry OUT.f32               the same 7 s input, no FX
//   purge_render names                       "G S name" for drums then "id name" for FX
//   purge_render cmp DRY.f32 X.f32           key=value metrics for an fx render
// stdout of drum/fx renders: key=value (trim seconds, peak, rms).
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
static const int SRATE = 48000, T_ON = 2 * SRATE, T_OFF = 6 * SRATE, FX_TOTAL_S = 7 * SRATE;
static int64_t g_ms = 0;
static int64_t fakeNow() { return g_ms; }
struct Msg { int64_t at; int st, d1, d2; };    // st == -1: Router::webFx(d1, d2 != 0)

static void musical(std::vector<Msg>& m) {                    // identical to fx_audit.cpp musical(): 120 BPM, kick/snare/hats ch9 + two-note arp ch11
    const int beat = SRATE / 2;
    for (int b = 0; b < 17; b++) {
        const int t = b * beat;
        if (b % 2 == 0) m.push_back({t, 0x98, 44, 120}); else m.push_back({t, 0x98, 46, 110});
        m.push_back({t, 0x98, 38, 90}); m.push_back({t + beat / 2, 0x98, 38, 70});
        static const int arp[4] = {48, 55, 60, 63};
        const int n = arp[b % 4];
        m.push_back({t, 0x9A, n, 100}); m.push_back({t + beat * 3 / 4, 0x8A, n, 0});
        const int n2 = n + 12; m.push_back({t + beat / 2, 0x9A, n2, 90}); m.push_back({t + beat / 2 + beat / 4, 0x9A, n2, 0});
    }
}

static int render(std::vector<Msg>& m, const char* out, int total, int drumG = -1, int drumS = 0) {
    static EngineCore core; core.boot(true); core.revGate = true; core.dropBpmParam = true; core.paramBudget = 128; core.slotBudget = 1;
    static Router router(core); router.followClock = true; router.coalesceMs = 8; router.nowFn = &fakeNow;
    std::string err; if (!router.loadMap(NEPTR_FXMAP, &err)) { fprintf(stderr, "fxmap: %s\n", err.c_str()); return 2; }
    if (drumG >= 0) {                                           // select the preset on the test pad (first pad of the group); loadPreset happens on first trigger (ensureLoaded)
        static const int PAD[4] = {8, 10, 2, 0};
        drums.pad[PAD[drumG]].sound = (uint8_t)drumS;
    }
    std::stable_sort(m.begin(), m.end(), [](const Msg& a, const Msg& b) { return a.at < b.at; });
    FILE* f = fopen(out, "wb"); if (!f) return 2;
    float L[BLOCK], R[BLOCK], il[2 * BLOCK]; size_t i = 0;
    double pk = 0, ac = 0; size_t nn = 0;
    for (int b = 0; b < total / BLOCK; b++) {
        g_ms = (int64_t)b * BLOCK * 1000 / SRATE;
        while (i < m.size() && m[i].at / BLOCK <= b) {
            const Msg& e = m[i++];
            if (e.st < 0) router.webFx(e.d1, e.d2 != 0); else router.in(e.st, e.d1, e.d2);
        }
        core.renderBlock(L, R, BLOCK);
        for (int k = 0; k < BLOCK; k++) { il[2 * k] = L[k]; il[2 * k + 1] = R[k]; pk = std::max(pk, (double)std::max(fabsf(L[k]), fabsf(R[k]))); ac += (double)L[k] * L[k] + (double)R[k] * R[k]; nn += 2; }
        fwrite(il, sizeof(float), 2 * BLOCK, f);
    }
    fclose(f);
    printf("peak=%.5f rms=%.5f\n", pk, nn ? sqrt(ac / nn) : 0.0);
    return 0;
}

// ---- drums
static bool isIn(const char* n, std::initializer_list<const char*> l) { for (auto s : l) if (!strcmp(n, s)) return true; return false; }
static void hit(std::vector<Msg>& m, int step16, int note, float vel) { m.push_back({(int64_t)step16 * 5760, 0x98, note, (int)(vel * 127.f + 0.5f)}); }   // 125 BPM: 16th = 5760 samples
static void contextPattern(std::vector<Msg>& m, int g, int s) {
    const int NOTE[4] = {44, 46, 38, 36};                        // test pad notes: KICK pad 8, SNARE pad 10, HAT pad 2, PERC pad 0
    const char* nm = DRUM_SOUND_NAMES[g][s];
    m.push_back({0, 0xBF, 120, 30}); m.push_back({0, 0xBF, 121, 28});    // ch16 tempo wire: 125 BPM (w = 3868 -> 30*128 + 28)
    std::vector<std::pair<int, float>> t;                         // (16th step 0..31, vel) for the sound under test
    if (g == 0) { for (int k = 0; k < 8; k++) t.push_back({k * 4, 0.8f}); }                                             // kick: quarters
    else if (g == 1) { for (int k = 0; k < 4; k++) t.push_back({4 + 8 * k, 0.8f}); }                                    // snare: 2 and 4
    else if (g == 2) {
        if (isIn(nm, {"CRASH", "WASH", "ECYM", "FMCYM", "TRSH"})) { t.push_back({0, 0.8f}); t.push_back({16, 0.8f}); }  // cymbals: one per bar on the 1
        else if (isIn(nm, {"HOP", "OH808", "OH909", "NOH", "OPEN2", "SIZZL"})) { for (int k = 0; k < 8; k++) t.push_back({2 + 4 * k, 0.8f}); }   // open hats: off-beat 8ths
        else if (isIn(nm, {"SHAKE"})) { for (int k = 0; k < 32; k++) t.push_back({k, (k & 1) ? 0.55f : 0.8f}); }          // shaker: 16ths
        else { for (int k = 0; k < 16; k++) t.push_back({k * 2, (k & 1) ? 0.6f : 0.8f}); }                                // closed / ride / bell: 8ths
    } else {
        if (isIn(nm, {"TOML", "TOMM", "TOMH", "LZTOM", "TOM9", "TOMLO", "TOMHI", "CONGA", "CONG2", "BONGO"})) { for (int x : {0, 6, 10, 14, 16, 22, 26, 28, 30}) t.push_back({x, 0.8f}); }   // tom / conga figure
        else { for (int x : {2, 6, 10, 14, 18, 22, 26, 30}) t.push_back({x, 0.8f}); }                                     // everything else: off-beat accents
    }
    for (auto& p : t) hit(m, p.first, NOTE[g], p.second);
    // quiet default-kit backing from the other groups (vel 0.55): kick 1 and 3, snare 2 and 4, hats on 8ths
    if (g != 0) for (int k = 0; k < 4; k++) hit(m, 8 * k, 44, 0.55f);
    if (g != 1) for (int k = 0; k < 4; k++) hit(m, 4 + 8 * k, 46, 0.55f);
    if (g != 2) for (int k = 0; k < 16; k++) hit(m, k * 2, 38, 0.4f);
}

static int drumMain(int g, int s, const char* out, bool ctx) {
    std::vector<Msg> m;
    if (ctx) { contextPattern(m, g, s); return render(m, out, (int)(5.0 * SRATE), g, s); }
    static const int NOTE[4] = {44, 46, 38, 36};
    m.push_back({0, 0x98, NOTE[g], 102});                         // vel 0.8
    return render(m, out, (int)(3.2 * SRATE), g, s);
}

// ---- metrics
static bool load(const char* p, std::vector<float>& v) { FILE* f = fopen(p, "rb"); if (!f) return false; fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET); v.resize(n / 4); size_t r = fread(v.data(), 4, v.size(), f); (void)r; fclose(f); return true; }
static double rms(const std::vector<float>& a, size_t s, size_t e, const std::vector<float>* b = nullptr) { double acc = 0; size_t n = 0; for (size_t i = s * 2; i < e * 2 && i < a.size(); i++) { double x = a[i] - (b ? (*b)[i] : 0.f); acc += x * x; n++; } return n ? sqrt(acc / n) : 0; }
static int cmp(const char* dp, const char* xp) {
    std::vector<float> d, x; if (!load(dp, d) || !load(xp, x) || d.size() != x.size()) { printf("err=load\n"); return 2; }
    bool nan = false; double pk = 0, dcL = 0, dcR = 0; for (float v : x) { if (!std::isfinite(v)) nan = true; else pk = std::max(pk, (double)fabsf(v)); }
    const size_t a = T_ON + SRATE / 4, b = T_OFF; size_t nd = 0; for (size_t i = a; i < b; i++) { dcL += x[2 * i]; dcR += x[2 * i + 1]; nd++; } dcL /= nd; dcR /= nd;
    const double rd = rms(d, a, b), rx = rms(x, a, b), rdiff = rms(x, a, b, &d), rel = rd > 0 ? rdiff / rd : 0;
    double hp = 0; for (size_t i = a; i < b; i++) hp = std::max(hp, (double)std::max(fabsf(x[2 * i]), fabsf(x[2 * i + 1])));
    double sideRel = 0; { double es = 0, ed = 0; for (size_t i = a; i < b; i++) { double sx = x[2 * i] - x[2 * i + 1], sd = d[2 * i] - d[2 * i + 1]; es += sx * sx; ed += sd * sd; } sideRel = ed > 0 ? sqrt(es / ed) : (es > 0 ? 99.0 : 1.0); }
    // release: first 64-frame block after T_OFF after which every block equals dry bit for bit, and after which every block is under -80 dB of dry rms
    const double rdAll = rms(d, 0, d.size() / 2); const size_t nb = d.size() / 2 / BLOCK, rb = T_OFF / BLOCK; long settle = -1, exact = -1;
    for (size_t k = nb; k-- > rb;) { double e = 0; bool ex = true; for (int j = 0; j < 2 * BLOCK; j++) { double dd = x[k * 2 * BLOCK + j] - d[k * 2 * BLOCK + j]; e += dd * dd; if (dd != 0) ex = false; }
        e = sqrt(e / (2 * BLOCK)) / (rdAll > 0 ? rdAll : 1); if (e > 1e-4 && settle < 0) settle = (long)(k + 1 - rb); if (!ex && exact < 0) exact = (long)(k + 1 - rb); if (settle >= 0 && exact >= 0) break; }
    if (settle < 0) settle = 0; if (exact < 0) exact = 0;
    const char* st = nan ? "NAN" : (rd > 1e-4 && rx < 1e-5) ? "SILENT" : rel < 1e-6 ? "IDENTICAL" : hp >= 0.999 ? "CLIP" : "ok";
    printf("status=%s diff=%.4f rms_dry=%.5f rms_fx=%.5f held_peak=%.4f peak=%.4f dcL=%.4f dcR=%.4f side_ratio=%.3f settle80_ms=%.0f bitdry_ms=%.0f\n", st, rel, rd, rx, hp, pk, dcL, dcR, sideRel, settle * 64000.0 / SRATE, exact * 64000.0 / SRATE);
    return 0;
}

int main(int argc, char** argv) {
    if (argc >= 2 && !strcmp(argv[1], "names")) {
        for (int g = 0; g < 4; g++) for (int s = 0; s < DRUM_SOUNDS; s++) printf("drum %d %d %s %s\n", g, s, DRUM_GROUP_NAMES[g], DRUM_SOUND_NAMES[g][s]);
        for (int i = 0; i < 128; i++) printf("fx %d %s\n", i, i < FX_TOTAL ? fxName((uint8_t)i) : "?");
        return 0;
    }
    if (argc >= 3 && !strcmp(argv[1], "cmp")) return cmp(argv[2], argv[3]);
    if (argc >= 6 && !strcmp(argv[1], "drum")) return drumMain(atoi(argv[2]), atoi(argv[3]), argv[4], !strcmp(argv[5], "context"));
    if (argc >= 3 && !strcmp(argv[1], "fxdry")) { std::vector<Msg> m; musical(m); return render(m, argv[2], FX_TOTAL_S); }
    if (argc >= 5 && !strcmp(argv[1], "fx")) {
        std::vector<Msg> m; musical(m); const int id = atoi(argv[2]), fsr = atoi(argv[3]);
        m.push_back({T_ON - 1, 0xBE, 64, fsr});                  // CC64 just before the press, as fx_audit slotf
        m.push_back({T_ON, -1, id, 1}); m.push_back({T_OFF, -1, id, 0});
        return render(m, argv[4], FX_TOTAL_S);
    }
    fprintf(stderr, "usage: see header\n"); return 2;
}

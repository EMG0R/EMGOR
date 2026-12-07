// test_router.cpp -- the channel-partitioned router (src/ng_router.h) and the engine's block path.
//   1. neuralgrid contract v2: drums ch9, synth ch11 + PC, FX ch15 (pads via the table, CC64 FSR + softpot override, 4 macros with crossfade), ch10/12/13/14 dropped
//   2. PMOR vs neuralgrid on ONE merged stream (the shared pool): no cross-talk (ch4 seed CC112 vs ch15 macro CC112 vs ch16 tap CC112), shared notes/FX refcounted, per-source release
//   3. disconnect/replug of either source, stop, all-notes-off on own channels only
//   4. real core: two sources play, both vanish, the output goes silent (no stuck notes); callback size independence (64 / 128 / 256 bit-exact), odd sizes survive
//   5. a producer thread hammering the router while the audio side renders (no crash, no deadlock)
#include <stdio.h>
#include <vector>
#include <thread>
#include <atomic>
#include <math.h>
#include <unistd.h>
#include <sys/wait.h>
#include "ng_router.h"

using namespace neptr;
static int pass = 0, fail = 0;
#define CHECK(c, ...) do { if (c) pass++; else { fail++; printf("FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)

struct Rec : EvSink {
    struct E { uint8_t t; uint16_t id; float v; };
    std::vector<E> e;
    bool ev(uint8_t t, uint16_t id, float v) override { e.push_back({t, id, v}); return true; }
    int count(uint8_t t, int id = -1) const { int n = 0; for (auto& x : e) if (x.t == t && (id < 0 || x.id == id)) n++; return n; }
    void clear() { e.clear(); }
    bool last(uint8_t t, E& o) const { for (size_t i = e.size(); i-- > 0;) if (e[i].t == t) { o = e[i]; return true; } return false; }
};
using namespace pmorhc;
static const uint16_t ALGO = (uint16_t)((PD_SYNTH << 10) | 256);
static void on(Router& r, int ch, int n, int v = 100) { r.in(0x90 | (ch - 1), n, v); }
static void off(Router& r, int ch, int n) { r.in(0x80 | (ch - 1), n, 0); }
static void cc(Router& r, int ch, int c, int v) { r.in(0xB0 | (ch - 1), c, v); }

static bool loadTable(Router& r) {
    std::string err; bool ok = r.loadMap(NEPTR_FXMAP, &err); if (!ok) printf("fxmap: %s\n", err.c_str()); return ok;
}

static void test_fxtable() {
    printf("[neuralgrid FX slot table vs pmor_core's own FX names]\n");
    static const char* const want[64] = {"PLATE", "SHIMR", "GVERB", "DUB", "PONG", "SLAP", "HAAS", "DIMEN", "SPRNG", "DELAY", "PNGPG", "FADE", "FBACK", "DRONE", "FREEZ", "LOOP", "LPF", "HPF", "ST4", "ST8", "ST16", "ST32", "OCT+", "OCT-", "WAH", "VOWEL", "REV", "CHOR", "PAN", "CRUSH", "FSHFT", "DETUN", "ISO-LO", "ISO-MD", "HALF", "DBL", "BZZ", "MUTE", "BND+", "BND-", "ISO-HI", "PHONE", "FLT", "WASH", "DIST", "STOP", "VIBRA", "FLANG", "RPT2", "RPT6", "SHUF", "GATE4", "GATE8", "GAT16", "TRNCE", "RAT2", "RAT3", "RAT4", "RAT8", "STRUM", "CHOP", "GLCH", "SCRTC", "DSTRY"};
    Rec s; Router r(s); CHECK(loadTable(r), "fxmap loads"); int bad = 0;
    for (int i = 0; i < 64; i++) { int id = r.fxForSlot(i); if (id < 0 || id >= FX_TOTAL || strcmp(fxName((uint8_t)id), want[i])) { bad++; printf("  slot %d -> id %d = %s, neuralgrid says %s\n", i, id, id >= 0 && id < FX_TOTAL ? fxName((uint8_t)id) : "?", want[i]); } }
    CHECK(bad == 0, "all 64 slots resolve to an existing PMOR effect with the name neuralgrid expects (%d mismatches)", bad);
}

static void test_contract() {
    printf("[neuralgrid contract v2]\n");
    Rec s; Router r(s); CHECK(loadTable(r), "fxmap loads");
    for (int pad = 0; pad < 16; pad++) on(r, 9, 36 + pad, 100);
    CHECK(s.count(HE_DRUM) == 16, "16 drum hits on ch9 (%d)", s.count(HE_DRUM));
    bool okpads = true; for (int i = 0; i < 16; i++) okpads &= s.e[i].id == i && fabsf(s.e[i].v - 100 / 127.f) < 1e-6f; CHECK(okpads, "note 36+pad -> pad, velocity/127");
    s.clear(); on(r, 9, 35); on(r, 9, 52); off(r, 9, 40); CHECK(s.e.empty(), "drum notes outside 36..51 and note-offs make nothing");
    on(r, 9, 44); CHECK(s.count(HE_DRUM, 8) == 1, "KICK A... note 44 = pad 8");
    s.clear(); on(r, 10, 36); on(r, 12, 60); off(r, 12, 60); r.in(0xC0 | 11, 3, 0); r.in(0xC0 | 12, 3, 0); cc(r, 13, 1, 5); cc(r, 14, 64, 100); on(r, 13, 40);
    CHECK(s.e.empty(), "ch10/12/13/14 are dropped entirely (%zu events)", s.e.size());
    // synth ch11
    s.clear(); on(r, 11, 60, 90); off(r, 11, 60); CHECK(s.count(HE_SYN_ON, 60) == 1 && s.count(HE_SYN_OFF, 60) == 1, "ch11 note on/off");
    on(r, 11, 62, 90); on(r, 11, 62, 90); CHECK(s.count(HE_SYN_ON, 62) == 2 && s.count(HE_SYN_OFF, 62) == 1, "same note re-struck by one channel: release-then-strike (no double hold)");
    off(r, 11, 62); CHECK(s.count(HE_SYN_OFF, 62) == 2, "one release frees it");
    // program change
    s.clear(); const char* names[8] = {"THIEF", "FM", "WAVE", "PLUCK", "SUPER", "CZ", "FOLD", "ADD"};
    for (int p = 0; p < 8; p++) r.in(0xC0 | 10, p, 0);
    bool algo = s.count(HE_PARAM, ALGO) == 8; for (int p = 0; p < 8; p++) algo &= (s.e[p].t == HE_PARAM && s.e[p].id == ALGO && s.e[p].v == (float)p); CHECK(algo, "PC 0-7 -> synth ALGO param");
    s.clear(); r.in(0xC0 | 10, 8, 0); r.in(0xC0 | 8, 2, 0); CHECK(s.e.empty(), "PC 8 and PC on ch9 are not an algo change"); (void)names;
    // FX pads via the table
    s.clear(); cc(r, 15, 27, 127);   // slot 27 -> 5 CHOR
    CHECK(s.count(HE_FX_ON, 5) == 1, "slot 27 -> fx 5 (CHOR) on"); cc(r, 15, 27, 127); CHECK(s.count(HE_FX_ON, 5) == 1, "repeat 127 is not a second engage");
    cc(r, 15, 27, 0); CHECK(s.count(HE_FX_OFF, 5) == 1, "slot 27 off -> fx 5 off");
    s.clear(); cc(r, 15, 0, 127); cc(r, 15, 63, 127); CHECK(s.count(HE_FX_ON, 32) == 1 && s.count(HE_FX_ON, 50) == 1, "outer slots from the table: slot 0 -> 32 PLATE, slot 63 -> 50 DSTRY");
    cc(r, 15, 0, 0); cc(r, 15, 63, 0);
    // centre 4x4 = PMOR bank 1 exactly
    bool centre = true; for (int y = 2; y < 6; y++) for (int x = 2; x < 6; x++) centre &= r.fxForSlot(y * 8 + x) == (y - 2) * 4 + (x - 2); CHECK(centre, "centre 4x4 slots = PMOR bank 1 ids 0..15 in order");
    // FSR: CC64, then a touched softpot overrides it
    s.clear(); cc(r, 15, 64, 127); Rec::E e; CHECK(s.last(EX_FSR, e) && fabsf(e.v - 1.f) < 1e-6f, "CC64 127 -> FSR 1.0");
    s.clear(); cc(r, 15, 21, 127); CHECK(s.count(EX_PAD, 3) == 1 && s.count(EX_FSR) == 0, "CC21 on ch15 is FX slot 21 (ST32 = engine pad 3), NOT a softpot: no FSR change"); cc(r, 15, 21, 0); CHECK(s.count(EX_PAD, 3) == 2 && s.last(EX_PAD, e) && e.v == 0.f, "slot 21 CC 0 releases the pad (momentary)");
    s.clear(); cc(r, 15, 64, 20); CHECK(s.last(EX_FSR, e) && fabsf(e.v - 20 / 127.f) < 1e-6f, "CC64 later value wins (last writer)");
    // macros: continuous. The router only forwards the CC value (EX_MACRO); 64 = neutral. No FX engage, no FSR, no threshold.
    Rec s2; Router m(s2); loadTable(m);
    cc(m, 15, 112, 64); CHECK(s2.e.empty(), "macro at 64 (neutral) does nothing");
    cc(m, 15, 112, 127); CHECK(s2.count(EX_MACRO, 0) == 1 && s2.count(HE_FX_ON) == 0 && s2.count(EX_FSR) == 0 && s2.last(EX_MACRO, e) && e.v == 127.f, "CC112 127 -> EX_MACRO 0 = 127 (no FX engage, no FSR)");
    cc(m, 15, 112, 96); CHECK(s2.last(EX_MACRO, e) && e.v == 96.f && s2.count(EX_MACRO, 0) == 2, "CC112 96 -> EX_MACRO 96 (every distinct value is forwarded: no threshold)");
    cc(m, 15, 112, 96); CHECK(s2.count(EX_MACRO, 0) == 2, "repeat value is not re-sent");
    cc(m, 15, 112, 64); CHECK(s2.last(EX_MACRO, e) && e.v == 64.f, "back to 64 -> EX_MACRO 64");
    cc(m, 15, 113, 120); cc(m, 15, 114, 5); cc(m, 15, 115, 120); CHECK(s2.count(EX_MACRO, 1) == 1 && s2.count(EX_MACRO, 2) == 1 && s2.count(EX_MACRO, 3) == 1 && s2.count(HE_FX_ON) == 0, "CC113/114/115 -> EX_MACRO 1/2/3 only");
    m.sourceGone(SRC_NG); CHECK(s2.count(EX_MACRO, 1) == 2 && s2.count(EX_MACRO, 3) == 2, "neuralgrid gone: every moved macro is sent back to 64");
    // TIME WARP: neuralgrid ch15 CC116 (64 normal, 32 HALF, 96 DBL, 0 REV) -> EX_WARP, deduped (resent with every FA), back to 64 when neuralgrid is gone
    { Rec sw; Router w(sw); loadTable(w); cc(w, 15, 116, 64); CHECK(sw.count(EX_WARP) == 0 || sw.count(EX_WARP) == 1, "CC116 64 first: harmless");
      cc(w, 15, 116, 0); CHECK(sw.last(EX_WARP, e) && e.v == 0.f && sw.count(HE_FX_ON) == 0, "CC116 0 -> EX_WARP 0 (REV)");
      cc(w, 15, 116, 0); size_t n0 = sw.count(EX_WARP); cc(w, 15, 116, 0); CHECK(sw.count(EX_WARP) == n0, "CC116 resend (FA) is not re-queued");
      cc(w, 15, 116, 32); CHECK(sw.last(EX_WARP, e) && e.v == 32.f, "CC116 32 -> HALF"); cc(w, 15, 116, 96); CHECK(sw.last(EX_WARP, e) && e.v == 96.f, "CC116 96 -> DBL");
      w.sourceGone(SRC_NG); CHECK(sw.last(EX_WARP, e) && e.v == 64.f, "neuralgrid gone: warp back to normal"); }
    // momentary slots: engine-owned pads (stutter, HALF/DBL/STOP) go to the engine, the rest to the core; pads that need FSR/lidar floor them while held
    Rec s3; Router q(s3); loadTable(q);
    cc(q, 15, 34, 127); CHECK(s3.count(EX_PAD, 5) == 1 && s3.count(HE_FX_ON) == 0, "slot 34 HALF -> engine pad 5, not a core FX");
    cc(q, 15, 34, 0); CHECK(s3.count(EX_PAD, 5) == 2, "slot 34 released");
    cc(q, 15, 32, 127); CHECK(s3.count(HE_FX_ON, 24) == 1 && s3.last(EX_FSR, e) && fabsf(e.v - 0.6f) < 1e-6f, "slot 32 ISO-LO (FSR-gated in the core): FSR floored at 0.6 while held");
    cc(q, 15, 32, 0); CHECK(s3.last(EX_FSR, e) && e.v == 0.f, "slot 32 released: FSR floor removed");
    for (int i = 0; i < 64; i++) cc(q, 15, i, 0); CHECK(s3.count(EX_PAD) == 2 + 0 && s3.count(HE_FX_OFF) == 1, "all-64 zero on (re)connect after nothing held: no spurious events");
    CHECK(s.count(HE_FX_ON, 12) == 0, "(sanity) unrelated fx untouched");
}

static void test_two_sources() {
    printf("[PMOR + neuralgrid on one merged stream]\n");
    Rec s; Router r(s); loadTable(r);
    // identical CC numbers, different channels
    cc(r, 4, 110, 1); cc(r, 4, 111, 2); cc(r, 4, 112, 3); CHECK(s.count(EX_RESEED) == 0 && s.count(HE_FX_ON) == 0, "PMOR ch4 CC110-112 = seed bytes: no FX, no reseed yet");
    cc(r, 4, 113, 4); Rec::E e; CHECK(s.last(EX_RESEED, e) && (uint32_t)e.v == ((1u << 21) | (2u << 14) | (3u << 7) | 4u), "ch4 CC113 completes the 28 bit seed (%u)", (unsigned)e.v);
    s.clear(); cc(r, 15, 112, 120); CHECK(s.count(EX_RESEED) == 0 && s.count(HE_FX_ON, 5) == 0 && s.count(EX_MACRO, 0) == 1, "ch15 CC112 is the stutter macro, never a seed");
    cc(r, 15, 112, 64);
    s.clear(); cc(r, 16, 112, 77); cc(r, 16, 116, 2); cc(r, 16, 118, 5); cc(r, 16, 119, 60); cc(r, 16, 117, 1); CHECK(s.e.empty(), "ch16 taps / clock-arm CCs (112, 116-119) make nothing (%zu events)", s.e.size());
    cc(r, 1, 29, 100); cc(r, 1, 20, 50); cc(r, 7, 14, 50); cc(r, 7, 30, 9); cc(r, 8, 64, 9); CHECK(s.e.empty(), "Teensy ch1 CCs, DUODECIMUS ch7, ch8: not ours");
    // clock: only Demiurge's tempo wire + start, never from ch15; F8 ignored
    r.realtime(0xF8); r.realtime(0xFB); r.in(0xF2, 0, 0); CHECK(s.e.empty(), "F8 / continue / SPP ignored");
    cc(r, 15, 120, 10); cc(r, 15, 121, 10); cc(r, 15, 123, 0); CHECK(s.e.empty(), "ch15 CC120/121/123 never reach the clock");
    cc(r, 16, 120, 64); cc(r, 16, 121, 0); CHECK(s.last(EX_BPM, e) && fabsf(e.v - (40.f + 8192 * 360.f / 16383.f)) < 1e-3f, "ch16 CC120+121 (Demiurge tempo wire) -> bpm %.3f", e.v);
    r.realtime(0xFA); CHECK(s.count(EX_START) == 1, "FA -> engine grid re-anchor");
    { Rec q; Router rr(q); rr.followClock = false; rr.realtime(0xFA); cc(rr, 16, 120, 64); cc(rr, 16, 121, 0); CHECK(q.e.empty(), "follow_clock=off: no tempo, no start"); }
    // shared notes: PMOR ch2 + neuralgrid ch11 on the same note
    s.clear(); on(r, 2, 60); on(r, 11, 60); CHECK(s.count(HE_SYN_ON, 60) == 2, "both strike note 60 (same voices)");
    off(r, 11, 60); CHECK(s.count(HE_SYN_OFF, 60) == 0, "neuralgrid releases: PMOR still holds it, no release yet (no stuck-note cut)");
    off(r, 2, 60); CHECK(s.count(HE_SYN_OFF, 60) == 1, "PMOR releases: now it is released");
    // shared FX
    s.clear(); cc(r, 5, 0, 127); cc(r, 15, 18, 127); CHECK(s.count(HE_FX_ON, 0) == 1, "ST4 engaged once for two holders (PMOR ch5 CC0 + ng slot 18)");
    cc(r, 15, 18, 0); CHECK(s.count(HE_FX_OFF, 0) == 0, "ng lets go: PMOR holds, stays on"); cc(r, 5, 0, 0); CHECK(s.count(HE_FX_OFF, 0) == 1, "both let go -> off");
    // drums merge
    s.clear(); on(r, 1, 36); on(r, 9, 36); on(r, 3, 37); CHECK(s.count(HE_DRUM, 0) == 2 && s.count(HE_SMP, 1) == 1, "PMOR ch1 + ng ch9 drums both fire; ch3 stays the sampler");
    // disconnects
    printf("[disconnect / replug]\n");
    s.clear(); on(r, 2, 60); on(r, 2, 64); on(r, 11, 64); on(r, 11, 67); cc(r, 5, 4, 127); cc(r, 15, 27, 127); cc(r, 15, 64, 90); cc(r, 15, 113, 120);
    s.clear(); r.sourceGone(SRC_NG);
    CHECK(s.count(HE_SYN_OFF, 67) == 1 && s.count(HE_SYN_OFF, 64) == 0 && s.count(HE_SYN_OFF, 60) == 0, "neuralgrid gone: releases 67 (its own), keeps 64 (PMOR also holds it) and 60");
    CHECK(s.count(HE_FX_OFF, 5) == 1 && s.count(HE_FX_OFF, 4) == 0, "neuralgrid gone: its FX (slot 27 and macro both = 5) off once; PMOR's ch5 CC4 stays");
    CHECK(s.last(EX_FSR, e) && e.v == 0.f, "neuralgrid gone: FSR returns to 0");
    s.clear(); r.sourceGone(SRC_PMOR); CHECK(s.count(HE_SYN_OFF, 64) == 1 && s.count(HE_SYN_OFF, 60) == 1 && s.count(HE_FX_OFF, 4) == 1, "PMOR gone: releases 60 + 64 and FX 4");
    s.clear(); r.sourceGone(SRC_PMOR); r.sourceGone(SRC_NG); CHECK(s.count(HE_SYN_OFF) == 0 && s.count(HE_FX_OFF) == 0, "double unplug is a no-op");
    on(r, 2, 61); on(r, 11, 62); CHECK(s.count(HE_SYN_ON) == 2, "replug: notes work again");
    // all-notes-off on own channel only
    s.clear(); on(r, 11, 70); on(r, 2, 71); cc(r, 11, 123, 0); CHECK(s.count(HE_SYN_OFF, 70) == 1 && s.count(HE_SYN_OFF, 71) == 0 && s.count(HE_SYN_OFF, 62) == 1, "CC123 on ch11 releases ch11's notes only (PMOR's 71 untouched)");
    cc(r, 2, 123, 0); CHECK(s.count(HE_SYN_OFF, 71) == 0, "CC123 on PMOR ch2 is not a neuralgrid command (ignored here, PMOR owns its channels)");
    s.clear(); r.realtime(0xFC); CHECK(s.count(HE_SYN_OFF, 71) == 1 && s.count(HE_SYN_OFF, 61) == 1 && s.count(EX_STOP) == 1, "stop releases every held synth note");
}

// ---------------------------------------------------------------- the real core
static void render(EngineCore& c, std::vector<float>& out, size_t frames, size_t chunk) {
    std::vector<float> l(chunk), rr(chunk);
    for (size_t o = 0; o < frames; o += chunk) { size_t n = chunk < frames - o ? chunk : frames - o; c.process(l.data(), rr.data(), n); for (size_t i = 0; i < n; i++) { out.push_back(l[i]); out.push_back(rr[i]); } }
}
static double rms(const std::vector<float>& v, size_t a, size_t b) { double s = 0; for (size_t i = a; i < b; i++) s += (double)v[i] * v[i]; return b > a ? sqrt(s / (b - a)) : 0; }

static std::vector<float> scenario(size_t chunk, bool tail) {
    static EngineCore* c = nullptr; delete c; c = new EngineCore; c->boot(true); c->reseed(0);        // pmor_core keeps RNG state in statics across boots: reseed(0) = the original fixed seeds, so repeated scenarios compare
    Router r(*c); loadTable(r);
    std::vector<float> out; const size_t S = 12288;               // ~256 ms steps, a multiple of every callback size under test
    r.in(0xC0 | 10, 1, 0);                                       // FM
    on(r, 2, 57); on(r, 11, 64); on(r, 9, 36); on(r, 1, 37); cc(r, 15, 27, 127);   // PMOR synth + ng synth + drums from both + CHOR
    render(*c, out, S, chunk);
    on(r, 9, 44); cc(r, 15, 64, 80); render(*c, out, S, chunk);
    if (tail) { r.sourceGone(SRC_NG); render(*c, out, S, chunk); r.sourceGone(SRC_PMOR); render(*c, out, 49152 * 1 + 48000 * 7 - (48000 * 7) % 256, chunk); }
    return out;
}
// pmor_core keeps RNG/state in statics that boot() does not reset, so two scenarios in one process are not comparable: every scenario runs in a fresh forked child
// (the parent never renders before forking, so every child starts from the identical pristine process image).
static std::vector<float> scenarioFork(size_t chunk, bool tail) {
    int p[2]; if (pipe(p)) return {};
    pid_t pid = fork();
    if (pid == 0) { close(p[0]); auto v = scenario(chunk, tail); uint64_t n = v.size(); (void)!write(p[1], &n, sizeof n); size_t o = 0; while (o < n * sizeof(float)) { ssize_t w = write(p[1], (const char*)v.data() + o, n * sizeof(float) - o); if (w <= 0) break; o += (size_t)w; } _exit(0); }
    close(p[1]); uint64_t n = 0; std::vector<float> v; if (read(p[0], &n, sizeof n) == sizeof n) { v.resize(n); size_t o = 0; while (o < n * sizeof(float)) { ssize_t r = read(p[0], (char*)v.data() + o, n * sizeof(float) - o); if (r <= 0) break; o += (size_t)r; } }
    close(p[0]); int st; waitpid(pid, &st, 0); return v;
}
static void test_core() {
    printf("[real core]\n");
    auto a = scenarioFork(64, true);
    const size_t S = 12288;
    double playing = rms(a, 0, 2 * S * 2), end = rms(a, a.size() - 2 * 48000 * 2, a.size());
    CHECK(playing > 1e-3, "audible while two sources play (rms %.5f)", playing);
    CHECK(end < 1e-4, "silent 6-8 s after both sources vanish (rms %.7f): no stuck notes", end);
    bool fin = true; for (float x : a) fin &= std::isfinite(x); CHECK(fin, "no NaN / inf");
    auto a2 = scenarioFork(64, true); CHECK(a.size() == a2.size() && !memcmp(a.data(), a2.data(), a.size() * sizeof(float)), "same scenario twice, same callback size: bit-identical (determinism baseline)");
    auto b = scenarioFork(256, true), c = scenarioFork(128, true);
    CHECK(a.size() == b.size() && !memcmp(a.data(), b.data(), a.size() * sizeof(float)), "callback size 64 vs 256: bit-identical (%zu samples)", a.size());
    CHECK(a.size() == c.size() && !memcmp(a.data(), c.data(), a.size() * sizeof(float)), "callback size 64 vs 128: bit-identical");
    // odd callback sizes: events land between calls, so exact equality is not promised; length and sanity are
    { EngineCore e; e.boot(true); std::vector<float> o; const size_t sizes[] = {1, 37, 63, 65, 255, 257, 1000};
      for (size_t k : sizes) render(e, o, k * 3, k); bool ok = true; for (float x : o) ok &= std::isfinite(x); CHECK(ok && o.size() == 2 * 3 * (1 + 37 + 63 + 65 + 255 + 257 + 1000), "odd callback sizes: right length, finite"); }
}

static void test_threads() {
    printf("[producer thread vs audio side]\n");
    EngineCore c; c.boot(true); Router r(c); loadTable(r);
    std::atomic<bool> go {true}; std::atomic<uint64_t> sent {0};
    std::thread t([&]() { unsigned x = 1; while (go) { x = x * 1664525u + 1013904223u; int ch = (x >> 24) % 16, d1 = (x >> 8) & 127, d2 = x & 127; int k = (x >> 4) % 3; r.in((k == 0 ? 0x90 : k == 1 ? 0x80 : 0xB0) | ch, d1, d2); sent++; if ((sent & 4095) == 0) { r.sourceGone(SRC_NG); r.sourceGone(SRC_PMOR); } } });
    std::vector<float> o; for (int i = 0; i < 600; i++) { std::vector<float> tmp; render(c, tmp, 256, 256); }
    go = false; t.join();
    CHECK(sent > 1000, "producer sent %llu events during 3.2 s of audio, no crash / hang (dropped %u)", (unsigned long long)sent.load(), c.dropped.load());
    r.sourceGone(SRC_NG); r.sourceGone(SRC_PMOR); r.releaseAllNotes();
}

int main() {
    test_fxtable(); test_contract(); test_two_sources(); test_core(); test_threads();
    printf("test_router: %d passed, %d failed\n", pass, fail);
    return fail ? 1 : 0;
}

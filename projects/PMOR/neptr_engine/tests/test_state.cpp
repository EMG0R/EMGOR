// test_state: persistence of neuralgrid latches/macros/CC64 + params.
//   test_state write FILE OUT.f32 : boot, feed state through the real router/queue, render, flush the state file, render the next blocks -> OUT (the "next blocks")
//   test_state restore FILE OUT.f32: a FRESH process: boot, restore from FILE only, render the same block range -> OUT
//   test_state unit                : file format round trip, truncated file refused, debounce (<=1 write per interval under a 200-change burst), atomic rename (a reader never sees a partial file)
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <string>
#include <vector>
#include <thread>
#include <atomic>
#include "engine_core.h"
#include "ng_router.h"
#include "state_store.h"
using namespace neptr;
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
static const uint16_t ALGO_ID = pmorParamId(PD_SYNTH, 256);

static void renderTo(EngineCore& core, const char* out, int blocks) {
    FILE* f = fopen(out, "wb"); float L[64], R[64];
    for (int b = 0; b < blocks; b++) { core.renderBlock(L, R, 64); for (int i = 0; i < 64; i++) { fwrite(&L[i], 4, 1, f); fwrite(&R[i], 4, 1, f); } }
    fclose(f);
}
static int doWrite(const char* path, const char* out) {
    static EngineCore core; core.boot(true); static Router r(core); static StateStore st(path, r, core, 0.0);
    unlink(path);
    core.queue(pmorhc::HE_PARAM, 5, 0.37f); core.queue(pmorhc::HE_PARAM, 9, 0.81f);              // engine params (independent)
    r.in(0xCA, 3, 0);                                                                           // ch11 PC 3 = algo PLUCK
    r.in(0xBE, 22, 127); r.in(0xBE, 34, 127); r.in(0xBE, 112, 100); r.in(0xBE, 64, 70);         // momentary pad / macro / CC64 traffic: must NOT reach the file, so the restored process (which never saw it) matches the writer only if its output is unaffected after release
    r.in(0xBE, 22, 0); r.in(0xBE, 34, 0); r.in(0xBE, 112, 64); r.in(0xBE, 64, 0);
    st.writeNow();                                                                              // the writer thread's job; direct here for determinism
    // canonical order for the render (what restore replays): params by id, then slots, macros, CC64
    r.in(0x9A, 60, 110); r.in(0x98, 36, 120);                                                   // sound to compare (not part of the state)
    renderTo(core, out, 64);                                                                    // the block range both processes compare
    return 0;
}
static int doRestore(const char* path, const char* out) {
    static EngineCore core; core.boot(true); static Router r(core); static StateStore st(path, r, core, 0.0);
    if (!st.restoreFromFile()) { printf("no state file\n"); return 3; }
    r.in(0x9A, 60, 110); r.in(0x98, 36, 120);
    renderTo(core, out, 64); return 0;
}
static int doControl(const char* out) {      // negative control: same notes, no restore -> must differ from the restored render
    static EngineCore core; core.boot(true); static Router r(core); r.in(0x9A, 60, 110); r.in(0x98, 36, 120); renderTo(core, out, 64); return 0;
}
static int doUnit(const char* dir) {
    std::string path = std::string(dir) + "/state_unit.json"; unlink(path.c_str());
    static EngineCore core; core.boot(true); static Router r(core); static StateStore st(path, r, core, 0.5);
    r.in(0xBE, 20, 127); r.in(0xBE, 112, 99); r.in(0xBE, 64, 12); core.queue(pmorhc::HE_PARAM, 1234, 0.25f);
    st.writeNow(); StateData d; CHECK(StateStore::load(path, d), "state file written and parsed");
    CHECK(!d.p.held[20] && d.p.mv[0] == 64 && !d.p.mset[0] && d.p.base == -1, "momentary state (pads, macros, CC64) is NOT persisted: nothing of it reaches the file");
    bool found = false; for (auto& p : d.params) if (p.first == 1234 && p.second == 0.25f) found = true; CHECK(found, "param round trip");
    // truncated / corrupt files are refused, never half-applied
    std::string raw; { FILE* f = fopen(path.c_str(), "r"); char b[8192]; size_t n = fread(b, 1, sizeof b, f); fclose(f); raw.assign(b, n); }
    StateData t; CHECK(!StateStore::parse(raw.substr(0, raw.size() / 2), t), "truncated file refused");
    CHECK(!StateStore::parse("{\"v\":1,\"fx\":[99],\"macro\":[64,64,64,64],\"mset\":[0,0,0,0],\"cc64\":-1,\"params\":[]}\n", t), "out-of-range slot refused");
    // debounce + atomic rename: writer thread on, 200 changes in ~1.2 s, a reader hammering the file
    st.start(); const uint32_t w0 = st.writes.load(); std::atomic<bool> go {true}; std::atomic<int> bad {0}, reads {0};
    std::thread rd([&]() { while (go) { StateData x; FILE* f = fopen(path.c_str(), "r"); if (f) { fclose(f); reads++; if (!StateStore::load(path, x)) bad++; } usleep(500); } });
    for (int i = 0; i < 200; i++) { r.in(0xBE, i % 40, (i & 1) ? 127 : 0); core.queue(pmorhc::HE_PARAM, 2000 + i % 7, (float)i); usleep(6000); }
    usleep(900000); go = false; rd.join(); const uint32_t w = st.writes.load() - w0;
    st.stop();
    CHECK(w >= 2 && w <= 4, "200 changes over ~1.3 s with a 0.5 s interval -> %u writes (<= 1 per interval, still saved)", w);
    CHECK(bad == 0 && reads > 100, "reader saw only complete files (%d reads, %d bad)", reads.load(), bad.load());
    // the final state on disk equals the live state (stop() flushes)
    StateData fin; StateStore::load(path, fin); Router::Persist lp = r.persist(); bool same = true; for (int i = 0; i < 64; i++) if (fin.p.held[i] != lp.held[i]) same = false; CHECK(same, "final flush matches live state");
    // non-finite values never reach the core (a NaN param would poison the DSP): refused at queue(), counted
    { const uint32_t n0 = core.nonFinite.load(); CHECK(!core.queue(pmorhc::HE_PARAM, 1234, NAN) && !core.queue(pmorhc::HE_PARAM, 1234, INFINITY) && !core.queue(pmorhc::HE_DRUM, 3, NAN) && core.nonFinite.load() == n0 + 3, "NaN/inf event values refused and counted"); }
    { StateData t2; CHECK(StateStore::parse("{\"v\":1,\"fx\":[],\"macro\":[64,64,64,64],\"mset\":[0,0,0,0],\"cc64\":-1,\"params\":[[1280,nan]]}\n", t2), "a nan param parses (it is refused at queue(), not at parse)"); }
    printf("%d failed\n", fails); return fails ? 1 : 0;
}
int main(int argc, char** argv) {
    if (argc >= 4 && !strcmp(argv[1], "write")) return doWrite(argv[2], argv[3]);
    if (argc >= 3 && !strcmp(argv[1], "control")) return doControl(argv[2]);
    if (argc >= 4 && !strcmp(argv[1], "restore")) return doRestore(argv[2], argv[3]);
    if (argc >= 3 && !strcmp(argv[1], "unit")) return doUnit(argv[2]);
    fprintf(stderr, "usage: test_state write|restore FILE OUT.f32 | unit DIR\n"); return 2;
}

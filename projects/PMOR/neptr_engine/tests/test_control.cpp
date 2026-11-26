// test_control: the engine's local control interface (src/control.h) against the REAL EngineCore + Router (offline: no JACK, no ALSA, no audio device; blocks are rendered by hand).
//   schema round trip, set/get/clamp, last-writer + src/cid bookkeeping, the echo rule, precedence between a simulated PMOR CDC thread and neuralgrid MIDI (real router),
//   PMOR forwarding is off unless asked, FX holds (web + neuralgrid union, release on disconnect), macros/FSR, audition, presets (save/load/.bak/name safety), rate limits,
//   loopback-only bind, status/meter/hit events, change-ring overflow -> resync.
#include <arpa/inet.h>
#include <ifaddrs.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
#include <atomic>
#include <string>
#include <thread>
#include <vector>
#include "control.h"
using namespace neptr;
static int fails = 0, oks = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { oks++; } } while (0)

struct Client {
    int fd = -1; std::string buf; std::vector<std::string> events; int tagn = 0;
    bool open(int port) { fd = socket(AF_INET, SOCK_STREAM, 0); sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); a.sin_port = htons((uint16_t)port); return connect(fd, (sockaddr*)&a, sizeof a) == 0; }
    void close_() { if (fd >= 0) ::close(fd); fd = -1; }
    void sendRaw(const std::string& s) { size_t o = 0; while (o < s.size()) { ssize_t n = ::send(fd, s.data() + o, s.size() - o, MSG_NOSIGNAL); if (n <= 0) break; o += (size_t)n; } }
    bool readLine(std::string& l, int ms) {
        for (;;) {
            size_t nl = buf.find('\n'); if (nl != std::string::npos) { l = buf.substr(0, nl); buf.erase(0, nl + 1); return true; }
            pollfd p = { fd, POLLIN, 0 }; if (poll(&p, 1, ms) <= 0) return false; char b[65536]; ssize_t n = ::read(fd, b, sizeof b); if (n <= 0) return false; buf.append(b, (size_t)n);
        }
    }
    std::string req(const std::string& cmd, int ms = 3000) {
        const std::string tag = "t" + std::to_string(++tagn); sendRaw(tag + " " + cmd + "\n");
        std::string l; while (readLine(l, ms)) { if (l.rfind("R " + tag + " ", 0) == 0) return l.substr(3 + tag.size()); if (l.rfind("E ", 0) == 0) events.push_back(l.substr(2)); }
        return "TIMEOUT";
    }
    void pump(int ms) { std::string l; while (readLine(l, ms)) if (l.rfind("E ", 0) == 0) events.push_back(l.substr(2)); }
    // last event containing `needle`
    bool find(const std::string& needle, std::string* out = nullptr) { for (size_t i = events.size(); i-- > 0;) if (events[i].find(needle) != std::string::npos) { if (out) *out = events[i]; return true; } return false; }
};
static bool has(const std::string& s, const char* n) { return s.find(n) != std::string::npos; }
// value, src, cid of id in a `values` reply or a `p` event
static bool entry(const std::string& js, unsigned id, double& v, int& src, int& cid) {
    const std::string key = "[" + std::to_string(id) + ","; size_t p = js.find(key); while (p != std::string::npos && p > 0 && js[p - 1] != '[' && js[p - 1] != ',') p = js.find(key, p + 1);
    if (p == std::string::npos) return false; unsigned i; return sscanf(js.c_str() + p, "[%u,%lf,%d,%d]", &i, &v, &src, &cid) == 4;
}
static void renderBlocks(EngineCore& c, int n, float* peak = nullptr) { float L[64], R[64], m = 0; for (int b = 0; b < n; b++) { c.renderBlock(L, R, 64); for (int i = 0; i < 64; i++) { m = fmaxf(m, fabsf(L[i])); m = fmaxf(m, fabsf(R[i])); } } if (peak) *peak = m; }

static const uint16_t ALGO = pmorParamId(PD_SYNTH, 256);
static const uint16_t CUT0 = pmorParamId(PD_SYNTH, 8);          // algo 0 CUTOFF 40..12000
static const uint16_t QID = ALGO;                                 // quantised enum

int main() {
    static EngineCore core; core.boot(true); static Router router(core);
    core.paramBudget = 128; core.dropBpmParam = false;
    std::atomic<int> fwd {0}; std::atomic<uint16_t> fwdId {0};
    const std::string dir = std::string("/tmp/test_control_") + std::to_string(getpid()); mkdir(dir.c_str(), 0755);
    Control::Deps d; d.core = &core; d.router = &router; d.presetsDir = dir + "/presets"; d.samplesDir = dir + "/samples"; d.tickMs = 30;
    static std::atomic<int> fakeBpm {1235}; d.status = [](CtlStatus& s) { s.bpm = fakeBpm / 10.0; s.pmor = 1; s.ng = 1; s.cdc = "READY"; s.cb = 77; };
    static Control ctl(d); const int port = ctl.start(0); CHECK(port > 0, "control interface binds an ephemeral port");
    Client c; CHECK(c.open(port), "client connects on 127.0.0.1");

    // ---- loopback only
    { sockaddr_in a; socklen_t l = sizeof a; int probe = socket(AF_INET, SOCK_STREAM, 0); (void)probe; ::close(probe);
      bool refused = true; ifaddrs* ifa = nullptr; getifaddrs(&ifa); int tried = 0;
      for (ifaddrs* i = ifa; i; i = i->ifa_next) { if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue; sockaddr_in* s = (sockaddr_in*)i->ifa_addr; if ((ntohl(s->sin_addr.s_addr) >> 24) == 127) continue;
          int f = socket(AF_INET, SOCK_STREAM, 0); sockaddr_in t = *s; t.sin_port = htons((uint16_t)port); tried++; if (connect(f, (sockaddr*)&t, sizeof t) == 0) refused = false; ::close(f); }
      if (ifa) freeifaddrs(ifa); (void)a; (void)l;
      CHECK(refused, "not reachable through any non-loopback address (%d tried)", tried); }

    // ---- hello + schema round trip
    std::string h = c.req("hello"); CHECK(has(h, "\"proto\":1") && has(h, "\"to_pmor\":0"), "hello: %s", h.c_str());
    std::string sc = c.req("schema", 8000); const size_t N = pmorSchemaCount();
    CHECK(has(sc, ("\"count\":" + std::to_string(N)).c_str()), "schema count == %zu", N);
    { size_t p = sc.find("\"params\":[") + 10; size_t seen = 0; bool allEq = true;
      while (p < sc.size() && sc[p] == '[') { unsigned id, fl; char nm[64], gr[64]; double mn, mx, df; int used = 0;
          if (sscanf(sc.c_str() + p, "[%u,\"%63[^\"]\",%lf,%lf,%lf,%u,\"%63[^\"]\"]%n", &id, nm, &mn, &mx, &df, &fl, gr, &used) != 7) { allEq = false; break; }
          const PmorParamDesc* q = pmorSchemaAt(seen); if (!q || q->id != id || strcmp(q->name, nm) || strcmp(q->group, gr) || fabs(q->min - mn) > 1e-5 * (1 + fabs(mn)) || fabs(q->max - mx) > 1e-5 * (1 + fabs(mx)) || fabs(q->def - df) > 1e-5 * (1 + fabs(df)) || q->flags != fl) { allEq = false; printf("  mismatch at %zu id %u\n", seen, id); break; }
          seen++; p += (size_t)used; if (sc[p] == ',') p++; }
      CHECK(allEq && seen == N, "every schema entry round-trips exactly (%zu of %zu)", seen, N); }

    // ---- set / get / clamp
    std::string r = c.req("set " + std::to_string(CUT0) + " 3000 11"); CHECK(has(r, "\"ok\":1") && has(r, "\"v\":3000"), "set cutoff: %s", r.c_str());
    renderBlocks(core, 4); float live = 0; pmorParamGet(CUT0, &live); CHECK(fabsf(live - 3000.f) < 1e-3, "the core holds the written value (%g)", live);
    r = c.req("set " + std::to_string(CUT0) + " 99999 11"); CHECK(has(r, "\"v\":12000"), "clamped to the schema max: %s", r.c_str());
    r = c.req("set " + std::to_string(QID) + " 2.6 11"); CHECK(has(r, "\"v\":3"), "quantised param rounds to an integer: %s", r.c_str());
    CHECK(has(c.req("set 65000 1"), "unknown"), "unknown id refused");
    CHECK(has(c.req("set " + std::to_string(pmorParamId(PD_FX, 3)) + " 1"), "engage"), "FX engage ids are not settable as values");
    CHECK(has(c.req("set abc 1"), "arg") && has(c.req("set 5"), "arg"), "bad arguments refused");
    std::string vals = c.req("values", 8000); double v; int src, cid;
    CHECK(entry(vals, CUT0, v, src, cid) && fabs(v - 12000) < 1e-3 && src == PS_WEB && cid == 11, "values: last write 12000 by web cid 11 (v=%g src=%d cid=%d)", v, src, cid);

    // ---- events + the echo rule
    CHECK(has(c.req("sub"), "ok"), "subscribed"); c.events.clear();
    // idle engine = silent stream: rendering blocks (counters move) and nothing else must produce no events at all
    c.pump(150); c.events.clear(); renderBlocks(core, 40); usleep(30000); c.pump(250); CHECK(c.events.empty(), "an idle engine streams nothing (%zu events: %s)", c.events.size(), c.events.empty() ? "" : c.events[0].substr(0, 60).c_str());
    { std::string full = c.req("status"); CHECK(has(full, "\"cb\":77") && has(full, "\"blocks\":") && has(full, "\"ferr\""), "status request carries the counters: %s", full.c_str()); }

    // web write with cid 21: event carries src=web cid=21 (the web server drops it for browser 21, forwards it to every other browser)
    c.req("set " + std::to_string(CUT0) + " 500 21"); c.pump(120);
    { std::string ev; bool f = c.find("\"e\":\"p\"", &ev); double ev_v; int s2, c2; CHECK(f && entry(ev, CUT0, ev_v, s2, c2) && s2 == PS_WEB && c2 == 21 && fabs(ev_v - 500) < 1e-3, "web write streams out tagged web/cid 21"); }
    // PMOR CDC simulated (its own thread, tagged exactly like SlotWire::onParam): event src = pmor, and nothing is forwarded back to PMOR
    c.events.clear(); std::thread([&]() { SrcScope s(PS_PMOR); core.queue(pmorhc::HE_PARAM, CUT0, 800.f); }).join(); c.pump(120);
    { std::string ev; bool f = c.find("\"e\":\"p\"", &ev); double ev_v; int s2, c2; CHECK(f && entry(ev, CUT0, ev_v, s2, c2) && s2 == PS_NONE + 1 && c2 == 0 && fabs(ev_v - 800) < 1e-3, "PMOR push streams out tagged pmor"); }
    CHECK(fwd == 0, "no forwarding to PMOR hardware by default (to_pmor off): nothing was sent");

    // ---- precedence: PMOR CDC thread vs neuralgrid MIDI (real router) vs web. Last writer wins, src/cid follow.
    const std::string A = std::to_string(ALGO);
    std::thread([&]() { SrcScope s(PS_PMOR); core.queue(pmorhc::HE_PARAM, ALGO, 1.f); }).join();
    { std::string vv = c.req("values", 8000); entry(vv, ALGO, v, src, cid); CHECK(src == PS_PMOR && v == 1, "algo: PMOR wrote 1 (src %d v %g)", src, v); }
    router.in(0xCA, 3, 0);                                                              // neuralgrid ch11 Program Change 3
    { std::string vv = c.req("values", 8000); entry(vv, ALGO, v, src, cid); CHECK(src == PS_NG && v == 3, "algo: neuralgrid PC 3 overwrote PMOR (src %d v %g)", src, v); }
    c.req("set " + A + " 5 33");
    { std::string vv = c.req("values", 8000); entry(vv, ALGO, v, src, cid); CHECK(src == PS_WEB && cid == 33 && v == 5, "algo: web overwrote neuralgrid (src %d cid %d v %g)", src, cid, v); }
    std::thread([&]() { SrcScope s(PS_PMOR); core.queue(pmorhc::HE_PARAM, ALGO, 2.f); }).join();
    { std::string vv = c.req("values", 8000); entry(vv, ALGO, v, src, cid); CHECK(src == PS_PMOR && v == 2, "algo: PMOR overwrote web (src %d v %g)", src, v); }
    renderBlocks(core, 4); pmorParamGet(ALGO, &live); CHECK(live == 2.f, "the core ends on the last writer's value (%g)", live);
    // concurrent writers: three producers hammer the same id; the shadow, the core and the reported value must agree afterwards
    { std::atomic<bool> go {true}; std::thread a([&]() { SrcScope s(PS_PMOR); for (int i = 0; i < 3000; i++) core.queue(pmorhc::HE_PARAM, CUT0, 100.f + (i % 50)); });
      std::thread b([&]() { for (int i = 0; i < 3000; i++) router.in(0xCA, i % 8, 0); });
      std::thread w([&]() { Client c2; c2.open(port); for (int i = 0; i < 300; i++) c2.req("set " + std::to_string(CUT0) + " " + std::to_string(200 + i % 30) + " 5", 3000); c2.close_(); });
      a.join(); b.join(); w.join(); go = false; renderBlocks(core, 80);
      std::string vv = c.req("values", 8000); double sv; int ss, sc2; entry(vv, CUT0, sv, ss, sc2); pmorParamGet(CUT0, &live); CHECK(fabs(sv - live) < 1e-3, "after concurrent writers the reported value equals the core's (%g vs %g, src %d)", sv, live, ss); }

    // ---- PMOR forwarding, only when the owner wires it (conf web_to_pmor = on)
    { Control::Deps d2 = d; d2.tickMs = 60000; d2.toPmor = [&](uint16_t id, float) { fwd++; fwdId = id; }; Control c2ctl(d2); const int p2 = c2ctl.start(0); Client k; k.open(p2);
      CHECK(has(k.req("hello"), "\"to_pmor\":1"), "hello reports forwarding on");
      k.req("set " + std::to_string(CUT0) + " 700 1"); CHECK(fwd == 1 && fwdId == CUT0, "a web SET is forwarded to PMOR when enabled (%d)", (int)fwd);
      k.req("set 65000 1"); CHECK(fwd == 1, "a refused SET is not forwarded");
      std::thread([&]() { SrcScope s(PS_PMOR); core.queue(pmorhc::HE_PARAM, CUT0, 900.f); }).join(); k.req("status"); CHECK(fwd == 1, "a PMOR push is never sent back to PMOR");
      k.close_(); c2ctl.stop(); }

    // ---- tempo is Demiurge's
    core.dropBpmParam = true; CHECK(has(c.req("set " + std::to_string(EngineCore::ID_BPM) + " 99"), "tempo-owned"), "BPM param refused while Demiurge owns the tempo"); core.dropBpmParam = false;

    // ---- FX: momentary holds from three sources
    c.events.clear();
    router.in(0xBE, 22, 127);                                                           // neuralgrid ch15 slot 22 (-> some FX via the table; default map: slots y*8+x, x,y in 2..5)
    router.in(0xBE, 26, 127); // slot 26 = (x2,y3) -> id 4 (REV) in the default 4x4 table
    c.req("fx 5 1 21"); c.pump(150);
    { std::string st = c.req("fxstate"); CHECK(has(st, "5") && has(st, "\"web\":[5]"), "web hold shows in fxstate: %s", st.c_str()); }
    CHECK(c.find("\"e\":\"f\""), "an FX state event streams out");
    router.in(0xBE, 22, 0); router.in(0xBE, 26, 0);
    { std::string st = c.req("fxstate"); CHECK(has(st, "\"web\":[5]") && has(st, "\"held\":[5]"), "neuralgrid releasing does not release the web hold: %s", st.c_str()); }
    c.req("fx 5 0 21"); { std::string st = c.req("fxstate"); CHECK(has(st, "\"held\":[]") && has(st, "\"web\":[]"), "web release: %s", st.c_str()); }
    { Client k; k.open(port); k.req("fx 7 1 1"); k.req("fx 9 1 1"); std::string st = c.req("fxstate"); CHECK(has(st, "\"web\":[7,9]"), "a second connection holds two pads: %s", st.c_str());
      k.close_(); usleep(150000); st = c.req("fxstate"); CHECK(has(st, "\"web\":[]") && has(st, "\"held\":[]"), "its holds end when the connection drops (no stuck FX): %s", st.c_str()); }
    CHECK(has(c.req("fx 300 1"), "arg") && has(c.req("fx x 1"), "arg"), "bad fx args refused");
    // macros + FSR
    c.req("macro 2 100"); c.req("fsr 90"); { std::string st = c.req("fxstate"); CHECK(has(st, "\"macro\":[64,64,100,64]") && has(st, "\"fsr\":90"), "macro/fsr: %s", st.c_str()); }
    c.req("macro 2 64"); c.req("fsr -1"); { std::string st = c.req("fxstate"); CHECK(has(st, "\"macro\":[64,64,64,64]") && has(st, "\"fsr\":-1"), "macro/fsr back: %s", st.c_str()); }
    renderBlocks(core, 8);

    // ---- audition + meters + hit flashes
    c.events.clear(); r = c.req("audition drum 8 1"); CHECK(has(r, "ok"), "audition drum");
    float pk = 0; renderBlocks(core, 400, &pk); CHECK(pk > 0.01f, "the kick sounds in the engine output (peak %g)", pk); c.pump(150);
    CHECK(c.find("\"e\":\"h\"") && c.find("\"d\":[8]"), "hit flash event for pad 8"); CHECK(c.find("\"e\":\"m\""), "meter event");
    r = c.req("audition synth 60 100 100"); CHECK(has(r, "ok"), "audition synth"); renderBlocks(core, 40, &pk); CHECK(pk > 0.001f, "the synth note sounds (%g)", pk);
    usleep(200000); renderBlocks(core, 4);
    CHECK(has(c.req("audition drum 99 1"), "arg") && has(c.req("audition kazoo 1 1"), "arg"), "bad audition args refused");

    // ---- status event
    c.events.clear(); fakeBpm = 1235; c.pump(150); c.events.clear(); fakeBpm = 1240; c.pump(200); { std::string st; bool f = c.find("\"e\":\"s\"", &st); CHECK(f && has(st, "\"bpm\":124.0") && has(st, "\"cdc\":\"READY\"") && has(st, "\"pmor\":1"), "status event: %s", st.c_str()); } c.req("macro 0 64");

    // ---- presets: never PMOR's SD, only the engine's own dir
    c.req("set " + std::to_string(CUT0) + " 1234 2");
    r = c.req("preset_save lead1 synth"); CHECK(has(r, "ok") && has(r, "lead1"), "preset saved: %s", r.c_str());
    c.req("set " + std::to_string(CUT0) + " 400 2"); renderBlocks(core, 4);
    r = c.req("preset_load lead1 2"); CHECK(has(r, "applied"), "preset loaded: %s", r.c_str()); renderBlocks(core, 40); pmorParamGet(CUT0, &live); CHECK(fabsf(live - 1234.f) < 1e-2, "preset restored the cutoff (%g)", live);
    { std::string vv = c.req("values", 8000); entry(vv, CUT0, v, src, cid); CHECK(src == PS_PRESET && cid == 2, "preset writes are tagged preset (src %d)", src); }
    r = c.req("preset_save lead1 synth"); CHECK(has(r, "ok"), "overwrite ok"); { FILE* f = fopen((d.presetsDir + "/lead1.pre.bak").c_str(), "r"); CHECK(f != nullptr, "an overwrite keeps the previous file as .bak"); if (f) fclose(f); }
    CHECK(has(c.req("preset_save ../evil all"), "name") && has(c.req("preset_load ../../etc/passwd"), "name"), "path traversal in names refused");
    CHECK(has(c.req("preset_save x bogus"), "scope"), "bad scope refused"); CHECK(has(c.req("preset_load nothere"), "missing"), "missing preset reported");
    r = c.req("preset_save allp all"); CHECK(has(r, "ok"), "scope all"); r = c.req("presets"); CHECK(has(r, "\"lead1\"") && has(r, "\"allp\"") && has(r, "\"scope\":\"synth\""), "preset list: %s", r.c_str());
    { FILE* f = fopen((d.presetsDir + "/allp.pre").c_str(), "r"); char l[128]; bool glob = false, eng = false; if (f) { while (fgets(l, sizeof l, f)) { unsigned id; double x; if (sscanf(l, "%u %lf", &id, &x) == 2) { if ((id >> 10) == PD_GLOBAL) glob = true; if ((id >> 10) == PD_FX && (id & 1023) < 128) eng = true; } } fclose(f); }
      CHECK(f && !glob && !eng, "presets never carry tempo/global params or FX engage ids"); }
    // samples listing + traversal
    { mkdir(d.samplesDir.c_str(), 0755); FILE* f = fopen((d.samplesDir + "/kick.aud").c_str(), "wb"); short z[400] = {0}; for (int i = 0; i < 400; i++) z[i] = (short)(i * 50); fwrite(z, 2, 400, f); fclose(f);
      r = c.req("samples"); CHECK(has(r, "[\"kick.aud\",400]"), "samples list: %s", r.c_str());
      CHECK(has(c.req("load_sample 3 kick.aud"), "ok"), "slot load"); renderBlocks(core, 4); r = c.req("samples"); CHECK(has(r, "\"slots\":[0,0,0,400"), "slot 3 holds 400 samples after the block: %s", r.c_str());
      CHECK(has(c.req("load_sample 3 ../kick.aud"), "name") && has(c.req("load_sample 99 kick.aud"), "arg"), "bad sample args refused"); }

    // ---- rate limits (per connection)
    { Client k; k.open(port); std::string burst; for (int i = 0; i < 1200; i++) burst += "b" + std::to_string(i) + " set " + std::to_string(CUT0) + " " + std::to_string(300 + i % 100) + " 9\n"; k.sendRaw(burst);
      int ok = 0, rate = 0; std::string l; for (int i = 0; i < 1200 && k.readLine(l, 3000); i++) { if (has(l, "\"ok\":1")) ok++; else if (has(l, "rate")) rate++; }
      CHECK(ok >= 300 && ok < 1200 && rate > 0 && ok + rate == 1200, "set bucket: %d accepted, %d refused of 1200 in one burst (burst 300)", ok, rate);
      std::string fb; for (int i = 0; i < 300; i++) fb += "f" + std::to_string(i) + " fx 1 " + std::to_string(i & 1) + " 9\n"; k.sendRaw(fb); int fo = 0, fr = 0; for (int i = 0; i < 300 && k.readLine(l, 3000); i++) { if (has(l, "ok")) fo++; else if (has(l, "rate")) fr++; }
      CHECK(fr > 0 && fo >= 100, "fx bucket refuses a flood (%d ok, %d refused)", fo, fr); k.sendRaw("x1 fx 1 0 9\n"); k.close_(); }
    { Client k; k.open(port); std::string ab; for (int i = 0; i < 60; i++) ab += "a" + std::to_string(i) + " audition drum 1 0.1\n"; k.sendRaw(ab); int ao = 0, ar = 0; std::string l; for (int i = 0; i < 60 && k.readLine(l, 3000); i++) { if (has(l, "ok")) ao++; else if (has(l, "rate")) ar++; }
      CHECK(ar > 0 && ao >= 10, "audition bucket (%d ok, %d refused)", ao, ar); k.close_(); }
    CHECK(has(c.req("bogus"), "unknown-cmd"), "unknown command"); CHECK(ctl.rateRefused.load() > 0, "refusals counted");
    // a flooding client does not starve a second one
    { Client k; k.open(port); std::string burst; for (int i = 0; i < 3000; i++) burst += "z set " + std::to_string(CUT0) + " 100 9\n"; k.sendRaw(burst); std::string st = c.req("status", 3000); CHECK(has(st, "\"ok\":1"), "another client is still served during a flood"); k.close_(); }

    c.close_(); ctl.stop();
    // ---- change ring overflow -> resync (consumer too slow: 5000 distinct ids before one tick)
    { Control::Deps d3 = d; d3.tickMs = 400; Control slow(d3); const int p3 = slow.start(0); Client k; k.open(p3); k.req("sub"); k.events.clear();
      for (int i = 0; i < 5000; i++) core.queue(pmorhc::HE_PARAM, (uint16_t)(20000 + i), 0.5f); k.pump(900); CHECK(k.find("\"e\":\"resync\""), "an overflowing change ring asks clients to resync");
      renderBlocks(core, 120); k.close_(); slow.stop(); }

    printf("%s: %d checks passed, %d failed\n", fails ? "FAIL" : "PASS", oks, fails);
    return fails ? 1 : 0;
}

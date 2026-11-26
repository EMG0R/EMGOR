// pmor-engine -- PMOR's synth/drums/sampler/FX core (pmor_core, verbatim) as a native aarch64 renderer.
//   pmor-engine render --take FILE.(txt|mid) [--seconds S] [--out o.wav] [--raw o.f32] [--keep-metro] [--sequence]
//        JACK-less offline render of recorded PMOR MIDI (+ seed CC110..113), 48 kHz / 64-frame blocks through pmorRenderBlock.
//   pmor-engine scn FILE.scn --raw o.f32 [--out o.wav]
//        runs a tests/cases scenario through the engine's block path (golden comparison; proves the wrapper adds nothing).
//   pmor-engine cdc [--port PATH|auto] [--root R] [--cache DIR] [--seconds S] [--no-pull] [--tempo BPM]
//        CDC host against PMOR (or the pty simulator): HELLO STUDIO, sync, pushes -> core. Renders (and discards) blocks on a wall clock so control applies; NO audio device.
//        stdin: "tempo <bpm>", "join <spp16>", "param <id> <v>", "quit"; stdout: events and a final STATUS line.
//   pmor-engine find [--root R]     list PMOR CDC ports (sysfs only, opens nothing)
//   pmor-engine [run] [--conf FILE]   (no arguments = run)   THE DEMIURGE STAGE: JACK client `pmor_engine` (out_0/out_1) + ALSA-seq client `pmor_engine` reading the shared MIDI pool
//        (PMOR ch1-6 + neuralgrid ch9/11/15 merged by channel, see ng_router.h), optional PMOR CDC host and OSC. Never started by tests.
// Only `run` opens JACK/ALSA; every other command is offline (no audio device, no MIDI device).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <atomic>
#include <thread>
#include "engine_core.h"
#include "offline.h"
#include "cdc_host.h"
#include "slotwire.h"
#include "ng_router.h"
#include "pool_in.h"
#include "run_rt.h"
#include "scenario.h"

using namespace neptr;
static const char* arg(int argc, char** argv, const char* k, const char* def = nullptr) { for (int i = 2; i < argc - 1; i++) if (!strcmp(argv[i], k)) return argv[i + 1]; return def; }
static bool flag(int argc, char** argv, const char* k) { for (int i = 2; i < argc; i++) if (!strcmp(argv[i], k)) return true; return false; }

static EngineCore* g_scn_core = nullptr;
static void scnBlock(const float* in0, float* L, float* R, size_t n) { g_scn_core->renderBlock(L, R, n, in0); }

static int cmdRender(int argc, char** argv) {
    const char* tk = arg(argc, argv, "--take"); if (!tk) { fprintf(stderr, "render: --take FILE required\n"); return 2; }
    Take take; std::string err; if (!loadTake(tk, take, 48000.0, err)) { fprintf(stderr, "render: %s\n", err.c_str()); return 2; }
    static EngineCore core; core.boot(!flag(argc, argv, "--sequence")); core.silenceMetro = !flag(argc, argv, "--keep-metro");
    double secs = arg(argc, argv, "--seconds") ? atof(arg(argc, argv, "--seconds")) : take.seconds;
    WavOut w; FILE* raw = nullptr; const char* o = arg(argc, argv, "--out"); const char* r = arg(argc, argv, "--raw");
    if (o && !w.open(o)) { fprintf(stderr, "cannot write %s\n", o); return 2; }
    if (r && !(raw = fopen(r, "wb"))) { fprintf(stderr, "cannot write %s\n", r); return 2; }
    uint32_t n = renderTake(core, take, secs, o ? &w : nullptr, raw);
    if (o) w.close(); if (raw) fclose(raw);
    printf("rendered %u blocks (%.3f s) from %zu events, dropped %u\n", n, n * 64 / 48000.0, take.ev.size(), core.dropped.load());
    return 0;
}

static int cmdScn(int argc, char** argv) {
    if (argc < 3) { fprintf(stderr, "scn FILE.scn --raw out.f32\n"); return 2; }
    const char* r = arg(argc, argv, "--raw"); if (!r) { fprintf(stderr, "scn: --raw required\n"); return 2; }
    static EngineCore core; core.silenceMetro = false; g_scn_core = &core;        // scenarioRun boots the engines itself (same order as EngineCore::boot)
    return scenarioRun(argv[2], r, scnBlock);
}

static int cmdFind(int argc, char** argv) {
    auto v = findPmorPorts(arg(argc, argv, "--root", "")); for (auto& p : v) printf("%s vid=%s pid=%s tty=%s\n", p.path.c_str(), p.vid.c_str(), p.pid.c_str(), p.tty.c_str());
    if (v.empty()) printf("no PMOR (USB vendor cafe) port\n"); return 0;
}

static int cmdCdc(int argc, char** argv) {
    static EngineCore core; core.boot(true);
    static CdcHost host; host.port = arg(argc, argv, "--port", "auto"); host.root = arg(argc, argv, "--root", "");
    const char* home = getenv("HOME"); std::string cache = arg(argc, argv, "--cache", (std::string(home ? home : ".") + "/demiurge/pmor_cache").c_str());
    static SlotWire sync(host.client(), core, cache); sync.pull = !flag(argc, argv, "--no-pull");
    auto& c = host.client();
    c.onInfo = [](const std::string& s) { printf("INFO %s\n", s.c_str()); fflush(stdout); };
    c.onSynced = []() { printf("SYNCED\n"); fflush(stdout); };
    c.onJoin = [](bool ok, int spp, const std::string& t) { printf("JOIN %s spp16=%d %s\n", ok ? "ok" : "refused", spp, t.c_str()); fflush(stdout); };
    host.log = [](const std::string& s) { printf("CDC %s\n", s.c_str()); fflush(stdout); };
    host.start();
    if (arg(argc, argv, "--tempo")) host.setTempo(atof(arg(argc, argv, "--tempo")));
    static std::atomic<bool> quit {false};
    std::thread in([&]() { char l[256]; while (fgets(l, sizeof l, stdin)) {
        double a = 0, b = 0;
        if (sscanf(l, "tempo %lf", &a) == 1) host.setTempo(a);
        else if (sscanf(l, "join %lf", &a) == 1) host.join((int)a);
        else if (sscanf(l, "param %lf %lf", &a, &b) == 2) host.setParam((uint16_t)a, (float)b);
        else if (!strncmp(l, "quit", 4)) break; }
        quit = true; });
    double secs = arg(argc, argv, "--seconds") ? atof(arg(argc, argv, "--seconds")) : 1e9;
    struct timespec t0; clock_gettime(CLOCK_MONOTONIC, &t0); double next = 0; uint64_t blocks = 0; float L[BLOCK], R[BLOCK];
    while (!quit && next < secs) {
        core.renderBlock(L, R, BLOCK); blocks++; next += BLOCK / 48000.0;
        struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); double el = (t.tv_sec - t0.tv_sec) + (t.tv_nsec - t0.tv_nsec) * 1e-9;
        if (next > el) { double d = next - el; struct timespec s = { (time_t)d, (long)((d - (time_t)d) * 1e9) }; nanosleep(&s, nullptr); }
    }
    printf("FINAL state=%s opens=%u closes=%u resyncs=%u busy=%u pings=%u blocks=%llu\n", host.client().stateName(), host.opens.load(), host.closes.load(), host.resyncs.load(), host.busyRefusals.load(), host.pingsSent.load(), (unsigned long long)blocks);
    host.stop(); fflush(stdout); _exit(0);       // stdin reader thread may still block in fgets
}

int main(int argc, char** argv) {
    if (argc < 2) { static char* a[] = { argv[0], (char*)"run", nullptr }; return cmdRun(2, a); }   // the Demiurge launcher execs the stage file with NO arguments: default = run
    if (!strcmp(argv[1], "render")) return cmdRender(argc, argv);
    if (!strcmp(argv[1], "scn"))    return cmdScn(argc, argv);
    if (!strcmp(argv[1], "cdc"))    return cmdCdc(argc, argv);
    if (!strcmp(argv[1], "find"))   return cmdFind(argc, argv);
    if (!strcmp(argv[1], "run"))    return cmdRun(argc, argv);
    fprintf(stderr, "unknown command %s\n", argv[1]); return 2;
}

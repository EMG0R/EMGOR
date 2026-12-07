// run_rt.h -- `pmor-engine run`: the real-time shell. A Demiurge chain stage.
//   JACK process callback -> EngineCore::process (any nframes; the core renders its native 64-frame blocks inside). No alloc/lock/IO in the callback.
//   Deadline accounting: each callback's wall time vs its budget (nframes / rate); overruns + worst ratio are atomics, printed by the control loop every 10 s.
//   ALSA-seq thread -> PoolIn -> Router -> EngineCore queue (lock-free consumer side).
//   Optional CDC host thread (conf cdc = auto|PATH): HELLO STUDIO, params pushed by PMOR -> queue (never echoed), samples -> slot mailbox.
//   Optional OSC (conf osc_port): /pmor/param, /pmor/tempo, /pmor/join, /pmor/drum.
// Config file (key = value, '#' comments), default ~/demiurge/pmor_engine.conf, every key optional:
//   fxmap = PATH (default ~/demiurge/pmor_fxmap.tsv, else built-in bank 1)   cache = DIR (~/demiurge/pmor_cache)   cdc = off|auto|PATH (auto: PMOR body control, HELLO STUDIO; off = leave PMOR alone)
//   ctl_port = N (8093, off = no control interface; 127.0.0.1 only: the web UI's door, control.h)   web_to_pmor = on|off (off: a web SET is NOT forwarded to PMOR; a SET_PARAM dirties PMOR's patch and PMOR autosaves to its SD)
//   presets = DIR (~/demiurge/state/pmor_presets)   samples = DIR (~/demiurge/state/pmor_samples, .aud)
//   osc_port = N (off)   octprob = 0..1 (0)   follow_clock = on|off (on)   cpu = N (no pinning)   rt = N (SCHED_FIFO priority of the MIDI thread, off)
//   rev_gate = on|off (on: REV pressed with a silent last beat passes dry instead of rendering silence)   clock_lock = on|off (on: grid phase locked to demiurge_clock, needs follow_clock)
//   state = PATH|off (~/demiurge/state/pmor_engine_state.json: latches/macros/CC64/params remembered across restarts)
//   clock_lead_ms = -20..40 (0: grid is held this much earlier than the followed ticks; PMOR's own CLKLEAD is added while PMOR is connected)
//   coalesce_ms = 0..50 (8: the same drum pad / synth note struck by PMOR and neuralgrid within this window is ONE hit; 0 = off)
//   ng_gate = on|off (on: the engine is OFF unless neptr-netbridge reports a live neuralgrid session (seq port `neuralgrid-link`): silent, no DSP, no clock lock, no TEMPO/JOIN toward PMOR,
//             params kept; back ON by itself when the session returns. off = always on, neuralgrid detected by client name as before)   off_tail_ms = 0..30000 (4000: render this long after the gate closes so tails decay)
//   body_sync = on|off (on: Demiurge tempo -> PMOR TEMPO, JOIN when PMOR connects while Demiurge plays, role=master guard; needs the demiurge_clock client)
// The stage's seq client name must equal the stage file's basename (the launcher wires Midi Through <-> `<basename>:0`): the file is pmor_engine.
#pragma once
#include <jack/jack.h>
#include <lo/lo.h>
#include <sched.h>
#include <signal.h>
#include <time.h>
#include <map>
#include <string>
#include <thread>
#include "engine_core.h"
#include "ng_router.h"
#include "pool_in.h"
#include "cdc_host.h"
#include "slotwire.h"
#include "state_store.h"
#include "engine_defaults.h"
#include "body_sync.h"
#include "control.h"

namespace neptr {

static EngineCore* g_rt = nullptr;
static jack_port_t *g_oL = nullptr, *g_oR = nullptr;
static std::atomic<uint32_t> g_cb {0}, g_overrun {0}, g_worst_ppm {0}, g_xrun {0};
static std::atomic<bool> g_stop {false};

static int rtProcess(jack_nframes_t n, void* rate) {
    struct timespec a, b; clock_gettime(CLOCK_MONOTONIC_RAW, &a);
    float* l = (float*)jack_port_get_buffer(g_oL, n); float* r = (float*)jack_port_get_buffer(g_oR, n);
    g_rt->process(l, r, n);
    clock_gettime(CLOCK_MONOTONIC_RAW, &b);
    const double us = (b.tv_sec - a.tv_sec) * 1e6 + (b.tv_nsec - a.tv_nsec) * 1e-3, budget = n * 1e6 / (double)(uintptr_t)rate;
    const uint32_t ppm = (uint32_t)(us / budget * 1e6);
    if (ppm > g_worst_ppm.load(std::memory_order_relaxed)) g_worst_ppm.store(ppm, std::memory_order_relaxed);
    if (us > budget) g_overrun.fetch_add(1, std::memory_order_relaxed);
    g_cb.fetch_add(1, std::memory_order_relaxed);
    return 0;
}

static std::map<std::string, std::string> readConf(const std::string& path) {
    std::map<std::string, std::string> m; FILE* f = fopen(path.c_str(), "r"); if (!f) return m;
    char l[512]; while (fgets(l, sizeof l, f)) {
        char* h = strchr(l, '#'); if (h) *h = 0; char* e = strchr(l, '='); if (!e) continue; *e = 0;
        auto trim = [](std::string s) { size_t a = s.find_first_not_of(" \t\r\n"), b = s.find_last_not_of(" \t\r\n"); return a == std::string::npos ? std::string() : s.substr(a, b - a + 1); };
        m[trim(l)] = trim(e + 1);
    }
    fclose(f); return m;
}

static int cmdRun(int argc, char** argv) {
    const char* home = getenv("HOME") ? getenv("HOME") : "."; const std::string H = home;
    std::string confPath = H + "/demiurge/pmor_engine.conf";
    for (int i = 2; i < argc - 1; i++) if (!strcmp(argv[i], "--conf")) confPath = argv[i + 1];
    auto cf = readConf(confPath);
    auto get = [&](const char* k, const std::string& d) { auto it = cf.find(k); return it == cf.end() || it->second.empty() ? d : it->second; };
    static EngineCore core; core.boot(true); g_rt = &core;
    static Router router(core);
    core.revGate = get("rev_gate", "on") != "off";
    core.baseLeadMs = (float)atof(get("clock_lead_ms", "0").c_str()); core.lock.leadMs = core.baseLeadMs;
    router.followClock = get("follow_clock", "on") != "off"; core.lockOn = router.followClock && get("clock_lock", "on") != "off"; router.octProb = (float)atof(get("octprob", "0").c_str());
    core.paramBudget = 128; core.slotBudget = 1;                                  // bound the audio-thread cost of a PMOR patch load (params / sample slots applied per 64-frame block)
    core.dropBpmParam = router.followClock;                                      // Demiurge owns the tempo: PMOR's BPM value never reaches the grid
    { int cm = atoi(get("coalesce_ms", "8").c_str()); router.coalesceMs = cm < 0 ? 0u : cm > 50 ? 50u : (uint32_t)cm; }
    static BodySync body; body.enabled = router.followClock && get("body_sync", "on") != "off";
    body.log = [](const std::string& s) { fprintf(stderr, "pmor-engine: %s\n", s.c_str()); };
    core.onBpm = [](float b) { body.bpm(b); };
    const std::string fxmap = get("fxmap", H + "/demiurge/pmor_fxmap.tsv"); std::string err;
    if (FILE* t = fopen(fxmap.c_str(), "r")) { fclose(t); if (!router.loadMap(fxmap.c_str(), &err)) fprintf(stderr, "pmor-engine: fxmap %s: %s (built-in bank-1 table kept)\n", fxmap.c_str(), err.c_str()); else fprintf(stderr, "pmor-engine: fxmap %s loaded\n", fxmap.c_str()); }
    else fprintf(stderr, "pmor-engine: no fxmap at %s: bank 1 only\n", fxmap.c_str());

    static StateStore* store = nullptr; const std::string statePath = get("state", H + "/demiurge/state/pmor_engine_state.json");
    if (statePath != "off") { store = new StateStore(statePath, router, core); SrcScope sc(PS_STATE); store->restoreFromFile(); }   // restore BEFORE the first callback; later events (neuralgrid resend, PMOR CDC sync) overwrite
    { SrcScope sc(PS_ENGINE); applyEngineDefaults(core); }                                                    // engine default sounds (engine_defaults.h): only ids nothing set (restored state wins), then they persist like any param
    if (store) { store->start(); store->writeNow(); }                             // the defaults are now ordinary params: persisted from the first write on

    jack_status_t st; jack_client_t* jc = jack_client_open("pmor_engine", JackNoStartServer, &st);
    if (!jc) { fprintf(stderr, "pmor-engine: no JACK server\n"); return 1; }
    const uint32_t rate = jack_get_sample_rate(jc);
    if (rate != 48000) fprintf(stderr, "pmor-engine: WARNING JACK rate %u != 48000: the core is natively 48 kHz (no resampler); pitch/time will be wrong\n", rate);
    g_oL = jack_port_register(jc, "out_0", JACK_DEFAULT_AUDIO_TYPE, JackPortIsOutput, 0);
    g_oR = jack_port_register(jc, "out_1", JACK_DEFAULT_AUDIO_TYPE, JackPortIsOutput, 0);
    jack_set_process_callback(jc, rtProcess, (void*)(uintptr_t)rate);
    jack_set_xrun_callback(jc, [](void*) { g_xrun++; return 0; }, nullptr);

    // MIDI thread (pool reader). Optional pin + FIFO so a stuck core never delays note-ons; the audio thread is PipeWire's.
    static PoolIn pool(router, &core); pool.body = &body;
    pool.ngGate = get("ng_gate", "on") != "off";
    { int tm = atoi(get("off_tail_ms", "4000").c_str()); core.offTailSamples = (uint32_t)(tm < 0 ? 0 : tm > 30000 ? 30000 : tm) * 48u; }
    if (pool.ngGate) { core.startClosed(); router.active = false; pool.active = false; }          // boot straight into OFF; the first presence scan opens it when a session is up
    std::thread mt([&]() {
        const int cpu = atoi(get("cpu", "-1").c_str()); if (cpu >= 0) { cpu_set_t s; CPU_ZERO(&s); CPU_SET(cpu, &s); sched_setaffinity(0, sizeof s, &s); }
        const int rtp = atoi(get("rt", "0").c_str()); if (rtp > 0) { struct sched_param sp; sp.sched_priority = rtp; if (sched_setscheduler(0, SCHED_FIFO, &sp) != 0) fprintf(stderr, "pmor-engine: SCHED_FIFO %d refused\n", rtp); }
        pool.loop("pmor_engine");
    });

    static CdcHost host; static SlotWire* wire = nullptr; const std::string cdc = get("cdc", "auto");
    if (cdc != "off") {
        host.port = cdc; wire = new SlotWire(host.client(), core, get("cache", H + "/demiurge/pmor_cache"));
        host.client().onInfo = [](const std::string& s) { fprintf(stderr, "pmor-engine: CDC %s\n", s.c_str()); };
        host.log = [](const std::string& s) { fprintf(stderr, "pmor-engine: cdc %s\n", s.c_str()); };
        body.sendTempo = [](double b) { host.setTempo(b); };
        body.sendJoinPrep = []() { host.joinPrep(); };
        body.sendJoin = [](int spp) { host.join(spp); };
        body.linkReady = []() { return host.state.load() == pmorhost::Client::READY; };
        host.client().onStatus = [](const std::map<std::string, std::string>& m) { body.status(m); };      // CdcHost::start() chains its own mode check after this
        host.client().onJoin = [](bool ok, int spp, const std::string& t) { body.joined(ok, spp, t); };
        host.start();
    }
    lo_server_thread osc = nullptr;
    if (get("osc_port", "") != "") {
        osc = lo_server_thread_new(get("osc_port", "").c_str(), [](int, const char* m, const char* t) { fprintf(stderr, "osc error %s %s\n", m ? m : "", t ? t : ""); });
        lo_server_thread_add_method(osc, "/pmor/param", "if", [](const char*, const char*, lo_arg** a, int, lo_message, void*) { SrcScope sc(PS_OSC); host.setParam((uint16_t)a[0]->i, a[1]->f); core.queue(pmorhc::HE_PARAM, (uint16_t)a[0]->i, a[1]->f); return 0; }, nullptr);
        lo_server_thread_add_method(osc, "/pmor/tempo", "f", [](const char*, const char*, lo_arg** a, int, lo_message, void*) { SrcScope sc(PS_OSC); host.setTempo(a[0]->f); core.queue(EX_BPM, 0, a[0]->f); return 0; }, nullptr);
        lo_server_thread_add_method(osc, "/pmor/join", "i", [](const char*, const char*, lo_arg** a, int, lo_message, void*) { host.join(a[0]->i); return 0; }, nullptr);
        lo_server_thread_add_method(osc, "/pmor/drum", "if", [](const char*, const char*, lo_arg** a, int, lo_message, void*) { SrcScope sc(PS_OSC); core.queue(pmorhc::HE_DRUM, (uint16_t)(a[0]->i & 15), a[1]->f); return 0; }, nullptr);
        lo_server_thread_start(osc);
    }
    static Control* ctl = nullptr; const std::string ctlPort = get("ctl_port", "8093");
    if (ctlPort != "off" && ctlPort != "") {
        Control::Deps d; d.core = &core; d.router = &router; d.presetsDir = get("presets", H + "/demiurge/state/pmor_presets"); d.samplesDir = get("samples", H + "/demiurge/state/pmor_samples");
        d.status = [cdc](CtlStatus& st) {
            st.cb = g_cb.load(); st.overrun = g_overrun.load(); st.xrun = g_xrun.load(); st.worstPpm = g_worst_ppm.load(); st.midiEvents = pool.events.load(); st.pmor = (int)pool.pmorPresent.load(); st.ng = (int)pool.ngPresent.load();
            st.stateWrites = store ? store->writes.load() : 0u; st.cdc = cdc != "off" ? host.client().stateName() : "off"; st.lockOn = core.lockOn ? 1 : 0; st.running = core.lock.running() ? 1 : 0;
            core.lock.ferr(&st.ferrMean, &st.ferrP99, &st.ferrMax); st.bpm = clk.bpm; st.bodySync = body.enabled ? 1 : 0; };
        if (cdc != "off" && get("web_to_pmor", "off") == "on") d.toPmor = [](uint16_t id, float v) { host.setParam(id, v); };
        ctl = new Control(d); const int bp = ctl->start(atoi(ctlPort.c_str()));
        if (bp < 0) fprintf(stderr, "pmor-engine: control interface: cannot bind 127.0.0.1:%s (web UI offline; audio unaffected)\n", ctlPort.c_str()); else fprintf(stderr, "pmor-engine: control interface on 127.0.0.1:%d (web_to_pmor %s)\n", bp, d.toPmor ? "on" : "off");
    }
    jack_activate(jc);                    // NO jack_connect anywhere: wiring belongs to the Demiurge launcher
    signal(SIGINT, [](int) { g_stop = true; }); signal(SIGTERM, [](int) { g_stop = true; });
    fprintf(stderr, "pmor-engine: running (rate %u, buffer %u, fxmap %s, cdc %s)\n", rate, jack_get_buffer_size(jc), fxmap.c_str(), cdc.c_str());
    int tick = 0;
    while (!g_stop) {
        usleep(100000);
        if (wire) { wire->linkChanged(); if (host.state.load() != pmorhost::Client::READY) body.linkLost(); }
        if (++tick % 100 == 0) {
            fprintf(stderr, "pmor-engine: cb=%u overrun=%u worst=%.1f%% of budget xrun=%u midi_events=%u dropped_ev=%u pmor=%u ng=%u gate=%s active=%d asleep=%d sleeps=%u\n", g_cb.load(), g_overrun.load(), g_worst_ppm.load() / 1e4,
                    g_xrun.load(), pool.events.load(), core.dropped.load(), pool.pmorPresent.load(), pool.ngPresent.load(), pool.ngGate ? "on" : "off", pool.active.load() ? 1 : 0, core.asleepNow.load() ? 1 : 0, core.sleeps.load());
            uint32_t fm, fp, fx; const uint32_t fn = core.lock.ferr(&fm, &fp, &fx);
            fprintf(stderr, "pmor-engine: lock=%s running=%d ferr_us=%u/%u/%u n=%u snaps=%u slews=%u starts=%u spp=%u drops=%u rev_gated=%u bpm=%.2f state_writes=%u\n", core.lockOn ? "on" : "off", (int)core.lock.running(), fm, fp, fx, fn,
                    core.lock.snaps, core.lock.slews, core.lock.starts, core.lock.sppRepos, core.lockDrops.load(), core.revGated.load(), clk.bpm, store ? store->writes.load() : 0u);
            if (wire) fprintf(stderr, "pmor-engine: cdc=%s state=%s opens=%u closes=%u resyncs=%u busy=%u coalesced=%llu bpm_param_dropped=%u lead_ms=%.1f %s\n", cdc.c_str(), host.client().stateName(), host.opens.load(), host.closes.load(), host.resyncs.load(), host.busyRefusals.load(),
                              router.coalesced, core.bpmDropped.load(), core.lock.leadMs, body.statusLine().c_str());
            if (core.nonFinite.load()) fprintf(stderr, "pmor-engine: WARNING %u non-finite event values refused (NaN/inf)\n", core.nonFinite.load());
            g_worst_ppm = 0;
        }
    }
    if (ctl) ctl->stop();
    if (store) store->stop();
    jack_client_close(jc); pool.run = false; mt.join(); if (cdc != "off") host.stop(); if (osc) lo_server_thread_free(osc);
    return 0;
}

}  // namespace neptr

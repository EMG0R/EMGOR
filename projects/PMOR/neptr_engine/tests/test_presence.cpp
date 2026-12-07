// test_presence: PoolIn's source presence (the `ng=` / `pmor=` counters of the `run` log) against a REAL alsa-seq graph. Run on a box that is not the live rig
// (needs /dev/snd/seq; creates private seq clients only; never touches Midi Through wiring). Usage: test_presence
#include <stdio.h>
#include <unistd.h>
#include <thread>
#include <alsa/asoundlib.h>
#include "pool_in.h"
using namespace neptr;
struct Sink : EvSink { bool ev(uint8_t, uint16_t, float) override { return true; } };
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } else { printf("ok:   " __VA_ARGS__); printf("\n"); } } while (0)
int main() {
    Sink s; Router r(s); PoolIn pool(r); pool.clockClientName = "nbt_noclock"; std::thread t([&]() { pool.loop("pmor_engine_test"); });   // never subscribe to a real demiurge_clock
    usleep(500000); CHECK(pool.ngPresent == 0, "no neuralgrid client yet: ng=0");
    snd_seq_t* q; if (snd_seq_open(&q, "default", SND_SEQ_OPEN_DUPLEX, 0) < 0) { printf("no alsa seq here\n"); pool.run = false; t.join(); return 3; }
    snd_seq_set_client_name(q, "neuralgrid-in"); int p = snd_seq_create_simple_port(q, "out", SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_READ | SND_SEQ_PORT_CAP_SUBS_WRITE, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION); (void)p;
    for (int i = 0; i < 60 && !pool.ngPresent; i++) usleep(100000);
    CHECK(pool.ngPresent == 1, "client named neuralgrid-in appears: ng=1 within 6 s (flip, announce or 2 s rescan)");
    snd_seq_close(q);
    for (int i = 0; i < 60 && pool.ngPresent; i++) usleep(100000);
    CHECK(pool.ngPresent == 0, "client gone: ng=0 again");
    pool.run = false; t.join();
    // ---- OFF gate: ng_gate on = presence is the port `neuralgrid-link` (neptr-netbridge creates it only while the AppleMIDI session is UP; the client itself stays in the graph)
    {
        Sink s2; Router r2(s2); EngineCore core; PoolIn g(r2, &core); g.clockClientName = "nbt_noclock"; g.ngGate = true; g.active = false; r2.active = false; core.startClosed();
        std::thread t2([&]() { g.loop("pmor_engine_test2"); });
        snd_seq_t* b; snd_seq_open(&b, "default", SND_SEQ_OPEN_DUPLEX, 0); snd_seq_set_client_name(b, "neuralgrid-in");
        snd_seq_create_simple_port(b, "out", SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_READ | SND_SEQ_PORT_CAP_SUBS_WRITE, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION);
        usleep(3500000);
        CHECK(g.ngPresent == 0 && !g.active && !r2.active && !core.gateOn, "gate: client neuralgrid-in present but NO link port -> ng=0, engine OFF");
        int lp = snd_seq_create_simple_port(b, "neuralgrid-link", SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION);
        for (int i = 0; i < 60 && !g.active; i++) usleep(100000);
        CHECK(g.ngPresent == 1 && g.active && r2.active && core.gateOn, "gate: link port appears -> ng=1, engine ON (router + core open)");
        snd_seq_delete_simple_port(b, lp);
        for (int i = 0; i < 60 && g.active; i++) usleep(100000);
        CHECK(g.ngPresent == 0 && !g.active && !r2.active && !core.gateOn, "gate: link port removed (session lost), client still in the graph -> OFF again");
        snd_seq_close(b); g.run = false; t2.join();
    }
    printf("%d failed\n", fails); return fails != 0;
}

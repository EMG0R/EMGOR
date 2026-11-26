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
    Sink s; Router r(s); PoolIn pool(r); std::thread t([&]() { pool.loop("pmor_engine_test"); });
    usleep(500000); CHECK(pool.ngPresent == 0, "no neuralgrid client yet: ng=0");
    snd_seq_t* q; if (snd_seq_open(&q, "default", SND_SEQ_OPEN_DUPLEX, 0) < 0) { printf("no alsa seq here\n"); pool.run = false; t.join(); return 3; }
    snd_seq_set_client_name(q, "neuralgrid-in"); int p = snd_seq_create_simple_port(q, "out", SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_READ | SND_SEQ_PORT_CAP_SUBS_WRITE, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION); (void)p;
    for (int i = 0; i < 60 && !pool.ngPresent; i++) usleep(100000);
    CHECK(pool.ngPresent == 1, "client named neuralgrid-in appears: ng=1 within 6 s (flip, announce or 2 s rescan)");
    snd_seq_close(q);
    for (int i = 0; i < 60 && pool.ngPresent; i++) usleep(100000);
    CHECK(pool.ngPresent == 0, "client gone: ng=0 again");
    pool.run = false; t.join(); printf("%d failed\n", fails); return fails != 0;
}

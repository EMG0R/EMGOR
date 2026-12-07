// pool_in.h -- ALSA-seq reader for the shared Demiurge MIDI pool (Midi Through 14:0) + source presence.
// The launcher (midi::wire_bus) connects Midi Through <-> this client's port 0 itself, because the stage's seq client name = the stage file's basename ("pmor_engine").
// This reader never sends anything: port 0 is readable only so the launcher's `aconnect <client>:0 "Midi Through"` succeeds.
// Presence (the pool strips senders, so disconnect = "the client left the seq graph"): system Announce is subscribed; on any client/port exit or
// unsubscribe, and every 2 s, the clients are re-scanned. PMOR = a client whose card has USB vendor cafe (or a name containing "pmor");
// neuralgrid = a client or port whose name contains "neuralgrid" (the netbridge's `neuralgrid-in`). present -> absent calls Router::sourceGone(src).
// PMOR is detected by USB vendor cafe ONLY (never by name: our own client `pmor_engine` and the clock relay `pmor-relay-in` both contain "pmor"; that made pmor=1 with no PMOR plugged in).
// CLOCK: port 1 `clock` is subscribed DIRECTLY to the `demiurge_clock` client (rescanned every 2 s). F8/FA/FB/FC/F2 are accepted from that client's events ONLY and feed the
// phase lock (clock_lock.h); realtime arriving through the pool (port 0, sender stripped) is ignored when the lock is on, so no other source's F8 can move the grid.
// OUTPUT: this client never transmits (opened INPUT-only; there is no seq output call anywhere in src/). The launcher also wires `pmor_engine:0 -> Midi Through`; nothing ever travels that way.
#pragma once
#include <alsa/asoundlib.h>
#include <limits.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <atomic>
#include <string>
#include "ng_router.h"
#include "body_sync.h"
#include "findport_linux.h"

namespace neptr {

class PoolIn {
public:
    explicit PoolIn(Router& r, EngineCore* core = nullptr) : r_(r), core_(core) {}
    std::atomic<bool> run {true};
    std::atomic<uint32_t> events {0}, pmorPresent {0}, ngPresent {0};
    bool verbose = false;
    // OFF gate (EMGOR 2026-12-07): the engine only runs while a neuralgrid SESSION is live. neptr-netbridge keeps its seq client `neuralgrid-in` in the graph while the peer is gone, so the client
    // name says nothing; the bridge creates the port `neuralgrid-link` when the AppleMIDI session is UP and removes it when it is lost. ngGate on = ng presence is that port, and `active` follows it
    // (conf ng_gate; off = old behaviour: ng = any client/port named neuralgrid, always active). `active` flips on the MIDI thread; the core's gateOn follows through core_->gateOn.
    bool ngGate = false;
    std::atomic<bool> active {true};
    std::string linkPort = "neuralgrid-link";
    std::string clockClientName = "demiurge_clock";             // tests point this at a private client so a test never subscribes to the live daemon
    BodySync* body = nullptr;                                   // PMOR body bridge: sees every demiurge_clock event (TEMPO/JOIN), independent of clock_lock

    void loop(const char* clientName = "pmor_engine") {
        snd_seq_t* seq;
        if (snd_seq_open(&seq, "default", SND_SEQ_OPEN_INPUT, 0) < 0) { fprintf(stderr, "pmor-engine: alsa-seq open failed\n"); return; }
        snd_seq_nonblock(seq, 1);      // REQUIRED: poll() says "readable", then the drain loop below must end with -EAGAIN. In blocking mode snd_seq_event_input() blocked once the FIFO was empty, so
                                       // the rescan after the drain (and the 2 s timer) never ran: presence was frozen at the first scan (ng=0 with neuralgrid-in connected) and sourceGone never fired.
        snd_seq_set_client_name(seq, clientName);
        const int mine = snd_seq_create_simple_port(seq, "in", SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE | SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ,
                                                    SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION);
        clockPort_ = snd_seq_create_simple_port(seq, "clock", SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE, SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION);
        snd_seq_connect_from(seq, mine, SND_SEQ_CLIENT_SYSTEM, SND_SEQ_PORT_SYSTEM_ANNOUNCE);
        scan_(seq, true);
        time_t lastScan = time(nullptr);
        struct pollfd pfd; snd_seq_poll_descriptors(seq, &pfd, 1, POLLIN);
        while (run) {
            if (poll(&pfd, 1, 250) > 0) {
                snd_seq_event_t* ev = nullptr; bool rescan = false;
                while (snd_seq_event_input(seq, &ev) >= 0 && ev) {
                    if (ev->dest.port == clockPort_) { clockEvent_(ev); continue; }
                    const bool lockOn = core_ && core_->lockOn;
                    switch (ev->type) {
                        case SND_SEQ_EVENT_NOTEON:     events++; r_.in(0x90 | (ev->data.note.channel & 15), ev->data.note.note, ev->data.note.velocity); break;
                        case SND_SEQ_EVENT_NOTEOFF:    events++; r_.in(0x80 | (ev->data.note.channel & 15), ev->data.note.note, 0); break;
                        case SND_SEQ_EVENT_CONTROLLER: events++; r_.in(0xB0 | (ev->data.control.channel & 15), ev->data.control.param, ev->data.control.value); break;
                        case SND_SEQ_EVENT_PGMCHANGE:  events++; r_.in(0xC0 | (ev->data.control.channel & 15), ev->data.control.value, 0); break;
                        case SND_SEQ_EVENT_PITCHBEND:  { events++; int v = ev->data.control.value + 8192; r_.in(0xE0 | (ev->data.control.channel & 15), v & 127, (v >> 7) & 127); } break;
                        case SND_SEQ_EVENT_START:      if (!lockOn) r_.realtime(0xFA); break;     // lock on: transport comes from the demiurge_clock client only
                        case SND_SEQ_EVENT_STOP:       if (!lockOn) r_.realtime(0xFC); break;
                        case SND_SEQ_EVENT_CLIENT_EXIT: case SND_SEQ_EVENT_PORT_EXIT: case SND_SEQ_EVENT_PORT_UNSUBSCRIBED: case SND_SEQ_EVENT_CLIENT_START: case SND_SEQ_EVENT_PORT_START: rescan = true; break;
                        default: break;                                   // CLOCK, CONTINUE, SONGPOS, SysEx, everything else: not for the engine
                    }
                }
                if (rescan) scan_(seq, false);
            }
            time_t now = time(nullptr); if (now - lastScan >= 2) { lastScan = now; scan_(seq, false); }
        }
        snd_seq_close(seq);
    }

private:
    void clockEvent_(snd_seq_event_t* ev) {
        if (!active.load(std::memory_order_relaxed)) return;                              // OFF: no phase lock, no TEMPO/JOIN toward a PMOR body
        if (ev->source.client != clockClient_) return;                                    // only the demiurge_clock client
        using K = ClockLock::Kind; using B = BodySync::Kind;
        const bool lk = core_ && core_->lockOn;                                          // the phase lock needs follow_clock + clock_lock; the body bridge does not
        switch (ev->type) {
            case SND_SEQ_EVENT_CLOCK:    if (lk) core_->clockIn(K::TICK); if (body) body->clockEvent(B::TICK); break;
            case SND_SEQ_EVENT_START:    if (lk) core_->clockIn(K::START); if (body) body->clockEvent(B::START); break;
            case SND_SEQ_EVENT_CONTINUE: if (lk) core_->clockIn(K::CONT); if (body) body->clockEvent(B::CONT); break;
            case SND_SEQ_EVENT_STOP:     if (lk) { core_->clockIn(K::STOP); r_.realtime(0xFC); } if (body) body->clockEvent(B::STOP); break;      // + release held notes (router)
            case SND_SEQ_EVENT_SONGPOS:  if (lk) core_->clockIn(K::SPP, (uint16_t)(ev->data.control.value & 0x3FFF)); if (body) body->clockEvent(B::SPP, (uint16_t)(ev->data.control.value & 0x3FFF)); break;
            default: break;
        }
    }
    static std::string lower_(std::string s) { for (auto& c : s) c = (char)tolower((unsigned char)c); return s; }
    static bool cardIsPmor_(int card) {
        char p[128]; snprintf(p, sizeof p, "/sys/class/sound/card%d/device", card); char rp[PATH_MAX]; if (!realpath(p, rp)) return false;
        std::string d = rp;
        for (int up = 0; up < 4; up++) { std::string v = readSmall_(d + "/idVendor"); if (!v.empty()) return lower_(v) == "cafe"; size_t s = d.rfind('/'); if (s == std::string::npos) break; d.resize(s); }
        return false;
    }
    void scan_(snd_seq_t* seq, bool first) {
        bool pm = false, ng = false;
        snd_seq_client_info_t* ci; snd_seq_port_info_t* pi; snd_seq_client_info_alloca(&ci); snd_seq_port_info_alloca(&pi);
        snd_seq_client_info_set_client(ci, -1);
        while (snd_seq_query_next_client(seq, ci) >= 0) {
            const int c = snd_seq_client_info_get_client(ci); if (c == SND_SEQ_CLIENT_SYSTEM) continue;
            const std::string n = lower_(snd_seq_client_info_get_name(ci)); const int card = snd_seq_client_info_get_card(ci);
            if (card >= 0 && cardIsPmor_(card)) pm = true;                       // USB vendor cafe only
            if (!ngGate && n.find("neuralgrid") != std::string::npos) ng = true;
            if (n == clockClientName && c != snd_seq_client_id(seq)) {              // direct subscription: demiurge_clock:* -> our port `clock`
                clockClient_ = c; snd_seq_port_info_set_client(pi, c); snd_seq_port_info_set_port(pi, -1);
                while (snd_seq_query_next_port(seq, pi) >= 0)
                    if ((snd_seq_port_info_get_capability(pi) & (SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ)) == (SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ))
                        snd_seq_connect_from(seq, clockPort_, c, snd_seq_port_info_get_port(pi));      // -EBUSY when already connected: fine
                snd_seq_port_info_set_port(pi, -1);
            }
            snd_seq_port_info_set_client(pi, c); snd_seq_port_info_set_port(pi, -1);
            while (snd_seq_query_next_port(seq, pi) >= 0) { const std::string pn = lower_(snd_seq_port_info_get_name(pi)); if (pn.find(ngGate ? linkPort : std::string("neuralgrid")) != std::string::npos) ng = true; }
        }
        if (!first) {
            if (pmorPresent && !pm) { fprintf(stderr, "pmor-engine: PMOR left the MIDI graph: releasing its notes/FX\n"); r_.sourceGone(SRC_PMOR); }
            if (ngPresent && !ng)   { fprintf(stderr, "pmor-engine: neuralgrid left the MIDI graph: releasing its notes/FX\n"); r_.sourceGone(SRC_NG); }
            if (!pmorPresent && pm) fprintf(stderr, "pmor-engine: PMOR present\n");
            if (!ngPresent && ng)   fprintf(stderr, "pmor-engine: neuralgrid present\n");
        }
        pmorPresent = pm; ngPresent = ng;
        const bool want = !ngGate || ng;
        if (want != active.load()) {
            if (!want) {                                                                  // closing: release what the sources hold, then drop the door, then let the core run out its tail
                fprintf(stderr, "pmor-engine: no neuralgrid session: engine OFF (silent after the %u ms tail, params kept, no clock/transport claim)\n", core_ ? core_->offTailSamples / 48 : 0u);
                r_.sourceGone(SRC_NG); r_.sourceGone(SRC_PMOR); r_.releaseAllNotes(); r_.active.store(false); active.store(false); if (core_) core_->gateOn.store(false, std::memory_order_release);
            } else {
                fprintf(stderr, "pmor-engine: neuralgrid session up: engine ON\n");
                r_.active.store(true); active.store(true); if (core_) core_->gateOn.store(true, std::memory_order_release);
            }
        }
    }
    Router& r_;
    EngineCore* core_ = nullptr;
    int clockPort_ = -1;
    int clockClient_ = -1;
};

}  // namespace neptr

// pool_in.h -- ALSA-seq reader for the shared Demiurge MIDI pool (Midi Through 14:0) + source presence.
// The launcher (midi::wire_bus) connects Midi Through <-> this client's port 0 itself, because the stage's seq client name = the stage file's basename ("pmor_engine").
// This reader never sends anything: port 0 is readable only so the launcher's `aconnect <client>:0 "Midi Through"` succeeds.
// Presence (the pool strips senders, so disconnect = "the client left the seq graph"): system Announce is subscribed; on any client/port exit or
// unsubscribe, and every 2 s, the clients are re-scanned. PMOR = a client whose card has USB vendor cafe (or a name containing "pmor");
// neuralgrid = a client or port whose name contains "neuralgrid" (rtpmidid's `neuralgrid-in`). present -> absent calls Router::sourceGone(src).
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
#include "findport_linux.h"

namespace neptr {

class PoolIn {
public:
    explicit PoolIn(Router& r) : r_(r) {}
    std::atomic<bool> run {true};
    std::atomic<uint32_t> events {0}, pmorPresent {0}, ngPresent {0};
    bool verbose = false;

    void loop(const char* clientName = "pmor_engine") {
        snd_seq_t* seq;
        if (snd_seq_open(&seq, "default", SND_SEQ_OPEN_INPUT, 0) < 0) { fprintf(stderr, "pmor-engine: alsa-seq open failed\n"); return; }
        snd_seq_set_client_name(seq, clientName);
        const int mine = snd_seq_create_simple_port(seq, "in", SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE | SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ,
                                                    SND_SEQ_PORT_TYPE_MIDI_GENERIC | SND_SEQ_PORT_TYPE_APPLICATION);
        snd_seq_connect_from(seq, mine, SND_SEQ_CLIENT_SYSTEM, SND_SEQ_PORT_SYSTEM_ANNOUNCE);
        scan_(seq, true);
        time_t lastScan = time(nullptr);
        struct pollfd pfd; snd_seq_poll_descriptors(seq, &pfd, 1, POLLIN);
        while (run) {
            if (poll(&pfd, 1, 250) > 0) {
                snd_seq_event_t* ev = nullptr; bool rescan = false;
                while (snd_seq_event_input(seq, &ev) >= 0 && ev) {
                    switch (ev->type) {
                        case SND_SEQ_EVENT_NOTEON:     events++; r_.in(0x90 | (ev->data.note.channel & 15), ev->data.note.note, ev->data.note.velocity); break;
                        case SND_SEQ_EVENT_NOTEOFF:    events++; r_.in(0x80 | (ev->data.note.channel & 15), ev->data.note.note, 0); break;
                        case SND_SEQ_EVENT_CONTROLLER: events++; r_.in(0xB0 | (ev->data.control.channel & 15), ev->data.control.param, ev->data.control.value); break;
                        case SND_SEQ_EVENT_PGMCHANGE:  events++; r_.in(0xC0 | (ev->data.control.channel & 15), ev->data.control.value, 0); break;
                        case SND_SEQ_EVENT_PITCHBEND:  { events++; int v = ev->data.control.value + 8192; r_.in(0xE0 | (ev->data.control.channel & 15), v & 127, (v >> 7) & 127); } break;
                        case SND_SEQ_EVENT_START:      r_.realtime(0xFA); break;
                        case SND_SEQ_EVENT_STOP:       r_.realtime(0xFC); break;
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
            if (n.find("pmor") != std::string::npos || (card >= 0 && cardIsPmor_(card))) pm = true;
            if (n.find("neuralgrid") != std::string::npos) ng = true;
            snd_seq_port_info_set_client(pi, c); snd_seq_port_info_set_port(pi, -1);
            while (snd_seq_query_next_port(seq, pi) >= 0) { const std::string pn = lower_(snd_seq_port_info_get_name(pi)); if (pn.find("neuralgrid") != std::string::npos) ng = true; }
        }
        if (!first) {
            if (pmorPresent && !pm) { fprintf(stderr, "pmor-engine: PMOR left the MIDI graph: releasing its notes/FX\n"); r_.sourceGone(SRC_PMOR); }
            if (ngPresent && !ng)   { fprintf(stderr, "pmor-engine: neuralgrid left the MIDI graph: releasing its notes/FX\n"); r_.sourceGone(SRC_NG); }
            if (!pmorPresent && pm) fprintf(stderr, "pmor-engine: PMOR present\n");
            if (!ngPresent && ng)   fprintf(stderr, "pmor-engine: neuralgrid present\n");
        }
        pmorPresent = pm; ngPresent = ng;
    }
    Router& r_;
};

}  // namespace neptr

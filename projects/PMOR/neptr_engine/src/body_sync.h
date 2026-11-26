// body_sync.h -- the PMOR body <-> Demiurge transport bridge (non-RT; MIDI thread + CDC thread). PMOR_BODY.md, rules C1-C2.
// What the Max device did with Live's transport (pmor_tempo.js, pmor_join.js), done here against Demiurge:
//   TEMPO : Demiurge's tempo (the ch16 CC120/121 wire, EngineCore::onBpm) is sent to PMOR as `TEMPO <bpm_milli>` so a cold Start lands at the right tempo from tick 0.
//           PMOR's own BPM is never taken back (EngineCore::dropBpmParam): Demiurge is the only tempo source.
//   JOIN  : PMOR connected (or re-synced) while Demiurge already plays: PMOR sees F8 but no FA, so it stays running=0 and its sequencers never run. At a 16th boundary of
//           Demiurge's transport (counted from the demiurge_clock client's own START/CONTINUE/SPP + F8) the host sends `JOIN <spp16>` (joinPrep one 16th earlier holds bulk
//           sample pulls). Condition: PMOR READY, Demiurge running, PMOR STATUS running=0 and fresh, not joined within retryMs.
//           Position = 16ths since the last Start/Continue Demiurge sent. Demiurge sends no SPP and no periodic position: if the engine itself started mid-song the transport
//           state is unknown, nothing is joined (a wrong bar is worse than waiting for the next Start).
//   GUARD : STATUS policy MASTER/INTERNAL (QSPI CLOCKMODE, `cm=<setting>/<policy>`) while the session is STUDIO/EDIT: PMOR stays a clock source and may emit clock into the shared pool.
//           The host never changes that setting (it is PMOR's, and persists); it logs loudly (rate limited) and counts. The engine itself never transmits, so it cannot be a second master.
// Threads: clockEvent()/bpm() = the MIDI (pool) thread; status()/joined()/linkLost() = the CDC thread. Cross-thread state is atomic; the rest is single-thread.
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <atomic>
#include <functional>
#include <map>
#include <mutex>
#include <string>

namespace neptr {

class BodySync {
public:
    enum Kind : uint8_t { TICK = 0, START, CONT, STOP, SPP };
    // outputs, set by the owner before use (CdcHost::setTempo / joinPrep / join). They only post to the CDC thread.
    std::function<void(double)> sendTempo;
    std::function<void()>       sendJoinPrep;
    std::function<void(int)>    sendJoin;
    std::function<void(const std::string&)> log;
    std::function<bool()>       linkReady;          // CdcHost state == READY
    int64_t (*nowFn)() = &BodySync::monoMs;
    static int64_t monoMs() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
    bool     enabled = true;
    uint32_t retryMs = 4000, statusMaxAgeMs = 3500, warnEveryMs = 10000;
    std::atomic<uint32_t> joinsSent {0}, joinsOk {0}, joinsRefused {0}, masterWarns {0}, tempoSent {0};

    // ---- MIDI thread
    void bpm(float b) {                                         // Demiurge tempo wire
        if (!enabled || !sendTempo || !(b >= 40.f && b <= 400.f)) return;
        const long m = (long)(b * 1000.f + 0.5f); if (m == lastMilli_) return; lastMilli_ = m; tempoSent++; sendTempo((double)b);
    }
    // one event from the demiurge_clock client. tMs is only used for rate limits (nowFn when 0).
    void clockEvent(Kind k, uint16_t spp = 0) {
        if (!enabled) return;
        switch (k) {
            case START: running_ = true; base16_ = 0; tick_ = 0; prep_ = false; break;
            case CONT:  running_ = true; base16_ = sppPending_ ? sppVal_ : stop16_; sppPending_ = false; tick_ = 0; prep_ = false; break;
            case STOP:  if (running_) stop16_ = (base16_ + tick_ / 6u) & 0x3FFFu; running_ = false; prep_ = false; break;
            case SPP:   sppVal_ = spp & 0x3FFF; sppPending_ = true; if (running_) { base16_ = sppVal_; tick_ = 0; sppPending_ = false; } break;
            case TICK: {
                if (!running_) return;
                const uint32_t idx = tick_++;
                if (idx % 6u == 0u) boundary_((base16_ + idx / 6u) & 0x3FFFu);
            } break;
        }
        if (lost_.exchange(false)) prep_ = false;
    }
    bool demiurgeRunning() const { return running_; }

    // ---- CDC thread
    void status(const std::map<std::string, std::string>& m) {
        const int64_t t = nowFn();
        auto get = [&](const char* k) { auto it = m.find(k); return it == m.end() ? std::string() : it->second; };
        { std::lock_guard<std::mutex> l(mu_); last_ = m; }
        const std::string r = get("running"); pmorRunning_ = r.empty() ? -1 : atoi(r.c_str()); statusAt_ = t;
        const std::string mode = get("mode"), pol = get("policy");
        // The hazard is PMOR's own clock-mode setting: MASTER / INTERNAL keep it a clock source inside a STUDIO/EDIT session (AUTO / FOLLOW pin it to follower, silent on the bus; hw/studio.cpp studioFollow()).
        // `role` alone is not used: firmware without the role field makes the Client INFER it (no bus clock = master), which is a false alarm while Demiurge is stopped.
        if ((mode == "STUDIO" || mode == "EDIT") && (pol == "MASTER" || pol == "INTERNAL") && t - lastWarn_ >= (int64_t)warnEveryMs) {
            lastWarn_ = t; masterWarns++;
            if (log) log("WARNING PMOR clock mode is " + pol + " in a " + mode + " session (role " + get("role") + "): it can emit clock into the shared pool. Set PMOR's clock mode to AUTO or FOLLOW on the device (the host never changes it).");
        }
    }
    void joined(bool ok, int spp, const std::string& info) {
        if (ok) { joinsOk++; pmorRunning_ = 1; if (log) log("JOIN ok spp16=" + std::to_string(spp) + " tick_at_us=" + info); }
        else { joinsRefused++; if (log) log("JOIN refused (" + info + ") spp16=" + std::to_string(spp)); }
    }
    void linkLost() { pmorRunning_ = -1; statusAt_ = 0; lost_ = true; }
    std::string statusLine() {
        std::lock_guard<std::mutex> l(mu_); auto g = [&](const char* k) { auto it = last_.find(k); return it == last_.end() ? std::string("-") : it->second; };
        char b[384]; snprintf(b, sizeof b, "body: dem_running=%d pmor_mode=%s role=%s cm=%s running=%s ferr_us=%s joins=%u/%u/%u tempo_sent=%u master_warns=%u",
                              running_ ? 1 : 0, g("mode").c_str(), g("role").c_str(), g("cm").c_str(), g("running").c_str(), g("ferr_us").c_str(), joinsSent.load(), joinsOk.load(), joinsRefused.load(), tempoSent.load(), masterWarns.load());
        return b;
    }

private:
    bool wants_(int64_t t) const {
        if (!sendJoin || !linkReady || !linkReady()) return false;
        if (pmorRunning_.load() != 0) return false;                                  // running already, or no STATUS yet
        if (t - statusAt_.load() > (int64_t)statusMaxAgeMs) return false;
        return t - lastJoin_ >= (int64_t)retryMs;
    }
    void boundary_(uint32_t pos16) {                    // a 16th boundary tick of Demiurge's transport
        const int64_t t = nowFn();
        if (!wants_(t)) { prep_ = false; return; }
        if (!prep_) { if (sendJoinPrep) sendJoinPrep(); prep_ = true; return; }
        prep_ = false; lastJoin_ = t; joinsSent++; sendJoin((int)pos16);
    }
    bool running_ = false, sppPending_ = false, prep_ = false;
    uint32_t tick_ = 0, base16_ = 0, stop16_ = 0; uint16_t sppVal_ = 0;
    long lastMilli_ = -1; int64_t lastJoin_ = -1000000000, lastWarn_ = -1000000000;
    std::atomic<int> pmorRunning_ {-1}; std::atomic<int64_t> statusAt_ {0}; std::atomic<bool> lost_ {false};
    std::mutex mu_; std::map<std::string, std::string> last_;
};

}  // namespace neptr

// state_store.h -- persist pmor-engine's remembered state and restore it at start (EMGOR: FX params persist across reboot).
// What is remembered: neuralgrid's ch15 slot latches, macros CC112-115, CC64 (Router::Persist) and the last value of every HE_PARAM (synth algo from PC ch11, engine params).
// What is NOT: PMOR hardware state (ch5 holds, CDC-synced patch): PMOR is the source of truth for its own patch and the host never pushes remembered params to PMOR.
// Precedence at runtime: anything that arrives after the restore (neuralgrid's full resend, PMOR's CDC sync) is an ordinary event and simply overwrites.
// Threads: a dedicated writer thread polls two version counters every 250 ms and writes at most once per `minIntervalS` (default 2 s): tmp file + fsync + atomic rename.
// The audio thread never touches this class. restore() runs before the first callback (events go into the normal queue, applied at the top of block 0).
// File: ~/demiurge/state/pmor_engine_state.json  {"v":1,"fx":[slots],"macro":[mv x4],"mset":[0|1 x4],"cc64":n,"params":[[id,val],...]}
#pragma once
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <time.h>
#include <atomic>
#include <string>
#include <thread>
#include <vector>
#include "ng_router.h"

namespace neptr {

struct StateData { Router::Persist p; std::vector<std::pair<uint16_t, float>> params; };

class StateStore {
public:
    StateStore(const std::string& path, Router& r, EngineCore& c, double minIntervalS = 2.0) : path_(path), r_(r), c_(c), minS_(minIntervalS) {}
    std::atomic<uint32_t> writes {0};

    static std::string serialize(const StateData& d) {
        std::string s = "{\"v\":1,\"fx\":["; bool f = true;
        for (int i = 0; i < 64; i++) if (d.p.held[i]) { s += (f ? "" : ","); s += std::to_string(i); f = false; }
        s += "],\"macro\":["; for (int k = 0; k < 4; k++) { s += (k ? "," : ""); s += std::to_string(d.p.mv[k]); }
        s += "],\"mset\":["; for (int k = 0; k < 4; k++) { s += (k ? "," : ""); s += d.p.mset[k] ? "1" : "0"; }
        s += "],\"cc64\":" + std::to_string(d.p.base) + ",\"params\":[";
        char b[64]; f = true; for (auto& pr : d.params) { snprintf(b, sizeof b, "%s[%u,%.9g]", f ? "" : ",", (unsigned)pr.first, (double)pr.second); s += b; f = false; }
        return s + "]}\n";
    }
    static bool parse(const std::string& s, StateData& d) {
        if (s.find("\"v\":1") == std::string::npos || s.empty() || s[s.size() - 1] != '\n' || s[s.size() - 2] != '}') return false;      // truncated file = refuse
        auto arr = [&](const char* key) -> const char* { size_t k = s.find(key); if (k == std::string::npos) return nullptr; size_t a = s.find('[', k); return a == std::string::npos ? nullptr : s.c_str() + a + 1; };
        const char* q = arr("\"fx\""); if (!q) return false;
        while (*q && *q != ']') { char* e; long v = strtol(q, &e, 10); if (e == q) return false; if (v < 0 || v > 63) return false; d.p.held[v] = true; q = e; if (*q == ',') q++; }
        q = arr("\"macro\""); if (!q) return false; for (int k = 0; k < 4; k++) { char* e; long v = strtol(q, &e, 10); if (e == q || v < 0 || v > 127) return false; d.p.mv[k] = (int16_t)v; q = e; if (*q == ',') q++; }
        q = arr("\"mset\""); if (!q) return false; for (int k = 0; k < 4; k++) { char* e; long v = strtol(q, &e, 10); if (e == q) return false; d.p.mset[k] = v != 0; q = e; if (*q == ',') q++; }
        size_t c = s.find("\"cc64\":"); if (c == std::string::npos) return false; d.p.base = atoi(s.c_str() + c + 7); if (d.p.base < -1 || d.p.base > 127) return false;
        q = arr("\"params\""); if (!q) return false;
        while (*q && *q != ']') { if (*q == '[') q++; char* e; long id = strtol(q, &e, 10); if (e == q || id < 0 || id > 65535 || *e != ',') return false; q = e + 1; double v = strtod(q, &e); if (e == q || *e != ']') return false; d.params.push_back({(uint16_t)id, (float)v}); q = e + 1; if (*q == ',') q++; }
        return true;
    }
    static bool load(const std::string& path, StateData& d) {
        FILE* f = fopen(path.c_str(), "r"); if (!f) return false; std::string s; char b[4096]; size_t n; while ((n = fread(b, 1, sizeof b, f)) > 0) s.append(b, n); fclose(f);
        StateData t; if (!parse(s, t)) { fprintf(stderr, "pmor-engine: state file %s unreadable: ignored\n", path.c_str()); return false; } d = t; return true;
    }
    // Replay into the live router/core BEFORE the first callback. Params first (algo, engine params), then neuralgrid's latches/macros/FSR.
    static void restore(const StateData& d, Router& r, EngineCore& c) { for (auto& pr : d.params) c.queue(pmorhc::HE_PARAM, pr.first, pr.second); r.restore(d.p); }
    bool restoreFromFile() { StateData d; if (!load(path_, d)) return false; restore(d, r_, c_); fprintf(stderr, "pmor-engine: state restored from %s (%zu params)\n", path_.c_str(), d.params.size()); return true; }

    bool snapshotNow(StateData& d) { d.p = r_.persist(); d.params.clear(); c_.paramSnapshot(d.params); return true; }
    bool writeNow() {                                           // writer thread (or shutdown/test), never the audio thread
        StateData d; snapshotNow(d); const std::string tmp = path_ + ".tmp"; const std::string s = serialize(d);
        std::string dir = path_.substr(0, path_.rfind('/')); if (!dir.empty()) mkdir(dir.c_str(), 0755);
        int fd = open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644); if (fd < 0) return false;
        bool ok = write(fd, s.data(), s.size()) == (ssize_t)s.size() && fsync(fd) == 0; close(fd);
        if (!ok || rename(tmp.c_str(), path_.c_str()) != 0) return false;
        writes++; return true;
    }
    void start() { run_ = true; seenR_ = r_.persistVer.load(); seenC_ = c_.paramVer.load(); th_ = std::thread([this]() { loop_(); }); }
    void stop() { run_ = false; if (th_.joinable()) th_.join(); if (dirty_()) writeNow(); }

private:
    bool dirty_() const { return r_.persistVer.load() != seenR_ || c_.paramVer.load() != seenC_; }
    static double now_() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
    void loop_() {
        double last = -1e9;
        while (run_) {
            struct timespec s = {0, 250000000}; nanosleep(&s, nullptr);
            if (dirty_() && now_() - last >= minS_) {
                seenR_ = r_.persistVer.load(); seenC_ = c_.paramVer.load(); last = now_();
                if (!writeNow()) { seenC_--; if (!warned_) { warned_ = true; fprintf(stderr, "pmor-engine: state write to %s FAILED (disk full / read-only?): retrying every %.0f s\n", path_.c_str(), minS_); } }   // stay dirty: a failed write is retried, not forgotten
                else warned_ = false;
            }
        }
    }
    std::string path_; Router& r_; EngineCore& c_; double minS_;
    std::atomic<bool> run_ {false}; std::thread th_; uint32_t seenR_ = 0, seenC_ = 0; bool warned_ = false;
};

}  // namespace neptr

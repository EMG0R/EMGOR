// control.h -- pmor-engine's local control interface (the web UI's only door into the engine). NOT on the RT thread.
//   TCP, bound to 127.0.0.1 ONLY (conf ctl_port, default 8093; off = no interface). One poll() thread; line protocol, UTF-8/ASCII, '\n' terminated.
//   request   <tag> <cmd> [args...]            tag = 1..16 chars [A-Za-z0-9_-], chosen by the client
//   reply     R <tag> <json>                    {"ok":1,...} or {"err":"code"}
//   events    E <json>                          only after `sub` (all connections may subscribe)
// Commands (see WEB_UI.md for the full table):
//   hello | schema | values | status | fxstate
//   set <id> <val> [cid]            any schema param, through EngineCore::queue (the same funnel PMOR's CDC pushes and neuralgrid's PC use): last writer wins.
//                                   Never echoed to its sender: the resulting change event carries the writer's cid and the web server skips that browser.
//                                   Forwarded to PMOR hardware only when conf web_to_pmor = on (default OFF: a SET_PARAM makes PMOR's patch dirty and it autosaves to ITS SD card).
//   fx <id> <0|1> [cid]             momentary FX hold (Router::webFx, a third source beside PMOR ch5 and neuralgrid); released when the connection drops or after 120 s
//   macro <0..3> <0..127>  |  fsr <0..127|-1>
//   audition drum <pad> <vel> | synth <note> <vel> [ms] | smp <slot> <vel>
//   presets | preset_save <name> <scope> | preset_load <name>      scope: all|synth|drums|sampler|seq|fx; files in conf presets dir (never PMOR's SD); an existing name keeps a .bak
//   samples | load_sample <slot> <file.aud>                       files from conf samples dir
//   sub | unsub
// Events: {"e":"p","c":[[id,val,src,cid],...]} param changes (<= 15 Hz, coalesced, last writer's src/cid), {"e":"resync"}, {"e":"f",...} FX/macro/FSR state on change,
//   {"e":"s",...} status on change, {"e":"m","l":,"r":} output peak on change (quantised), {"e":"h","d":[pads],"s":[slots]} trigger flashes.
// src codes: 0 none, 1 pmor, 2 ng (neuralgrid), 3 web, 4 osc, 5 state (restore), 6 preset, 7 engine.
// Rate limits (per connection, token bucket): set 1500/s burst 300, fx/macro/fsr 400/s burst 100, audition 20/s burst 10, everything else 50/s burst 20. Over the limit = {"err":"rate"}.
#pragma once
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <algorithm>
#include <atomic>
#include <functional>
#include <map>
#include <string>
#include <thread>
#include <vector>
#include "engine_core.h"
#include "ng_router.h"
#include "params.h"
#include "param.h"

namespace neptr {

struct CtlStatus {                         // filled by the owner (run_rt.h) from its own atomics; the control thread never touches the RT shell directly
    uint32_t cb = 0, overrun = 0, xrun = 0, worstPpm = 0, midiEvents = 0, droppedEv = 0, stateWrites = 0;
    int pmor = 0, ng = 0;                  // presence
    std::string cdc = "off";               // CDC state name
    int lockOn = 0, running = 0; uint32_t ferrMean = 0, ferrP99 = 0, ferrMax = 0; double bpm = 0;
    int bodySync = 0;
};

class Control {
public:
    struct Deps {
        EngineCore* core = nullptr; Router* router = nullptr;
        std::function<void(CtlStatus&)> status;                       // may be empty (tests)
        std::function<void(uint16_t, float)> toPmor;                  // forward a web SET to PMOR hardware (empty = off)
        std::string presetsDir, samplesDir;
        int tickMs = 66;                                              // ~15 Hz event cadence
    };
    explicit Control(const Deps& d) : d_(d) {}
    ~Control() { stop(); }
    // test knobs
    double setRate = 1500, setBurst = 300;
    std::atomic<uint32_t> rateRefused {0}, cmds {0};

    // port 0 = ephemeral (tests). Returns the bound port or -1.
    int start(int port) {
        lfd_ = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0); if (lfd_ < 0) return -1;
        int one = 1; setsockopt(lfd_, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
        sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); a.sin_port = htons((uint16_t)port);   // loopback only, by construction
        if (bind(lfd_, (sockaddr*)&a, sizeof a) != 0 || listen(lfd_, 8) != 0) { ::close(lfd_); lfd_ = -1; return -1; }
        socklen_t l = sizeof a; getsockname(lfd_, (sockaddr*)&a, &l); port_ = ntohs(a.sin_port);
        fcntl(lfd_, F_SETFL, fcntl(lfd_, F_GETFL) | O_NONBLOCK);
        for (int i = 0; i < 16; i++) { lastD_[i] = d_.core->drumHits_[i].load(); lastS_[i] = d_.core->smpHits_[i].load(); }
        run_ = true; th_ = std::thread([this]() { loop_(); });
        return port_;
    }
    void stop() { if (!run_.exchange(false)) return; if (th_.joinable()) th_.join(); for (auto& c : cs_) ::close(c.fd); cs_.clear(); if (lfd_ >= 0) ::close(lfd_); lfd_ = -1; }
    int port() const { return port_; }

private:
    struct Bucket { double t = 0, cap = 0, rate = 0, last = 0;
        bool take(double now) { if (last == 0) { t = cap; last = now; } t = std::min(cap, t + (now - last) * rate); last = now; if (t < 1.0) return false; t -= 1.0; return true; } };
    struct Conn { int fd; int id; std::string in, out; bool sub = false; Bucket bSet, bFx, bAud, bOth; };
    struct Pending { double due; uint16_t note; };

    static double now_() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
    static std::string num_(double v) { if (!(v == v) || v > 1e30 || v < -1e30) v = 0; char b[40]; snprintf(b, sizeof b, "%.9g", v); return b; }
    static std::string esc_(const std::string& s) { std::string o; for (unsigned char c : s) { if (c == '"' || c == '\\') { o += '\\'; o += (char)c; } else if (c < 32) o += ' '; else o += (char)c; } return o; }

    // ---- values -------------------------------------------------------------------------------------------------------------------------------------------
    float cur_(uint16_t id, uint8_t* src, uint16_t* cid) {
        EngineCore::ParamView pv; float v = 0.f;
        if (d_.core->paramShadow(id, pv)) { if (src) *src = pv.src; if (cid) *cid = pv.cid; return clamp_(id, pv.v); }
        if (src) *src = PS_NONE; if (cid) *cid = 0;
        if (!pmorParamGet(id, &v)) v = 0.f; return v;
    }
    static float clamp_(uint16_t id, float v) {                          // what pmorParamSet stores: clamp to the schema range, snap quantised params to integers
        const PmorParamDesc* p = pmorSchemaFind(id); if (!p) return v;
        if (v < p->min) v = p->min; if (v > p->max) v = p->max;
        if (p->flags & (PF_QUANT | PF_INT)) v = (float)(int)(v + (v >= 0 ? 0.5f : -0.5f));
        return v;
    }
    std::string schemaJson_() {
        std::string s = "{\"ok\":1,\"proto\":1,\"count\":" + std::to_string(pmorSchemaCount()) + ",\"params\":[";
        for (size_t i = 0; i < pmorSchemaCount(); i++) { const PmorParamDesc* p = pmorSchemaAt(i);
            s += (i ? ",[" : "["); s += std::to_string(p->id) + ",\"" + esc_(p->name) + "\"," + num_(p->min) + "," + num_(p->max) + "," + num_(p->def) + "," + std::to_string(p->flags) + ",\"" + esc_(p->group) + "\"]"; }
        return s + "]}";
    }
    std::string valuesJson_() {
        std::string s = "{\"ok\":1,\"v\":[";
        for (size_t i = 0; i < pmorSchemaCount(); i++) { const PmorParamDesc* p = pmorSchemaAt(i); uint8_t src; uint16_t cid; float v = cur_(p->id, &src, &cid);
            s += (i ? ",[" : "["); s += std::to_string(p->id) + "," + num_(v) + "," + std::to_string(src) + "," + std::to_string(cid) + "]"; }
        return s + "]}";
    }
    std::string fxJson_(bool event) {
        Router::View v; d_.router->view(v);
        std::string s = event ? "{\"e\":\"f\"" : "{\"ok\":1"; s += ",\"held\":[";
        bool f = true; for (int i = 0; i < 128; i++) if (v.fx[i]) { s += (f ? "" : ","); s += std::to_string(i); f = false; }
        s += "],\"web\":["; f = true; for (int i = 0; i < 128; i++) if (v.web[i]) { s += (f ? "" : ","); s += std::to_string(i); f = false; }
        s += "],\"macro\":[" + std::to_string(v.macro[0]) + "," + std::to_string(v.macro[1]) + "," + std::to_string(v.macro[2]) + "," + std::to_string(v.macro[3]) + "],\"fsr\":" + std::to_string(v.fsr) + ",\"notes\":" + std::to_string(v.notes) + "}";
        return s;
    }
    // `status` (request) carries everything incl. the counters; the event form carries only slow-changing fields so an idle engine streams NOTHING (the counters
    // cb/blocks/midi/ferr change every callback; the web page polls `status` itself while its STATUS tab is open).
    std::string statusJson_(bool event) {
        CtlStatus st; if (d_.status) d_.status(st);
        const EngineCore& c = *d_.core; char b[1000];
        if (event) snprintf(b, sizeof b, "{\"e\":\"s\",\"bpm\":%.1f,\"running\":%d,\"lock\":%d,\"worst\":%d,\"overrun\":%u,\"xrun\":%u,\"pmor\":%d,\"ng\":%d,\"cdc\":\"%s\",\"dropped\":%u,\"body_sync\":%d,\"slots\":[",
                            st.bpm, st.running, st.lockOn, (int)(st.worstPpm / 1e4 + 0.5), st.overrun, st.xrun, st.pmor, st.ng, esc_(st.cdc).c_str(), c.dropped.load() + st.droppedEv, st.bodySync);
        else snprintf(b, sizeof b, "{\"ok\":1,\"bpm\":%.2f,\"running\":%d,\"lock\":%d,\"ferr\":[%u,%u,%u],\"cb\":%u,\"overrun\":%u,\"xrun\":%u,\"worst\":%.1f,\"pmor\":%d,\"ng\":%d,\"cdc\":\"%s\",\"midi\":%u,\"dropped\":%u,\"pending\":%u,\"state_writes\":%u,\"blocks\":%u,\"body_sync\":%d,\"slots\":[",
                      st.bpm, st.running, st.lockOn, st.ferrMean, st.ferrP99, st.ferrMax, st.cb, st.overrun, st.xrun, st.worstPpm / 1e4, st.pmor, st.ng, esc_(st.cdc).c_str(), st.midiEvents,
                      c.dropped.load() + st.droppedEv, c.pendingParams(), st.stateWrites, c.blocks.load(), st.bodySync);
        std::string s = b; for (int i = 0; i < SMP_SLOTS; i++) { s += (i ? "," : ""); s += std::to_string(smp.len[i]); }
        return s + "]}";
    }

    // ---- presets ------------------------------------------------------------------------------------------------------------------------------------------
    static bool nameOk_(const std::string& n) { if (n.empty() || n.size() > 40) return false; for (char c : n) if (!(isalnum((unsigned char)c) || c == '_' || c == '-')) return false; return true; }
    static bool inScope_(const std::string& sc, uint16_t id) {
        const int dom = id >> 10; if (dom == PD_GLOBAL) return false;                                 // tempo / clock / scale belong to Demiurge and to PMOR's global page, never to a preset
        if (dom == PD_FX && (id & 1023) < 128) return false;                                           // FX engage is momentary state, not a value
        if (sc == "all") return true; if (sc == "synth") return dom == PD_SYNTH; if (sc == "drums") return dom == PD_DRUMS || (dom >= PD_DRUMSYN0 && dom <= PD_DRUMSYN3);
        if (sc == "sampler") return dom == PD_SAMPLER; if (sc == "seq") return dom == PD_SEQ; if (sc == "fx") return dom == PD_FX; return false;
    }
    std::string presetPath_(const std::string& n) { return d_.presetsDir + "/" + n + ".pre"; }
    std::string presetsJson_() {
        std::string s = "{\"ok\":1,\"dir\":\"" + esc_(d_.presetsDir) + "\",\"presets\":["; bool first = true;
        if (DIR* D = opendir(d_.presetsDir.c_str())) {
            std::vector<std::string> names; while (dirent* e = readdir(D)) { std::string f = e->d_name; if (f.size() > 4 && f.substr(f.size() - 4) == ".pre") names.push_back(f.substr(0, f.size() - 4)); }
            closedir(D); std::sort(names.begin(), names.end());
            for (auto& n : names) {
                FILE* fp = fopen(presetPath_(n).c_str(), "r"); if (!fp) continue; char l[256]; std::string sc = "all"; int cnt = 0; long t = 0;
                if (fgets(l, sizeof l, fp)) { char a[64] = {0}; long tt = 0; if (sscanf(l, "PMORPRESET 1 %63s %ld", a, &tt) >= 1) { sc = a; t = tt; } }
                while (fgets(l, sizeof l, fp)) cnt++;
                fclose(fp); s += (first ? "" : ","); first = false; s += "{\"name\":\"" + n + "\",\"scope\":\"" + esc_(sc) + "\",\"n\":" + std::to_string(cnt) + ",\"t\":" + std::to_string(t) + "}";
            }
        }
        return s + "]}";
    }
    std::string presetSave_(const std::string& n, const std::string& sc) {
        if (!nameOk_(n)) return "{\"err\":\"name\"}";
        if (sc != "all" && sc != "synth" && sc != "drums" && sc != "sampler" && sc != "seq" && sc != "fx") return "{\"err\":\"scope\"}";
        mkdir(d_.presetsDir.c_str(), 0755);
        const std::string path = presetPath_(n), tmp = path + ".tmp";
        std::string body; char b[64]; int cnt = 0;
        for (size_t i = 0; i < pmorSchemaCount(); i++) { const PmorParamDesc* p = pmorSchemaAt(i); if (!inScope_(sc, p->id)) continue; snprintf(b, sizeof b, "%u %.9g\n", (unsigned)p->id, (double)cur_(p->id, nullptr, nullptr)); body += b; cnt++; }
        FILE* f = fopen(tmp.c_str(), "w"); if (!f) return "{\"err\":\"io\"}";
        fprintf(f, "PMORPRESET 1 %s %ld\n", sc.c_str(), (long)time(nullptr)); bool ok = fwrite(body.data(), 1, body.size(), f) == body.size(); ok = (fflush(f) == 0) && ok; if (ok) fsync(fileno(f)); fclose(f);
        if (!ok) { unlink(tmp.c_str()); return "{\"err\":\"io\"}"; }
        struct stat st; if (stat(path.c_str(), &st) == 0) rename(path.c_str(), (path + ".bak").c_str());   // an overwrite keeps the previous file
        if (rename(tmp.c_str(), path.c_str()) != 0) return "{\"err\":\"io\"}";
        return "{\"ok\":1,\"name\":\"" + n + "\",\"n\":" + std::to_string(cnt) + "}";
    }
    std::string presetLoad_(const std::string& n, uint16_t cid) {
        if (!nameOk_(n)) return "{\"err\":\"name\"}";
        FILE* f = fopen(presetPath_(n).c_str(), "r"); if (!f) return "{\"err\":\"missing\"}";
        char l[256]; char sc[64] = {0}; long t; if (!fgets(l, sizeof l, f) || sscanf(l, "PMORPRESET 1 %63s %ld", sc, &t) < 1) { fclose(f); return "{\"err\":\"format\"}"; }
        std::vector<std::pair<uint16_t, float>> v; unsigned id; double val; bool bad = false;
        while (fgets(l, sizeof l, f)) { if (sscanf(l, "%u %lf", &id, &val) == 2 && id < 65536 && pmorSchemaFind((uint16_t)id)) v.push_back({(uint16_t)id, (float)val}); else bad = true; }
        fclose(f); if (bad && v.empty()) return "{\"err\":\"format\"}";
        { SrcScope sc2(PS_PRESET, cid); for (auto& pr : v) if (inScope_(sc, pr.first)) d_.core->queue(pmorhc::HE_PARAM, pr.first, clamp_(pr.first, pr.second)); }
        return "{\"ok\":1,\"name\":\"" + n + "\",\"applied\":" + std::to_string(v.size()) + "}";
    }
    std::string samplesJson_() {
        std::string s = "{\"ok\":1,\"dir\":\"" + esc_(d_.samplesDir) + "\",\"slots\":[";
        for (int i = 0; i < SMP_SLOTS; i++) { s += (i ? "," : ""); s += std::to_string(smp.len[i]); }
        s += "],\"files\":["; bool first = true;
        if (DIR* D = opendir(d_.samplesDir.c_str())) {
            std::vector<std::string> names; while (dirent* e = readdir(D)) { std::string f = e->d_name; if (f.size() > 4 && f.substr(f.size() - 4) == ".aud") names.push_back(f); }
            closedir(D); std::sort(names.begin(), names.end());
            for (auto& n : names) { struct stat st; long len = 0; if (stat((d_.samplesDir + "/" + n).c_str(), &st) == 0) len = (long)st.st_size / 2; s += (first ? "" : ","); first = false; s += "[\"" + esc_(n) + "\"," + std::to_string(len) + "]"; }
        }
        return s + "]}";
    }

    // ---- commands -----------------------------------------------------------------------------------------------------------------------------------------
    static std::vector<std::string> split_(const std::string& l) { std::vector<std::string> v; size_t i = 0; while (i < l.size()) { while (i < l.size() && (l[i] == ' ' || l[i] == '\t' || l[i] == '\r')) i++; size_t j = i; while (j < l.size() && l[j] != ' ' && l[j] != '\t' && l[j] != '\r') j++; if (j > i) v.push_back(l.substr(i, j - i)); i = j; } return v; }
    static bool toD_(const std::string& s, double& v) { char* e; v = strtod(s.c_str(), &e); return e != s.c_str() && *e == 0 && v == v; }
    static bool toI_(const std::string& s, long& v) { char* e; v = strtol(s.c_str(), &e, 10); return e != s.c_str() && *e == 0; }

    void send_(Conn& c, const std::string& tag, const std::string& json) { c.out += "R " + tag + " " + json + "\n"; }

    std::string handle_(Conn& c, const std::vector<std::string>& a, const std::string& tag) {
        const std::string& cmd = a[1]; const double now = now_(); cmds++;
        auto rate = [&](Bucket& b, double rt, double cap) { if (b.cap == 0) { b.cap = cap; b.rate = rt; } if (!b.take(now)) { rateRefused++; return false; } return true; };
        long i1 = 0, i2 = 0; double d1 = 0, d2 = 0;
        if (cmd == "set") {
            if (a.size() < 4 || !toI_(a[2], i1) || !toD_(a[3], d1) || i1 < 0 || i1 > 65535) return "{\"err\":\"arg\"}";
            if (c.bSet.cap == 0) { c.bSet.cap = setBurst; c.bSet.rate = setRate; } if (!c.bSet.take(now)) { rateRefused++; return "{\"err\":\"rate\"}"; }
            const uint16_t id = (uint16_t)i1; const PmorParamDesc* p = pmorSchemaFind(id); if (!p) return "{\"err\":\"unknown\"}";
            if ((id >> 10) == PD_FX && (id & 1023) < 128) return "{\"err\":\"engage\"}";                            // FX engage is not a value (use fx)
            long cid = 0; if (a.size() > 4) toI_(a[4], cid); if (cid < 0 || cid > 65535) cid = 0;
            const float v = clamp_(id, (float)d1);
            if (id == EngineCore::ID_BPM && d_.core->dropBpmParam) return "{\"err\":\"tempo-owned\"}";               // Demiurge owns the tempo
            { SrcScope sc(PS_WEB, (uint16_t)cid); d_.core->queue(pmorhc::HE_PARAM, id, v); }
            if (d_.toPmor) d_.toPmor(id, v);
            return "{\"ok\":1,\"v\":" + num_(v) + "}";
        }
        if (cmd == "fx" || cmd == "macro" || cmd == "fsr") {
            if (!rate(c.bFx, 400, 100)) return "{\"err\":\"rate\"}";
            if (cmd == "fx") {
                if (a.size() < 4 || !toI_(a[2], i1) || !toI_(a[3], i2) || i1 < 0 || i1 > 127) return "{\"err\":\"arg\"}";
                const bool on = i2 != 0; d_.router->webFx((int)i1, on);
                if (on) { holds_[(int)i1] = { c.id, now + 120.0 }; } else holds_.erase((int)i1);
                return "{\"ok\":1}";
            }
            if (cmd == "macro") { if (a.size() < 3 || !toI_(a[2], i1) || a.size() < 4 || !toI_(a[3], i2) || i1 < 0 || i1 > 3) return "{\"err\":\"arg\"}"; d_.router->webMacro((int)i1, (int)i2); return "{\"ok\":1}"; }
            if (a.size() < 3 || !toI_(a[2], i1)) return "{\"err\":\"arg\"}"; d_.router->webFsr((int)i1); return "{\"ok\":1}";
        }
        if (cmd == "audition") {
            if (!rate(c.bAud, 20, 10)) return "{\"err\":\"rate\"}";
            if (a.size() < 5 || !toI_(a[3], i1) || !toD_(a[4], d1)) return "{\"err\":\"arg\"}";
            const float vel = (float)std::min(1.0, std::max(0.0, d1 > 1.0 ? d1 / 127.0 : d1)); SrcScope sc(PS_WEB);
            if (a[2] == "drum" && i1 >= 0 && i1 < 16) { d_.core->queue(pmorhc::HE_DRUM, (uint16_t)i1, vel); return "{\"ok\":1}"; }
            if (a[2] == "smp" && i1 >= 0 && i1 < 16) { d_.core->queue(pmorhc::HE_SMP, (uint16_t)i1, vel); return "{\"ok\":1}"; }
            if (a[2] == "synth" && i1 >= 0 && i1 < 128) {
                double ms = 400; if (a.size() > 5 && toD_(a[5], d2)) ms = d2; ms = std::min(3000.0, std::max(30.0, ms));
                d_.core->queue(pmorhc::HE_SYN_ON, (uint16_t)i1, vel); offs_.push_back({ now + ms / 1000.0, (uint16_t)i1 }); return "{\"ok\":1}";
            }
            return "{\"err\":\"arg\"}";
        }
        if (!rate(c.bOth, 50, 20)) return "{\"err\":\"rate\"}";
        if (cmd == "hello") return "{\"ok\":1,\"proto\":1,\"engine\":\"pmor-engine\",\"count\":" + std::to_string(pmorSchemaCount()) + ",\"rate\":48000,\"to_pmor\":" + (d_.toPmor ? "1" : "0") + ",\"cid\":" + std::to_string(c.id) + "}";
        if (cmd == "schema") return schemaJson_();
        if (cmd == "values") return valuesJson_();
        if (cmd == "status") return statusJson_(false);
        if (cmd == "fxstate") return fxJson_(false);
        if (cmd == "presets") return presetsJson_();
        if (cmd == "preset_save") { if (a.size() < 4) return "{\"err\":\"arg\"}"; return presetSave_(a[2], a[3]); }
        if (cmd == "preset_load") { if (a.size() < 3) return "{\"err\":\"arg\"}"; long cid = 0; if (a.size() > 3) toI_(a[3], cid); return presetLoad_(a[2], (uint16_t)cid); }
        if (cmd == "samples") return samplesJson_();
        if (cmd == "load_sample") {
            if (a.size() < 4 || !toI_(a[2], i1) || i1 < 0 || i1 >= SMP_SLOTS) return "{\"err\":\"arg\"}";
            const std::string& f = a[3]; if (f.find('/') != std::string::npos || f.find("..") != std::string::npos || f.size() < 5 || f.substr(f.size() - 4) != ".aud") return "{\"err\":\"name\"}";
            const pmorslot::Result r = d_.core->slots.post((int)i1, d_.samplesDir + "/" + f);
            return r == pmorslot::OK ? "{\"ok\":1}" : "{\"err\":\"load\",\"code\":" + std::to_string((int)r) + "}";
        }
        if (cmd == "sub") { c.sub = true; return "{\"ok\":1}"; }
        if (cmd == "unsub") { c.sub = false; return "{\"ok\":1}"; }
        return "{\"err\":\"unknown-cmd\"}";
    }

    void feed_(Conn& c) {
        size_t nl;
        while ((nl = c.in.find('\n')) != std::string::npos) {
            std::string line = c.in.substr(0, nl); c.in.erase(0, nl + 1);
            auto a = split_(line); if (a.size() < 2) { if (!a.empty()) c.out += "R " + a[0] + " {\"err\":\"arg\"}\n"; continue; }
            send_(c, a[0], handle_(c, a, a[0]));
        }
        if (c.in.size() > 4096) { c.in.clear(); c.out += "R - {\"err\":\"line-too-long\"}\n"; }
    }

    void broadcast_(const std::string& ev) { for (auto& c : cs_) if (c.sub) c.out += "E " + ev + "\n"; }

    void tick_() {
        const double now = now_();
        for (auto it = offs_.begin(); it != offs_.end();) { if (now >= it->due) { SrcScope sc(PS_WEB); d_.core->queue(pmorhc::HE_SYN_OFF, it->note, 0.f); it = offs_.erase(it); } else ++it; }
        for (auto it = holds_.begin(); it != holds_.end();) { if (now >= it->second.due) { d_.router->webFx(it->first, false); it = holds_.erase(it); } else ++it; }       // lease: a vanished browser never leaves an FX stuck
        bool any = false; for (auto& c : cs_) if (c.sub) any = true; if (!any) { std::vector<uint16_t> drop; d_.core->drainChanges(drop); return; }
        std::vector<uint16_t> ch; const bool ok = d_.core->drainChanges(ch);
        if (!ok) broadcast_("{\"e\":\"resync\"}");
        else if (!ch.empty()) {
            std::string s = "{\"e\":\"p\",\"c\":["; bool f = true;
            for (uint16_t id : ch) { uint8_t src; uint16_t cid; float v = cur_(id, &src, &cid); s += (f ? "[" : ",["); f = false; s += std::to_string(id) + "," + num_(v) + "," + std::to_string(src) + "," + std::to_string(cid) + "]"; }
            broadcast_(s + "]}");
        }
        { std::string f = fxJson_(true); if (f != lastFx_) { lastFx_ = f; broadcast_(f); } }
        { std::string s = statusJson_(true); if (s != lastSt_) { lastSt_ = s; broadcast_(s); } }
        { const float l = d_.core->peakL.exchange(0.f), r = d_.core->peakR.exchange(0.f);        // quantised so a steady level (or silence) sends nothing
          const int ql = (int)(l * 100.f + 0.5f), qr = (int)(r * 100.f + 0.5f); if (ql != lastL_ || qr != lastR_) { lastL_ = ql; lastR_ = qr; broadcast_("{\"e\":\"m\",\"l\":" + num_(ql / 100.0) + ",\"r\":" + num_(qr / 100.0) + "}"); } }
        { std::string dh, sh; for (int i = 0; i < 16; i++) { uint32_t n = d_.core->drumHits_[i].load(std::memory_order_relaxed); if (n != lastD_[i]) { lastD_[i] = n; dh += (dh.empty() ? "" : ","); dh += std::to_string(i); }
                                  uint32_t m = d_.core->smpHits_[i].load(std::memory_order_relaxed); if (m != lastS_[i]) { lastS_[i] = m; sh += (sh.empty() ? "" : ","); sh += std::to_string(i); } }
          if (!dh.empty() || !sh.empty()) broadcast_("{\"e\":\"h\",\"d\":[" + dh + "],\"s\":[" + sh + "]}"); }
    }

    void dropConn_(size_t i) {
        for (auto it = holds_.begin(); it != holds_.end();) { if (it->second.conn == cs_[i].id) { d_.router->webFx(it->first, false); it = holds_.erase(it); } else ++it; }   // its momentary holds end with it
        ::close(cs_[i].fd); cs_.erase(cs_.begin() + (long)i);
    }

    void loop_() {
        double nextTick = now_();
        while (run_) {
            std::vector<pollfd> p; p.push_back({ lfd_, POLLIN, 0 });
            for (auto& c : cs_) p.push_back({ c.fd, (short)(POLLIN | (c.out.empty() ? 0 : POLLOUT)), 0 });
            const double now = now_(); int wait = (int)std::max(0.0, (nextTick - now) * 1000.0); if (wait > 50) wait = 50;
            ::poll(p.data(), p.size(), wait);
            if (p[0].revents & POLLIN) { for (;;) { int fd = accept4(lfd_, nullptr, nullptr, SOCK_NONBLOCK | SOCK_CLOEXEC); if (fd < 0) break; int one = 1; setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one); Conn c; c.fd = fd; c.id = ++nextId_; cs_.push_back(c); p.push_back({ fd, POLLIN, 0 }); } }
            for (size_t i = cs_.size(); i-- > 0;) {
                if (i + 1 >= p.size()) continue; const short re = p[i + 1].revents; bool dead = false;
                if (re & POLLIN) { char b[8192]; for (;;) { ssize_t n = ::read(cs_[i].fd, b, sizeof b); if (n > 0) { cs_[i].in.append(b, (size_t)n); continue; } if (n == 0) dead = true; else if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) dead = true; break; } feed_(cs_[i]); }
                if (re & (POLLERR | POLLHUP | POLLNVAL)) dead = true;
                if (!dead && !cs_[i].out.empty()) {
                    ssize_t n = ::send(cs_[i].fd, cs_[i].out.data(), cs_[i].out.size(), MSG_NOSIGNAL);
                    if (n > 0) cs_[i].out.erase(0, (size_t)n); else if (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) dead = true;
                    if (cs_[i].out.size() > (8u << 20)) dead = true;                                  // a client that never reads is dropped, never buffered forever
                }
                if (dead) dropConn_(i);
            }
            if (now_() >= nextTick) { nextTick = now_() + d_.tickMs / 1000.0; tick_(); for (auto& c : cs_) if (!c.out.empty()) { ssize_t n = ::send(c.fd, c.out.data(), c.out.size(), MSG_NOSIGNAL | MSG_DONTWAIT); if (n > 0) c.out.erase(0, (size_t)n); } }
        }
    }

    Deps d_; int lfd_ = -1, port_ = 0, nextId_ = 0; std::atomic<bool> run_ {false}; std::thread th_;
    std::vector<Conn> cs_; std::vector<Pending> offs_;
    struct Hold { int conn; double due; }; std::map<int, Hold> holds_;
    std::string lastFx_, lastSt_; int lastL_ = -1, lastR_ = -1; uint32_t lastD_[16] = {0}, lastS_[16] = {0};
};

}  // namespace neptr

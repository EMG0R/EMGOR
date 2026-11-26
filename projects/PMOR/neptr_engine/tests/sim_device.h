// sim_device.h -- the simulated PMOR used by the vendored test_hostclient (namespace sim, verbatim lines 29-99 of vendor/tests/test_hostclient.cpp)
// re-hosted behind a pty by pmor_sim_pty.cpp. Engines + proto core are the repo's own pmor_core.
#pragma once
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <string>
#include <vector>
#include <set>
#include "proto.h"
#include "proto_util.h"
#include "params.h"
#include "param.h"
#include "shared_state.h"
#include "clock.h"
#include "sequencer.h"
#include "scale.h"
#include "synth.h"
#include "drums.h"
#include "sampler.h"
#include "fx.h"
#include "output.h"
#include "metro.h"
namespace sim {
static uint32_t now = 1000, epoch = 1; static uint8_t slot = 3;
static std::string toHost;
static std::vector<int16_t> pool[64][16];
static size_t tx(const uint8_t* d, size_t n) { toHost.append((const char*)d, n); return n; }
static size_t txSpace() { return 1u << 20; }
static bool idle() { return true; }
static uint32_t nowMs() { return now; }
static uint8_t patchSlot() { return slot; }
static uint32_t patchEpoch() { return epoch; }
static void changed() {}
static bool follow() { return false; }
static int policy = 0, busTicks = 0; static const char* roleField = ""; static bool joinClock = true; static std::vector<int> joinsSeen;
static int joinBegin(uint16_t spp) { joinsSeen.push_back(spp); return joinClock ? 0 : -1; }
static int joinPoll(int32_t* late) { *late = 4145; return 1; } static std::set<std::string> cmdsSent;
static bool pooled = false; static int storeState = 2, storePolls = 0, storeRetries = 0, poolErrors = 0;
static std::vector<std::pair<int, int>> assigned;
static void status(char* b, size_t n) {
    if (storeState == 1 && ++storePolls >= 2) storeState = 2;          // a retried storage job settles after two polls
    snprintf(b, n, "cm=0/%d rx=%d/0/0/0 clk=follow %srunning=0 bpm=%d store=%d/%d/0/0/0/0/%d pool=%d", policy, busTicks, roleField, (int)(clk.bpm + 0.5f), storeState, storeState == 1 ? 5 : 0, storeState == 3 ? 2 : 0, pooled ? 3 : 0);
}
static int scan(uint8_t) { return 1; }
static uint16_t poolIdOf(uint16_t id) { return id >= 1024 ? (uint16_t)(id - 1024) : id; }
static uint32_t plen(uint8_t p, uint8_t s) { return p == slot ? smp.len[s] : (uint32_t)pool[p][s].size(); }
static uint32_t pver(uint8_t p, uint8_t s) { return 0x1000u + p * 16 + s; }
static int32_t pread(uint16_t id0, uint32_t off, uint8_t* buf, uint32_t mx) {
    uint16_t id = poolIdOf(id0); uint8_t p = id / 16, s = id % 16; uint32_t total = plen(p, s) * 2; if (off >= total) return 0; uint32_t n = total - off; if (n > mx) n = mx;
    for (uint32_t i = 0; i < n; i += 2) { int16_t v = p == slot ? (int16_t)(smp_buf[s][(off + i) / 2] * 32767.f) : pool[p][s][(off + i) / 2]; buf[i] = (uint8_t)v; buf[i + 1] = (uint8_t)((uint16_t)v >> 8); }
    return (int32_t)n;
}
static int assign(uint8_t slot, uint16_t id) { assigned.push_back({slot, id}); return 0; }
static int del(uint8_t s) { samplerDelete(s); return 0; }
static int clr() { return 0; }

// new-layout hooks: global pool ids 1024+ (alias of patch*16+slot), PRESETS/<engine>.TXT through file_read 'R', STORE_RETRY
static int mancount() { if (!pooled) return 0; int n = 0; for (int p = 0; p < 64; p++) for (int q = 0; q < 16; q++) if (plen((uint8_t)p, (uint8_t)q)) n++; return n; }
static bool manat(int i, uint16_t* id, uint32_t* len, uint32_t* rate, uint8_t* ch, uint32_t* ver, char* name) {
    int n = 0; for (int p = 0; p < 64; p++) for (int q = 0; q < 16; q++) if (plen((uint8_t)p, (uint8_t)q)) { if (n++ == i) {
        *id = (uint16_t)(1024 + p * 16 + q); *len = plen((uint8_t)p, (uint8_t)q); *rate = 48000; *ch = 1; *ver = 0xC0DE0000u + (uint32_t)(p * 16 + q); snprintf(name, 16, "S%u", (unsigned)*id); return true; } }
    return false;
}
static uint32_t slen(uint16_t id) { return plen((uint8_t)(poolIdOf(id) / 16), (uint8_t)(poolIdOf(id) % 16)); }
static uint16_t alias(uint16_t old) { return pooled ? (uint16_t)(1024 + old) : 0; }
static int storeRetry() { storeRetries++; storeState = 1; storePolls = 0; return 0; }
static std::string hexOf(const void* p, size_t n) { static const char* H = "0123456789ABCDEF"; std::string o; for (size_t i = 0; i < n; i++) { uint8_t b = ((const uint8_t*)p)[i]; o += H[b >> 4]; o += H[b & 15]; } return o; }
static std::string presetText(int e) {
    std::string t = "PMORPRESET 2\nengine " + std::to_string(e) + "\n";
    if (e >= 4) { SynPreset f; synFactoryPreset((uint8_t)(e - 4), 1, f); SynPreset u = f; u.cutoff = 1234.f; u.resonance = 0.25f;
        t += "f 1 PLUCK " + hexOf(&f, sizeof f) + "\nu 5 MYSOUND " + hexOf(&u, sizeof u) + "\n"; }
    else { uint8_t du[20] = {0}; du[0] = 2; float k[4] = {0.1f, 0.2f, 0.3f, 0.4f}; memcpy(du + 4, k, sizeof k);
        t += "f 3 - 00\nu 0 MYDRUM " + hexOf(du, sizeof du) + "\n"; }
    return t + "end 0\n";
}
static int32_t fread_(char k, uint16_t slotn, uint32_t off, uint8_t* buf, uint32_t mx, uint32_t* total) {
    if (k != 'R' || slotn >= 12 || poolErrors) return -1;
    std::string t = presetText(slotn); *total = (uint32_t)t.size(); if (off >= t.size()) return 0;
    uint32_t n = (uint32_t)t.size() - off; if (n > mx) n = mx; memcpy(buf, t.data() + off, n); return (int32_t)n;
}
static void aud(char, uint8_t, uint8_t) {}
static void clkmode(uint8_t) {}
static void legacy(const char*) {}
static void mode(ProtoMode) {}
static uint32_t seeded = 0; static void tempoSeed(uint32_t m) { seeded = m; }
static int savePresetOp(int, int, const char*, int) { return 0; }
static const ProtoOps ops = { tx, txSpace, idle, nowMs, "sim", patchSlot, patchEpoch, changed, follow, status, scan, plen, pver, pread, assign, del, clr, aud, clkmode, legacy, mode, fread_, nullptr, mancount, manat, slen, alias, storeRetry, nullptr, joinBegin, joinPoll, nullptr, nullptr, tempoSeed, savePresetOp };
static void boot() {
    memset(&g, 0, sizeof(g)); clockInit(120.f); seqInit(); scaleInit(); synthInit(); drumsInit(); samplerInit(); fxInit(); outputInit(); metroInit();
    pmorSchemaInit();
    for (int i = 0; i < 4000; i++) smp_buf[3][i] = 0.5f * sinf(i * 0.05f); smp.len[3] = 4000;
    for (int p : {0, 7}) for (int s : {0, 5}) { pool[p][s].resize(2500 + p * 10 + s); for (size_t i = 0; i < pool[p][s].size(); i++) pool[p][s][i] = (int16_t)(1000 * (int)((i * 7 + p + s) % 31) - 15000); }
    protoInit(&ops); protoConnected(true);
}
}

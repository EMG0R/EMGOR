// takefile.h -- recorded MIDI input for the offline render: a text "take" or a Standard MIDI File (type 0/1, PPQ division).
// Text take (one event per line, '#' comments):
//   seconds S                 render length (default: last event + 2 s)
//   <t> <status> <d1> [<d2>]  t = seconds ("1.25") or an exact sample index ("@60000"); numbers decimal or 0x..
//   <t> reseed <S28>          direct 28-bit reseed (same as CC110..113 sent in a row)
// Events apply at the top of the 64-frame block containing their sample: block = sample / 64.
// The seed CCs are ordinary ch4 CC110..113 events (PROTOCOL section 7), so a recorded PMOR take carries its own seed.
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <math.h>
#include <algorithm>
#include <string>
#include <vector>

namespace neptr {

struct TakeEv { uint64_t sample; int st, d1, d2; bool reseed; uint32_t seed; };
struct Take { std::vector<TakeEv> ev; double seconds = -1; };

inline bool parseTakeText(const char* path, Take& out, double sr, std::string& err) {
    FILE* f = fopen(path, "r"); if (!f) { err = std::string("cannot open ") + path; return false; }
    char line[256]; int ln = 0;
    while (fgets(line, sizeof line, f)) {
        ln++; char* h = strchr(line, '#'); if (h) *h = 0;
        char w[4][48] = {{0}}; int nw = sscanf(line, "%47s %47s %47s %47s", w[0], w[1], w[2], w[3]);
        if (nw <= 0) continue;
        if (!strcmp(w[0], "seconds")) { out.seconds = atof(w[1]); continue; }
        if (nw < 2) { err = "line " + std::to_string(ln) + ": too short"; fclose(f); return false; }
        TakeEv e{}; e.sample = w[0][0] == '@' ? (uint64_t)strtoull(w[0] + 1, 0, 0) : (uint64_t)llround(atof(w[0]) * sr);
        if (!strcmp(w[1], "reseed")) { e.reseed = true; e.seed = (uint32_t)strtoul(w[2], 0, 0) & 0x0FFFFFFFu; }
        else { e.st = (int)strtol(w[1], 0, 0); e.d1 = (int)strtol(w[2], 0, 0); e.d2 = nw > 3 ? (int)strtol(w[3], 0, 0) : 0; }
        out.ev.push_back(e);
    }
    fclose(f);
    std::stable_sort(out.ev.begin(), out.ev.end(), [](const TakeEv& a, const TakeEv& b) { return a.sample < b.sample; });
    return true;
}

inline bool parseTakeSmf(const char* path, Take& out, double sr, std::string& err) {
    FILE* f = fopen(path, "rb"); if (!f) { err = std::string("cannot open ") + path; return false; }
    std::vector<uint8_t> b; uint8_t tmp[4096]; size_t k; while ((k = fread(tmp, 1, sizeof tmp, f)) > 0) b.insert(b.end(), tmp, tmp + k); fclose(f);
    auto be32 = [&](size_t p) { return (uint32_t)b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]; };
    auto be16 = [&](size_t p) { return (uint32_t)(b[p] << 8 | b[p + 1]); };
    if (b.size() < 14 || memcmp(b.data(), "MThd", 4)) { err = "not a MIDI file"; return false; }
    const uint32_t hl = be32(4), ntrk = be16(10), div = be16(12); if (div & 0x8000) { err = "SMPTE division unsupported"; return false; }
    struct Raw { uint64_t tick; int st, d1, d2; };
    std::vector<Raw> raw; std::vector<std::pair<uint64_t, uint32_t>> tempi;     // (tick, us per quarter)
    size_t p = 8 + hl;
    for (uint32_t t = 0; t < ntrk && p + 8 <= b.size(); t++) {
        if (memcmp(&b[p], "MTrk", 4)) { err = "bad track chunk"; return false; }
        const size_t len = be32(p + 4), end = std::min(b.size(), p + 8 + len); size_t q = p + 8; uint64_t tick = 0; int run = 0;
        auto vlq = [&]() { uint32_t v = 0; while (q < end) { uint8_t c = b[q++]; v = (v << 7) | (c & 0x7F); if (!(c & 0x80)) break; } return v; };
        while (q < end) {
            tick += vlq(); if (q >= end) break; int st = b[q];
            if (st == 0xFF) { q++; int type = b[q++]; uint32_t l = vlq(); if (type == 0x51 && l == 3 && q + 3 <= end) tempi.push_back({tick, (uint32_t)(b[q] << 16 | b[q + 1] << 8 | b[q + 2])}); q += l; run = 0; continue; }
            if (st == 0xF0 || st == 0xF7) { q++; uint32_t l = vlq(); q += l; run = 0; continue; }
            if (st & 0x80) { run = st; q++; } else if (!run) { err = "running status without status"; return false; }
            const int n = ((run & 0xF0) == 0xC0 || (run & 0xF0) == 0xD0) ? 1 : 2;
            if (q + n > end) break;
            raw.push_back({tick, run, b[q], n == 2 ? b[q + 1] : 0}); q += n;
        }
        p += 8 + len;
    }
    std::stable_sort(tempi.begin(), tempi.end(), [](const std::pair<uint64_t, uint32_t>& a, const std::pair<uint64_t, uint32_t>& c) { return a.first < c.first; });
    std::stable_sort(raw.begin(), raw.end(), [](const Raw& a, const Raw& c) { return a.tick < c.tick; });
    // tick -> seconds through the tempo map
    for (const Raw& r : raw) {
        double sec = 0; uint64_t t0 = 0; uint32_t us = 500000;
        for (auto& tp : tempi) { if (tp.first >= r.tick) break; sec += (double)(tp.first - t0) * us / 1e6 / div; t0 = tp.first; us = tp.second; }
        sec += (double)(r.tick - t0) * us / 1e6 / div;
        TakeEv e{}; e.sample = (uint64_t)llround(sec * sr); e.st = r.st; e.d1 = r.d1; e.d2 = r.d2; out.ev.push_back(e);
    }
    return true;
}

inline bool loadTake(const char* path, Take& out, double sr, std::string& err) {
    size_t n = strlen(path);
    const bool smf = n > 4 && (!strcasecmp(path + n - 4, ".mid") || (n > 5 && !strcasecmp(path + n - 5, ".midi")));
    return smf ? parseTakeSmf(path, out, sr, err) : parseTakeText(path, out, sr, err);
}

}  // namespace neptr

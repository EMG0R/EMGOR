// offline.h -- JACK-less rendering: drive EngineCore block by block (64 frames at 48 kHz) and write a float32 stereo WAV (and/or raw interleaved f32).
// The WAV is fmt=3 (IEEE float) with a plain 44-byte header, so `tail -c +45` of the file is byte-identical to tests/golden-style .f32 renders.
#pragma once
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include "engine_core.h"
#include "takefile.h"

namespace neptr {

struct WavOut {
    FILE* f = nullptr; uint32_t frames = 0;
    bool open(const char* path) {
        f = fopen(path, "wb"); if (!f) return false;
        uint8_t h[44] = {0}; fwrite(h, 1, 44, f); return true;
    }
    void write(const float* il, size_t nframes) { fwrite(il, sizeof(float) * 2, nframes, f); frames += (uint32_t)nframes; }
    void close() {
        if (!f) return;
        auto w32 = [](uint8_t* p, uint32_t v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24); };
        uint8_t h[44]; memcpy(h, "RIFF", 4); w32(h + 4, 36 + frames * 8); memcpy(h + 8, "WAVEfmt ", 8); w32(h + 16, 16);
        h[20] = 3; h[21] = 0; h[22] = 2; h[23] = 0; w32(h + 24, 48000); w32(h + 28, 48000 * 8); h[32] = 8; h[33] = 0; h[34] = 32; h[35] = 0;
        memcpy(h + 36, "data", 4); w32(h + 40, frames * 8);
        fseek(f, 0, SEEK_SET); fwrite(h, 1, 44, f); fclose(f); f = nullptr;
    }
};

// Renders `seconds` (or, <0: last event + 2 s) of the take. Returns blocks rendered.
inline uint32_t renderTake(EngineCore& core, const Take& take, double seconds, WavOut* wav, FILE* raw) {
    uint64_t last = take.ev.empty() ? 0 : take.ev.back().sample;
    uint32_t nblocks = (uint32_t)((seconds >= 0 ? seconds * 48000.0 : (double)last + 2.0 * 48000.0) / BLOCK);
    if (nblocks > 48000u * 3600u / BLOCK) nblocks = 48000u * 3600u / BLOCK;     // safety cap: 1 h
    size_t i = 0; float L[BLOCK], R[BLOCK], il[2 * BLOCK];
    for (uint32_t b = 0; b < nblocks; b++) {
        while (i < take.ev.size() && take.ev[i].sample / BLOCK <= b) {
            const TakeEv& e = take.ev[i++];
            if (e.reseed) core.reseed(e.seed); else core.midi(e.st, e.d1, e.d2);
        }
        core.renderBlock(L, R, BLOCK);
        for (int k = 0; k < BLOCK; k++) { il[2 * k] = L[k]; il[2 * k + 1] = R[k]; }
        if (wav) wav->write(il, BLOCK);
        if (raw) fwrite(il, sizeof(float), 2 * BLOCK, raw);
    }
    return nblocks;
}

}  // namespace neptr

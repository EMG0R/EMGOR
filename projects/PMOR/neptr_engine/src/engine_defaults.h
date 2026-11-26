// engine_defaults.h -- pmor-engine's own default PARAM values for sounds neuralgrid plays (set through the normal HE_PARAM path, never by editing pmor_core).
// Applied by `run` AFTER the persisted state was restored and only for ids that no earlier source set (restored state, PMOR CDC sync, OSC): EMGOR's / PMOR's own values win.
// They are ordinary params from then on: snapshotted by EngineCore::paramSnapshot and persisted in pmor_engine_state.json like every other engine param.
// Never applied by the offline golden paths (render / scn): those stay bit-exact with pmor_core.
#pragma once
#include <stdint.h>
#include "engine_core.h"
#include "drum_super.h"

namespace neptr {

struct EngDefault { int pad; const char* name; float v; };   // pad = drum pad, name = SDEF_PARAMS name (drum_super.h)
// KICK A (neuralgrid ch9 note 44 = pad 8): "more chill" (EMGOR 2026-11-26): rounder, less click/transient, a bit lower, shorter boom, 2-3 dB quieter. Values: see FX_AUDIT.md (kick).
static const EngDefault ENG_DEFAULTS[] = {
    { 8, "TUNE",    0.90f },    // preset 0.9615 -> 0.90: -1.1 semitone (the whole voice incl. the sweep target)
    { 8, "OSTARTR", 2.2f  },    // pitch-sweep start ratio 3.0 -> 2.2: less beater chirp
    { 8, "OMS",     70.f  },    // sweep time 86.8 -> 70 ms
    { 8, "ATKMS",   4.f   },    // attack 0.4 -> 4 ms: softer onset, no hard edge
    { 8, "NLVL",    0.008f },   // noise (click) level 0.03 -> 0.008
    { 8, "OROUND",  0.5f  },    // oscillator A waveform 0 (sine) -> 0.5 rounded
    { 8, "SATIN",   2.2f  },    // saturator drive 3.0 -> 2.2: rounder, less edge
    { 8, "OT0",     1.6f  },    // boom decay 3.60 -> 1.6 s (tail to -40 dB: 3.0 s -> 1.3 s)
    { 8, "GAIN",    1.5f  },    // 1.52 -> 1.5 (level set by the measurement: RMS of the first 0.5 s -2.7 dB)
    { -1, nullptr, 0.f }
};

static inline uint16_t engDrumParamId(int pad, size_t k) { return pmorParamId((PmorDomain)(PD_DRUMSYN0 + pad / 4), (uint16_t)((pad % 4) * 256 + k)); }
static inline void applyEngineDefaults(EngineCore& c) {
    for (const EngDefault* d = ENG_DEFAULTS; d->name; d++) {
        for (size_t k = 0; k < SDEF_NPARAMS; k++) if (!strcmp(SDEF_PARAMS[k].name, d->name)) {
            const uint16_t id = engDrumParamId(d->pad, k);
            if (!c.paramIsSet(id)) c.queue(pmorhc::HE_PARAM, id, d->v);
            break;
        }
    }
}

}  // namespace neptr

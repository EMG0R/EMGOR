// post_fx.h -- engine-owned FX for neuralgrid's macros (ch15 CC112-115) and for the pad effects the notes-only core cannot play (stutter, HALF/DBL/STOP).
// Why it exists: pmor_core in notes-only mode (g_render_notes_only, the only mode that makes sense when neuralgrid is the sequencer) never runs the retrigger scheduler
// (fx.cpp fxRetrigTick returns early) and the HALF/DBL/STOP "shadow clock" only remaps SEQUENCER steps, so ST4..ST32/BZZ/HALF/DBL/STOP were bit-identical to dry.
// Everything here is audio-thread only, allocation free, and PARALLEL: out = dry + sum_k w_k * (wet_k - dry). With every w_k == 0 the output is the input, bit for bit.
//   w_k are linear-slewed per SAMPLE (10 ms full travel, both directions), so a CC sweep never zippers and the last 64 -> 0 step lands on exactly 0.0 (no residue).
//   macro k (value v, d = distance from 64 scaled to 0..1 at both ends):
//     112 stutter    d = wet of an audio stutter (last N steps captured at engage, looped); v<64 repeats slower (4/2 steps), v>64 faster (1/0.5 step), the length steps with d, the wet fades
//     113 slow/chorus v<64: wet of a half-speed tape shifter (progressive slow-down), v>64: wet of a stereo chorus
//     114 crush/dist  v<64: wet of a bit/rate crusher, v>64: wet of a tanh distortion
//     115 speed       continuous rate 2^((v-64)/64) in [0.5, 2] (passes 2/3 and 3/2 with a +-0.03 detent), wet = d (crossfade from 64)
//   pad effects (EX_PAD, momentary): stutter ST4/ST8/ST16/ST32/BZZ (mul 4/2/1/0.5/0.5), HALF (rate 0.5), DBL (2), STOP (0.06), LOOP (last 16*(0.25+0.75*FSR) steps looped): wet 1 while held, 0 on release.
#pragma once
#include <stdint.h>
#include <string.h>
#include <math.h>
#include "config.h"
#include "fx_internal.h"

namespace neptr {

struct LinSlew {
    float v = 0.f, t = 0.f, inc = 1.f / (0.010f * SR);
    inline float step() { if (v < t) { v += inc; if (v > t) v = t; } else if (v > t) { v -= inc; if (v < t) v = t; } return v; }
    inline bool idle() const { return v == 0.f && t == 0.f; }
};

class PostFx {
public:
    static constexpr uint32_t RING = 1u << 17, RMASK = RING - 1, LOOPMAX = 110000u, SHW = 4096u;
    enum Pad { P_ST4 = 0, P_ST8, P_ST16, P_ST32, P_BZZ, P_HALF, P_DBL, P_STOP, P_LOOP, P_N };

    PostFx() { reset(); }
    void reset() {
        memset(rl_, 0, sizeof rl_); memset(rr_, 0, sizeof rr_); w_ = 0;
        for (int k = 0; k < 4; k++) mv_[k] = 64.f; for (int p = 0; p < P_N; p++) pad_[p] = false;
        wSt_ = wSpA_ = wSpB_ = wCh_ = wCr_ = wDi_ = LinSlew(); latched_ = false; lpos_ = 0; llen_ = 0; lmul_ = 0.f;
        rateA_ = rateB_ = 1.f; tgtA_ = tgtB_ = 1.f; shA_ = Shifter(); shB_ = Shifter(); shB_.d = (float)SHW * 0.25f; chPh_ = 0.f; holdN_ = 0; holdL_ = holdR_ = 0.f; retarget_();
    }
    void macro(int k, float v) { if (k >= 0 && k < 4) { mv_[k] = v; retarget_(); } }
    // LOOP (slot 15, FX id 95): pmor_core's E6_LOOP writes then reads the same ring slot (a pass-through by construction, fx_v2.cpp), so the engine owns it:
    // the last bar is captured at the press and looped while held. Length = 16 steps * (0.25 + 0.75 * FSR) like the core's intended law, FSR = the engine's current
    // FSR target (the router floors it at 0.6 while LOOP is held; neuralgrid's CC64 wins when higher). Fixed at the press so a moving FSR does not restart the loop.
    void setFsr(float f) { fsr_ = f < 0.f ? 0.f : f > 1.f ? 1.f : f; }
    void pad(int code, bool on) {
        if (code < 0 || code >= P_N) return;
        if (code == P_LOOP && on && !pad_[P_LOOP]) loopMul_ = 16.f * (0.25f + 0.75f * fsr_);
        pad_[code] = on; retarget_();
    }
    bool idle() const { return wSt_.idle() && wSpA_.idle() && wSpB_.idle() && wCh_.idle() && wCr_.idle() && wDi_.idle(); }
    float wetNow(int which) const { return which == 0 ? wSt_.v : which == 1 ? wSpA_.v : which == 2 ? wSpB_.v : which == 3 ? wCh_.v : which == 4 ? wCr_.v : wDi_.v; }

    // in place on the finished engine block. stepSamples = clk.step_samples (the stutter grid).
    void process(float* L, float* R, size_t n, float stepSamples) {
        const bool stOn = wSt_.t > 0.f || wSt_.v > 0.f;
        if (stOn && (!latched_ || lmul_ != mulT_)) latch_(stepSamples, mulT_);
        if (!stOn) latched_ = false;
        const bool anyOther = !(wSpA_.idle() && wSpB_.idle() && wCh_.idle() && wCr_.idle() && wDi_.idle());
        for (size_t i = 0; i < n; i++) {
            const float dl = L[i], dr = R[i];
            rl_[w_ & RMASK] = dl; rr_[w_ & RMASK] = dr;
            float ol = dl, or_ = dr;
            if (stOn || wSt_.v > 0.f) {
                const float w = wSt_.step();
                if (w > 0.f && latched_) {
                    const float g = edge_(lpos_, llen_);
                    ol += w * (ll_[lpos_] * g - dl); or_ += w * (lr_[lpos_] * g - dr);
                    if (++lpos_ >= llen_) lpos_ = 0;
                }
            }
            if (anyOther) {
                const float wa = wSpA_.step(), wb = wSpB_.step(), wc = wCh_.step(), wk = wCr_.step(), wd = wDi_.step();
                if (wa > 0.f) { rateA_ += (tgtA_ - rateA_) * 0.0007f; float sl, sr; shA_.run(rl_, rr_, w_, rateA_, sl, sr); ol += wa * (sl - dl); or_ += wa * (sr - dr); }
                if (wb > 0.f) { rateB_ += (tgtB_ - rateB_) * (tgtB_ < 0.2f ? 0.00015f : 0.0007f); float sl, sr; shB_.run(rl_, rr_, w_, rateB_, sl, sr); ol += wb * (sl - dl); or_ += wb * (sr - dr); }
                if (wc > 0.f) {
                    chPh_ += 1.f / SR; if (chPh_ > 1000.f) chPh_ -= 1000.f;
                    const float d1 = (0.012f + 0.004f * sinf(6.2831853f * 0.7f * chPh_)) * SR, d2 = (0.016f + 0.004f * sinf(6.2831853f * 0.9f * chPh_ + 1.6f)) * SR;
                    const float c1 = tap_(rl_, w_, d1), c2 = tap_(rr_, w_, d2);
                    ol += wc * (0.5f * dl + 0.7f * c1 - dl); or_ += wc * (0.5f * dr + 0.7f * c2 - dr);
                }
                if (wk > 0.f) {
                    if (holdN_ == 0) { holdL_ = fxDistSample(DIST_CRUSH, dl, 12.f); holdR_ = fxDistSample(DIST_CRUSH, dr, 12.f); }
                    holdN_ = (holdN_ + 1) % 3;
                    ol += wk * (holdL_ - dl); or_ += wk * (holdR_ - dr);
                }
                if (wd > 0.f) { ol += wd * (fxDistSample(DIST_TANH_ASYM, dl, 8.f) * 1.2f - dl); or_ += wd * (fxDistSample(DIST_TANH_ASYM, dr, 8.f) * 1.2f - dr); }
            }
            w_++; L[i] = ol; R[i] = or_;
        }
    }

private:
    struct Shifter {
        float d = 0.f;                      // tap 1 delay in samples [0, SHW); tap 2 = d + SHW/2 (mod SHW); Hann weights sum to 1
        inline void run(const float* rl, const float* rr, uint32_t w, float rate, float& ol, float& orr) {
            float d2 = d + SHW * 0.5f; if (d2 >= SHW) d2 -= SHW;
            const float g1 = 0.5f - 0.5f * cosf(6.2831853f * d / SHW), g2 = 1.f - g1;
            ol = g1 * tap_(rl, w, d) + g2 * tap_(rl, w, d2); orr = g1 * tap_(rr, w, d) + g2 * tap_(rr, w, d2);
            d += 1.f - rate; if (d >= SHW) d -= SHW; if (d < 0.f) d += SHW;
        }
    };
    static inline float tap_(const float* r, uint32_t w, float d) {
        const float p = (float)w - d; const float fl = floorf(p); const uint32_t i0 = (uint32_t)(int32_t)fl & RMASK, i1 = (i0 + 1) & RMASK; const float fr = p - fl;
        return r[i0] + (r[i1] - r[i0]) * fr;
    }
    static inline float edge_(uint32_t pos, uint32_t len) { const uint32_t e = pos < len - 1 - pos ? pos : len - 1 - pos; return e >= 96 ? 1.f : (float)e / 96.f; }
    void latch_(float stepSamples, float mul) {
        uint32_t len = (uint32_t)(stepSamples * mul); if (len < 512u) len = 512u; if (len > LOOPMAX) len = LOOPMAX;
        for (uint32_t i = 0; i < len; i++) { const uint32_t p = (w_ - len + i) & RMASK; ll_[i] = rl_[p]; lr_[i] = rr_[p]; }   // the last `len` samples, oldest first
        llen_ = len; lpos_ = 0; latched_ = true; lmul_ = mul;
    }
    static float dep_(float v) { return v >= 64.f ? (v - 64.f) / 63.f : (64.f - v) / 64.f; }
    void retarget_() {
        const float d0 = dep_(mv_[0]), d1 = dep_(mv_[1]), d2 = dep_(mv_[2]), d3 = dep_(mv_[3]);
        float st = mv_[0] == 64.f ? 0.f : d0, mul = mv_[0] < 64.f ? (d0 < 0.5f ? 4.f : 2.f) : (d0 < 0.5f ? 1.f : 0.5f);
        static const float PM[5] = {4.f, 2.f, 1.f, 0.5f, 0.5f};
        for (int p = 0; p < 5; p++) if (pad_[p]) { st = 1.f; mul = PM[p]; }
        if (pad_[P_LOOP]) { st = 1.f; mul = loopMul_; }
        wSt_.t = st; mulT_ = mul;
        float rb = 0.5f, wb = mv_[1] < 64.f ? d1 : 0.f;
        if (pad_[P_HALF]) { wb = 1.f; rb = 0.5f; } else if (pad_[P_DBL]) { wb = 1.f; rb = 2.f; } else if (pad_[P_STOP]) { wb = 1.f; rb = 0.06f; }
        wSpB_.t = wb; tgtB_ = rb;
        wCh_.t = mv_[1] > 64.f ? d1 : 0.f;
        wCr_.t = mv_[2] < 64.f ? d2 : 0.f; wDi_.t = mv_[2] > 64.f ? d2 : 0.f;
        float r = exp2f((mv_[3] - 64.f) / 64.f); if (r < 0.5f) r = 0.5f; if (r > 2.f) r = 2.f;
        static const float TR[2] = {2.f / 3.f, 1.5f}; for (int k = 0; k < 2; k++) if (fabsf(r - TR[k]) < 0.03f) r = TR[k];
        tgtA_ = r; wSpA_.t = mv_[3] == 64.f ? 0.f : d3;
    }
    float rl_[RING], rr_[RING]; uint32_t w_ = 0;
    float ll_[LOOPMAX], lr_[LOOPMAX]; uint32_t lpos_ = 0, llen_ = 0; bool latched_ = false; float lmul_ = 0.f, mulT_ = 1.f;
    float mv_[4]; bool pad_[P_N]; float fsr_ = 0.f, loopMul_ = 11.2f;
    LinSlew wSt_, wSpA_, wSpB_, wCh_, wCr_, wDi_;
    float rateA_ = 1.f, rateB_ = 1.f, tgtA_ = 1.f, tgtB_ = 1.f; Shifter shA_, shB_;
    float chPh_ = 0.f, holdL_ = 0.f, holdR_ = 0.f; int holdN_ = 0;
};

}  // namespace neptr

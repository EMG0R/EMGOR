// clock_lock.h -- phase lock of pmor_core's 16th grid to Demiurge's MIDI clock (F8 count + SPP F2 + FA/FB/FC), taken from the demiurge_clock client only.
// This is a port of PMOR's own follower (usb/clock_engine.c handle_realtime / follower_phase_correct: measured on hardware ferr mean 312 us, p99 1020 us),
// with the USB/IRQ plumbing removed. Same estimators:
//   - tempo: elapsed time over the last <=24 ticks, median of 5 estimates (immune to bunched ticks)
//   - phase: ONE-WAY-DELAY estimator, the lower envelope of (stamp - k*period) over PH_WIN=48 ticks (a stamp is only ever LATE, never early)
//   - correction at every 16th tick (index % 6 == 0): error reduced into (-step/2, step/2], cold snap in one shot after (re)start/join/gap, then slew err/4
//   - FA/FB re-anchor the grid AT THE STAMP of the transport byte (clockReanchorStamped), FB continues at the SPP position (or where Stop left the grid)
//   - mid-run F2 repositions at the next tick; a join with no Start picks the nearest of the 6 ticks of a 16th from the grid's own phase
//   - tempo: Demiurge's ch16 CC120/121 wire (EX_BPM) outranks the F8 estimate while it is < 3 s old
// Time is the engine's sample domain (core sample index = output frame index). All calls come from ONE thread (the audio thread at the top of a block).
// It only calls pmor_core's follower surface: clockNextStepSample, clockStepSamplesQ32, clockPhaseNudge, clockReanchorStamped, clockSetBpm, pmorSetTransportRun.
#pragma once
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <algorithm>
#include "config.h"
#include "clock.h"
#include "render.h"

namespace neptr {

class ClockLock {
public:
    enum Kind : uint8_t { TICK = 0, START, CONT, STOP, SPP };
    float leadMs = 0.f;                       // grid is held this much EARLIER than the followed ticks (host output latency); conf clock_lead_ms
    bool  tempoFromClock = true;
    // statistics (like PMOR STATUS ferr_us)
    uint32_t snaps = 0, slews = 0, starts = 0, conts = 0, stops = 0, sppRepos = 0;
    bool running() const { return running_; }

    ClockLock() { resetAll(); }
    void resetAll() { resetPhase(); running_ = false; stopped_ = false; sppValid_ = false; stopPos_ = 0; wireAt_ = 0; wireSeen_ = false; haveLast_ = false; bpm_ = 0.f; ferrN_ = 0; }

    void wireTempo(uint32_t now) { wireAt_ = now; wireSeen_ = true; }    // an EX_BPM was applied (ch16 CC120/121)

    void feed(Kind k, uint32_t stamp, uint16_t spp = 0) {
        switch (k) {
            case START: starts++; anchor_(0u, stamp); running_ = true; stopped_ = false; sppValid_ = false; pmorSetTransportRun(true); break;
            case CONT:  conts++; { uint32_t pos = sppValid_ ? sppVal_ : stopPos_; anchor_(pos, stamp); } running_ = true; stopped_ = false; sppValid_ = false; pmorSetTransportRun(true); break;
            case STOP:  stops++; if (!stopped_) { stopPos_ = clk.gstep; } stopped_ = true; running_ = false; break;   // the grid keeps counting (FX timing); the router releases notes
            case SPP:   sppVal_ = spp; sppValid_ = true; if (running_ || !stopped_) sppNow_ = true; break;           // while running: applied at the next tick
            case TICK:  tick_(stamp); break;
        }
    }

    // lock-quality statistics: |phase error| at each correction in microseconds (mean / p99 / max over the last <=256)
    uint32_t ferr(uint32_t* meanUs, uint32_t* p99Us, uint32_t* maxUs) const {
        uint32_t n = ferrN_ < 256u ? ferrN_ : 256u; if (!n) { *meanUs = *p99Us = *maxUs = 0; return 0; }
        int32_t v[256]; uint64_t sum = 0; for (uint32_t i = 0; i < n; i++) { v[i] = ferr_[i]; sum += (uint32_t)v[i]; }
        std::sort(v, v + n); uint32_t i99 = (n * 99u) / 100u; if (i99 >= n) i99 = n - 1u;
        *meanUs = (uint32_t)(((sum / n) * 1000000ull) / SR); *p99Us = (uint32_t)(((uint64_t)v[i99] * 1000000ull) / SR); *maxUs = (uint32_t)(((uint64_t)v[n - 1] * 1000000ull) / SR); return n;
    }
    int32_t lastErr() const { return lastErr_; }

private:
    static constexpr uint32_t TPS = 6u;              // ticks per 16th
    static constexpr uint32_t PH_WIN = 48u;
    static constexpr int SLEW_SHIFT = 2;
    static constexpr uint32_t GAP = SR * 2u;         // 2 s of clock silence = freewheel gap
    bool running_ = false, stopped_ = false, sppValid_ = false, sppNow_ = false, wireSeen_ = false, haveLast_ = false;
    uint16_t sppVal_ = 0; uint32_t stopPos_ = 0, wireAt_ = 0, lastTick_ = 0;
    // per-lock-stint state
    uint32_t tickCount_ = 0; bool cold_ = true, realign_ = true;
    uint32_t tkRing_[25]; uint32_t tkN_ = 0; float bpmEst_[5]; uint32_t bpmN_ = 0; float bpm_ = 0.f;
    int32_t phX_[PH_WIN]; uint32_t phK_[PH_WIN], phKk_[PH_WIN]; uint32_t phN_ = 0; uint32_t phT0_ = 0, phKcur_ = 0; bool phHave_ = false, phOk_ = false; uint32_t phEst_ = 0;
    int32_t ferr_[256]; uint32_t ferrN_ = 0; int32_t lastErr_ = 0;

    void resetPhase() { tickCount_ = 0; cold_ = true; realign_ = true; tkN_ = 0; bpmN_ = 0; phN_ = 0; phHave_ = false; phOk_ = false; sppNow_ = false; }

    void anchor_(uint32_t pos16, uint32_t stamp) {
        clockReanchorStamped(pos16, stamp);
        tickCount_ = 0; phHave_ = false; phN_ = 0; phOk_ = false; cold_ = true; realign_ = false; sppNow_ = false; ferrN_ = 0;
    }

    bool wireFresh_(uint32_t now) const { return wireSeen_ && (int32_t)(now - wireAt_) < (int32_t)(SR * 3u); }

    void tick_(uint32_t now) {
        if (haveLast_ && (int32_t)(now - lastTick_) > (int32_t)GAP) { tkN_ = 0; bpmN_ = 0; phHave_ = false; phN_ = 0; phOk_ = false; cold_ = true; realign_ = true; }   // clock stalled: re-lock, tick count lost
        lastTick_ = now; haveLast_ = true;
        if (sppNow_ && sppValid_) {                                // SPP received while running: THIS tick is tick 0 of the new position
            clockReanchorStamped(sppVal_, now); sppRepos++; tickCount_ = 0; phHave_ = false; phN_ = 0; phOk_ = false; cold_ = true; realign_ = false; sppNow_ = false; sppValid_ = false;
        }
        uint32_t idx = tickCount_++;
        // tempo: elapsed over <=24 ticks, median of 5
        tkRing_[tkN_ % 25u] = now; tkN_++;
        if (tkN_ >= 3u) {
            uint32_t cnt = tkN_ < 25u ? tkN_ : 25u; uint32_t el = now - tkRing_[(tkN_ - cnt) % 25u];
            if (el > 0) {
                bpmEst_[bpmN_ % 5u] = (60.0f * (float)SR * (float)(cnt - 1u)) / (24.0f * (float)el); bpmN_++;
                float t[5]; uint32_t m = bpmN_ < 5u ? bpmN_ : 5u; for (uint32_t i = 0; i < m; i++) t[i] = bpmEst_[i]; std::sort(t, t + m);
                float est = t[m / 2]; if (est < 40.f) est = 40.f; if (est > 400.f) est = 400.f;
                bpm_ = est;
                if (tempoFromClock && !wireFresh_(now) && fabsf(est - clk.bpm) > 0.01f) clockSetBpm(est);
            }
        }
        const float useBpm = (tempoFromClock && !wireFresh_(now) && bpm_ > 0.f) ? bpm_ : clk.bpm;
        // one-way-delay phase estimator
        if (!phHave_) { phT0_ = now; phKcur_ = 0; phN_ = 0; phHave_ = true; }
        const double per = (60.0 * (double)SR) / (24.0 * (double)useBpm);
        { uint32_t i = phN_ % PH_WIN; phX_[i] = (int32_t)(now - phT0_); phKk_[i] = phKcur_; uint32_t kc = phKcur_; phN_++; phKcur_++;
          uint32_t cnt = phN_ < PH_WIN ? phN_ : PH_WIN, ref = (phN_ - cnt) % PH_WIN; double mn = 1e18;
          for (uint32_t j = 0; j < cnt; j++) { double xj = (double)(phX_[j] - phX_[ref]) - (double)(phKk_[j] - phKk_[ref]) * per; if (xj < mn) mn = xj; }
          phEst_ = phT0_ + (uint32_t)(int32_t)((double)phX_[ref] + (double)(kc - phKk_[ref]) * per + mn); phOk_ = cnt >= 12; }
        if (realign_ && phOk_) {                                   // join with no Start (or after a gap): which of the 6 ticks of a 16th is this? ask the grid's own phase
            realign_ = false; const uint32_t sp = (uint32_t)(clockStepSamplesQ32() >> 32);
            if (sp >= TPS && !clk.phase_reanchor_pending) {
                int32_t d = (int32_t)(clockNextStepSample() - phEst_) + lead_(); int32_t m = d % (int32_t)sp; if (m < 0) m += (int32_t)sp;
                uint32_t pos = (sp - (uint32_t)m) % sp; uint32_t j = (uint32_t)(((uint64_t)pos * TPS + sp / 2u) / sp) % TPS;
                tickCount_ = j + 1u; idx = j; cold_ = true;
            }
        }
        if ((idx % TPS) == 0 && !realign_) correct_(phOk_ ? phEst_ : now);
    }

    int32_t lead_() const { return (int32_t)(leadMs * ((float)SR / 1000.f) + (leadMs >= 0.f ? 0.5f : -0.5f)); }

    void correct_(uint32_t now) {
        const uint32_t sp = (uint32_t)(clockStepSamplesQ32() >> 32); if (sp == 0) return;
        if (clk.phase_reanchor_pending) return;                    // the grid is about to be re-anchored: measuring against the old grid would queue a nudge the re-anchor wipes
        int32_t diff = (int32_t)(clockNextStepSample() - now), si = (int32_t)sp;
        int32_t raw = diff - si + lead_(); int32_t err = raw % si; if (err > si / 2) err -= si; if (err <= -(si / 2)) err += si;
        lastErr_ = err; ferr_[ferrN_ & 255u] = err < 0 ? -err : err; ferrN_++;
        if (cold_) { clockPhaseNudge(-err); snaps++; cold_ = false; }
        else { int32_t c = err / (1 << SLEW_SHIFT); if (c != 0) { clockPhaseNudge(-c); slews++; } }
    }
};

}  // namespace neptr

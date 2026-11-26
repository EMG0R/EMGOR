// engine_core.h -- the render side of pmor-engine: pmor_core + control->audio hand-off.
// Same event model as max/pmor.core_tilde (max/pmor_hostctl.h, PROTOCOL section 7), minus the Max shell, minus the pmor_share ring:
// one instance, native 48 kHz, no resampler. Any callback size: the core renders in its native 64-frame blocks inside process().
//   producers (MIDI router, CDC thread, OSC, offline driver) -> queue()           (producer side: a tiny spin flag among producers only)
//   consumer (audio callback / offline loop)                 -> process()/renderBlock(): drains the queue, then pmorRenderBlock
// Real-time rules: the consumer side never allocates, never locks, never does IO, never blocks on a producer.
#pragma once
#include <stdint.h>
#include <string.h>
#include <atomic>
#include <math.h>
#include "config.h"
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
#include "params.h"
#include "render.h"
#include "pmor_hostctl.h"
#include "pmor_slotload.h"

namespace neptr {

// the events pmorhc defines (HE_*) plus engine-level ones
enum ExEv : uint8_t { EX_FSR = 32, EX_BPM, EX_START, EX_STOP, EX_RESEED };

// Anything that accepts events: the engine, or a recorder in tests.
struct EvSink {
    virtual bool ev(uint8_t t, uint16_t id, float v) = 0;
    virtual ~EvSink() {}
};

class EngineCore : public EvSink {
public:
    using Ev = pmorhc::Ev;
    static constexpr size_t PQ = 2048;

    pmorslot::Mailbox slots;            // sampler slot loads: decoded off-thread, copied in at the top of the next block
    bool silenceMetro = true;           // PMOR's record metronome never sounds through the engine. Scenario/golden mode turns it off.
    std::atomic<uint32_t> dropped {0};  // events lost to a full queue
    std::atomic<uint32_t> blocks {0};

    // same order as hw/boot.cpp and tests/scenario.cpp. notesOnly = generation happens ONLY on PMOR / neuralgrid; the engine plays the notes it is sent.
    void boot(bool notesOnly = true) {
        st_.reset();
        memset(&g, 0, sizeof(g));
        clockInit(120.f);
        seqInit(); scaleInit(); synthInit(); drumsInit(); samplerInit(); fxInit(); outputInit(); metroInit();
        g_render_notes_only = notesOnly;
        pmorSchemaInit();
        fill_ = BLOCK; fsrOwned_ = false; fsrTarget_ = fsrCur_ = 0.f;
    }

    bool ev(uint8_t t, uint16_t id, float v) override { return queue(t, id, v); }
    bool queue(uint8_t t, uint16_t id, float v) {            // any producer thread
        lock_();
        size_t w = pw_.load(std::memory_order_relaxed), r = pr_.load(std::memory_order_acquire);
        bool ok = ((w + 1) % PQ) != r;
        if (ok) { pq_[w] = { t, id, v }; pw_.store((w + 1) % PQ, std::memory_order_release); } else dropped++;
        unlock_(); return ok;
    }
    void reseed(uint32_t s28) { reseed_.store((int64_t)(s28 & 0x0FFFFFFFu), std::memory_order_release); }

    // Raw PMOR MIDI straight into the event queue (offline takes with a single source: no router, no per-source bookkeeping).
    void midi(int stt, int d1, int d2) {
        Ev e;
        if (pmorhc::decode(stt, d1, d2, e)) queue(e.t, e.id, e.v);
        else if ((stt & 0xF0) == 0xB0 && (stt & 0x0F) == 3 && d1 >= 110 && d1 <= 113) {
            seed_[d1 - 110] = (uint32_t)d2;
            if (d1 == 113) reseed(((seed_[0] << 21) | (seed_[1] << 14) | (seed_[2] << 7) | seed_[3]) & 0x0FFFFFFFu);
        }
    }

    // Audio callback: any frame count. Renders full 64-frame core blocks into a one-block stash and hands out exactly `nframes`.
    void process(float* l, float* r, size_t nframes) {
        size_t o = 0;
        while (o < nframes) {
            if (fill_ >= BLOCK) { renderBlock(sl_, sr_, BLOCK); fill_ = 0; }
            size_t k = BLOCK - fill_; if (k > nframes - o) k = nframes - o;
            memcpy(l + o, sl_ + fill_, k * sizeof(float)); memcpy(r + o, sr_ + fill_, k * sizeof(float));
            fill_ += k; o += k;
        }
    }

    // one core block (n <= BLOCK): reseed, slot mailbox, queued events, FSR slew, pmorRenderBlock
    void renderBlock(float* l, float* r, size_t n, const float* line = nullptr) {
        int64_t rs = reseed_.exchange(-1, std::memory_order_acq_rel);
        if (rs >= 0) pmorReseed((uint32_t)rs);
        slots.apply();
        size_t rd = pr_.load(std::memory_order_relaxed); const size_t w = pw_.load(std::memory_order_acquire);
        while (rd != w) { apply_(pq_[rd]); rd = (rd + 1) % PQ; }
        pr_.store(rd, std::memory_order_release);
        if (fsrOwned_) {                                       // crossfade: ~13 ms one-pole toward the engine-owned FSR amount, then hand it back at 0
            fsrCur_ += (fsrTarget_ - fsrCur_) * 0.15f;
            if (fabsf(fsrTarget_ - fsrCur_) < 0.002f) fsrCur_ = fsrTarget_;
            fx.ext_fsr = fsrCur_;
            if (fsrCur_ == 0.f && fsrTarget_ == 0.f) fsrOwned_ = false;
        }
        static const float zero[BLOCK] = {0};
        if (silenceMetro) metro.level = 0.f;
        pmorRenderBlock(line ? line : zero, l, r, n);
        blocks.fetch_add(1, std::memory_order_relaxed);
    }

private:
    void lock_()   { while (lk_.test_and_set(std::memory_order_acquire)) { } }
    void unlock_() { lk_.clear(std::memory_order_release); }
    void apply_(const Ev& e) {
        switch (e.t) {
            case EX_FSR:    fsrTarget_ = e.v < 0.f ? 0.f : e.v > 1.f ? 1.f : e.v; fsrOwned_ = true; break;
            case EX_BPM:    clockSetBpm(e.v); break;
            case EX_START:  clockReanchorNow(); pmorSetTransportRun(true); break;
            case EX_STOP:   break;                              // the engine's grid keeps counting; notes are released by the router
            case EX_RESEED: pmorReseed((uint32_t)e.v & 0x0FFFFFFFu); break;
            default:        pmorhc::apply(st_, e); break;
        }
    }
    Ev pq_[PQ];
    std::atomic<size_t> pw_ {0}, pr_ {0};
    std::atomic<int64_t> reseed_ {-1};
    std::atomic_flag lk_ = ATOMIC_FLAG_INIT;
    pmorhc::State st_;
    uint32_t seed_[4] {0, 0, 0, 0};
    float sl_[BLOCK], sr_[BLOCK]; size_t fill_ = BLOCK;
    bool fsrOwned_ = false; float fsrTarget_ = 0.f, fsrCur_ = 0.f;
};

}  // namespace neptr

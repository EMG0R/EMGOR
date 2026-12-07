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
#include <cmath>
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
#include <time.h>
#include <vector>
#include <utility>
#include "clock_lock.h"
#include "post_fx.h"
#include <functional>

namespace neptr {

// the events pmorhc defines (HE_*) plus engine-level ones
enum ExEv : uint8_t { EX_FSR = 32, EX_BPM, EX_START, EX_STOP, EX_RESEED, EX_PERFRESET, EX_MACRO, EX_PAD, EX_WARP };   // EX_MACRO: id = macro 0..3 (CC112-115), v = CC value 0..127 -> PostFx;  EX_PAD: id = PostFx::Pad code, v = 1 held / 0 released   // EX_PERFRESET: PMOR's ch6 perform state back to the boot defaults (PMOR left)

// Who wrote a param (last-writer bookkeeping for the control interface / web UI). Producers set the thread-local tag around their queue() calls (SrcScope);
// an untagged producer is PS_NONE. The cid is the web client id (echo suppression: a web client is not told about its own write).
enum ParamSrc : uint8_t { PS_NONE = 0, PS_PMOR, PS_NG, PS_WEB, PS_OSC, PS_STATE, PS_PRESET, PS_ENGINE, PS_N };
static thread_local uint8_t  g_tlsSrc = PS_NONE;
static thread_local uint16_t g_tlsCid = 0;
struct SrcScope {
    uint8_t ps; uint16_t pc;
    explicit SrcScope(uint8_t s, uint16_t cid = 0) : ps(g_tlsSrc), pc(g_tlsCid) { g_tlsSrc = s; g_tlsCid = cid; }
    ~SrcScope() { g_tlsSrc = ps; g_tlsCid = pc; }
};

// Anything that accepts events: the engine, or a recorder in tests.
struct EvSink {
    virtual bool ev(uint8_t t, uint16_t id, float v) = 0;
    virtual ~EvSink() {}
};

class EngineCore : public EvSink {
public:
    using Ev = pmorhc::Ev;
    static constexpr size_t PQ = 8192;

    pmorslot::Mailbox slots;            // sampler slot loads: decoded off-thread, copied in at the top of the next block
    bool silenceMetro = true;           // PMOR's record metronome never sounds through the engine. Scenario/golden mode turns it off.
    std::atomic<uint32_t> dropped {0};  // events lost to a full queue
    std::atomic<uint32_t> blocks {0};
    // REV gate (neuralgrid slot 26 / PMOR FX bank 1 pad 4 = FX id 4). pmor_core's REV replays the capture ring (last beat, up to the last 16th) and the ring only
    // fills while REV is NOT held, so REV pressed with a silent last beat renders pure silence (same on the PMOR hardware: tests/test_fxmidi, fx_v2.cpp).
    // With revGate on, such a press is passed dry instead (the HE_FX_ON for id 4 is not forwarded; the release is harmless). A REV with audio in the last beat is
    // untouched, bit-identical to the core. Default OFF so the golden/scenario paths stay bit-exact; `run` turns it on (conf rev_gate).
    bool  revGate = false;
    float revGateThresh = 1e-4f;                          // peak of the engine output counted as "something captured" (-80 dBFS)
    std::atomic<uint32_t> revGated {0};                   // presses passed dry

    // ---- clock phase lock (clock_lock.h). Off by default (offline/golden paths untouched); `run` turns it on (conf clock_lock).
    // The MIDI thread calls clockIn() with the wall-time of the seq event; it is converted to the engine sample domain via the (wall, output frame)
    // pair the audio callback publishes at every process() entry (seqlock), then handed to the audio thread through an SPSC ring drained at the top of each block.
    bool lockOn = false;
    ClockLock lock;
    // ---- OFF gate (2026-12-07, EMGOR: "if neuralgrid is not detected then digital pmor is just off"). The owner (PoolIn) sets gateOn from the MIDI thread; default ON so every offline /
    // golden path is untouched. Closing it: the callback keeps rendering for offTailSamples (the router has released every note/FX, so reverb/delay tails decay to silence instead of being
    // cut or frozen), then goes ASLEEP: output zeros, no DSP, no clock-lock work, only HE_PARAM events are still applied (the state file, the web UI and the PMOR CDC keep the params current),
    // everything else queued is discarded. Opening it renders from the next callback (the block stash is refilled; the clock lock re-syncs from the next Start).
    std::atomic<bool> gateOn {true};
    std::atomic<bool> asleepNow {false};                  // audio thread -> status
    uint32_t offTailSamples = 4 * 48000;                  // conf off_tail_ms
    std::atomic<uint32_t> sleeps {0};
    void startClosed() { gateOn.store(false); offLeft_ = 0; }          // before the first callback: boot straight into OFF
    std::atomic<uint32_t> lockDrops {0};
    // ---- tempo / lead ownership (PMOR body, PMOR_BODY.md). Off in offline/golden paths; `run` turns them on.
    // dropBpmParam: Demiurge owns the tempo (ch16 CC120/121 wire + the phase lock). A PMOR GLOBAL BPM value (P push, resync dump, remembered state) would call clockSetBpm and fight
    //   the lock, so it is dropped at queue(); the follower PLL inside PMOR reports ~the same number anyway.
    // baseLeadMs: conf clock_lead_ms. PMOR's own CLKLEAD (PD_GLOBAL 7, ms, follower only) is ADDED while PMOR is the source, so the engine's FX grid sits where PMOR's notes sit.
    bool  dropBpmParam = false;
    float baseLeadMs = 0.f;
    std::atomic<uint32_t> bpmDropped {0};
    // Audio-thread cost bounds for bursts (a PMOR patch load dumps every schema param at once, ~1850 events, and posts up to 16 sample slots of 384 KB each):
    // at most `paramBudget` HE_PARAM events and `slotBudget` sample-slot copies are applied per core block, the rest wait for the next block (order kept). 0 = unlimited (offline / golden paths).
    uint32_t paramBudget = 0, slotBudget = 0;
    std::function<void(float)> onBpm;                    // MIDI thread, called after an EX_BPM was queued (the owner forwards it to PMOR as TEMPO)
    static int64_t wallNs() { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000000000ll + t.tv_nsec; }
    void clockIn(ClockLock::Kind k, uint16_t spp = 0) {                     // MIDI thread only
        uint32_t s0, s1; int64_t w; uint32_t pos;
        do { s0 = tm_.seq.load(std::memory_order_acquire); w = tm_.wall; pos = tm_.pos; s1 = tm_.seq.load(std::memory_order_acquire); } while ((s0 & 1u) || s0 != s1);
        if (!tm_.valid.load(std::memory_order_acquire)) return;               // audio callback has not run yet: no time base
        pushClock(k, pos + (uint32_t)((wallNs() - w) * 48ll / 1000000ll), spp);   // 48000 frames/s = 48 per ms; (ns * 48) / 1e6
    }
    bool pushClock(ClockLock::Kind k, uint32_t stamp, uint16_t spp = 0) {   // single producer
        size_t w = cw_.load(std::memory_order_relaxed), r = cr_.load(std::memory_order_acquire);
        if (((w + 1) % CQ) == r) { lockDrops++; return false; }
        cq_[w] = { (uint8_t)k, stamp, spp }; cw_.store((w + 1) % CQ, std::memory_order_release); return true;
    }
    const PostFx& post() const { return post_; }
    float warpMult() const { return warpM_; }
    uint32_t renderedSamples() const { return rendered_; }
    uint32_t pendingParams() const { size_t w = pw_.load(), r = pr_.load(); uint32_t n = 0; for (; r != w; r = (r + 1) % PQ) if (pq_[r].t == pmorhc::HE_PARAM) n++; return n; }   // tests / stats, any thread (approximate)

    // same order as hw/boot.cpp and tests/scenario.cpp. notesOnly = generation happens ONLY on PMOR / neuralgrid; the engine plays the notes it is sent.
    void boot(bool notesOnly = true) {
        st_.reset();
        memset(&g, 0, sizeof(g));
        clockInit(120.f);
        seqInit(); scaleInit(); synthInit(); drumsInit(); samplerInit(); fxInit(); outputInit(); metroInit();
        g_render_notes_only = notesOnly;
        pmorSchemaInit();
        fill_ = BLOCK; fsrOwned_ = false; fsrTarget_ = fsrCur_ = 0.f; pmorFsr_ = 0.f;
        memset(pk_, 0, sizeof pk_); pkN_ = 0; revOn_ = false;
        lock.resetAll(); rendered_ = 0; cr_ = cw_ = 0; post_.reset(); warpM_ = 1.f; samplerSetWarp(1.f); g_drums_warp_rev = 0;
    }

    bool ev(uint8_t t, uint16_t id, float v) override { return queue(t, id, v); }
    // Param shadow for persistence (producer side only, never the audio thread): last HE_PARAM value per id.
    std::atomic<uint32_t> paramVer {0};
    void paramSnapshot(std::vector<std::pair<uint16_t, float>>& out) { lock_(); for (uint32_t i = 0; i < 65536u; i++) if (pset_[i]) out.push_back({(uint16_t)i, pval_[i]}); unlock_(); }
    // ---- control interface (control.h): read side, any non-audio thread
    struct ParamView { float v; uint8_t src; uint16_t cid; bool set; };
    bool paramShadow(uint16_t id, ParamView& o) { lock_(); o = { pval_[id], psrc_[id], pcid_[id], pset_[id] != 0 }; unlock_(); return o.set; }
    // ids written since the last call (coalesced, order of first write). false = the ring overflowed: the caller must resend everything.
    bool drainChanges(std::vector<uint16_t>& out) {
        lock_(); const bool ok = !chgOver_;
        for (uint32_t i = 0; i < nchg_; i++) { out.push_back(chg_[i]); pdirty_[chg_[i]] = 0; }
        if (chgOver_) memset(pdirty_, 0, sizeof pdirty_);
        nchg_ = 0; chgOver_ = false; unlock_(); return ok;
    }
    std::atomic<uint32_t> drumHits_[16] {}, smpHits_[16] {};          // trigger counters (diffed by the control thread for the pad flash)
    std::atomic<float> peakL {0.f}, peakR {0.f};                       // output peak since the control thread last took it (exchange 0)
    bool paramIsSet(uint16_t id) { lock_(); const bool b = pset_[id] != 0; unlock_(); return b; }      // producer side: has any source set this HE_PARAM since boot / restore
    static constexpr uint16_t ID_BPM = (uint16_t)((PD_GLOBAL << 10) | 0), ID_CLKLEAD = (uint16_t)((PD_GLOBAL << 10) | 7);
    std::atomic<uint32_t> nonFinite {0};                       // events refused because the value was NaN/inf (OSC float, a corrupt state file, a bad CDC frame)
    bool queue(uint8_t t, uint16_t id, float v) {            // any producer thread
        if (!std::isfinite(v)) { nonFinite++; return false; }   // a NaN param would poison the DSP state for good (pmorParamSet's clamps are false for NaN)
        if (t == pmorhc::HE_PARAM) {
            if (dropBpmParam && id == ID_BPM) { bpmDropped++; return true; }
            if (id == ID_CLKLEAD && lockOn) { float l = baseLeadMs + v; lock.leadMs = l < -20.f ? -20.f : l > 40.f ? 40.f : l; }
        }
        lock_();
        if (t == pmorhc::HE_PARAM) {
            pval_[id] = v; pset_[id] = 1; paramVer++; psrc_[id] = g_tlsSrc; pcid_[id] = g_tlsCid;
            if (!pdirty_[id]) { pdirty_[id] = 1; if (nchg_ < CHG) chg_[nchg_++] = id; else chgOver_ = true; }
        } else if (t == pmorhc::HE_DRUM) drumHits_[id & 15].fetch_add(1, std::memory_order_relaxed);
        else if (t == pmorhc::HE_SMP) smpHits_[id & 15].fetch_add(1, std::memory_order_relaxed);
        size_t w = pw_.load(std::memory_order_relaxed), r = pr_.load(std::memory_order_acquire);
        bool ok = ((w + 1) % PQ) != r;
        if (ok) { pq_[w] = { t, id, v }; pw_.store((w + 1) % PQ, std::memory_order_release); } else dropped++;
        unlock_();
        if (ok && t == EX_BPM && onBpm) onBpm(v);
        return ok;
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
        if (gateOn.load(std::memory_order_acquire)) {
            offLeft_ = UINT32_MAX;
            if (asleep_) { asleep_ = false; asleepNow.store(false, std::memory_order_relaxed); fill_ = BLOCK; }       // wake: never replay the stale stash
        } else if (gateStep_(l, r, nframes)) return;
        if (lockOn) {                                          // publish (wall time, first output frame of this callback); core sample c == output frame c
            const uint32_t pos = rendered_ - (uint32_t)(fill_ < BLOCK ? BLOCK - fill_ : 0);
            const uint32_t q = tm_.seq.load(std::memory_order_relaxed);
            tm_.seq.store(q + 1, std::memory_order_release); tm_.wall = wallNs(); tm_.pos = pos; tm_.seq.store(q + 2, std::memory_order_release); tm_.valid.store(true, std::memory_order_release);
        }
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
        if (lockOn) {
            size_t rd = cr_.load(std::memory_order_relaxed); const size_t w = cw_.load(std::memory_order_acquire);
            while (rd != w) { const CEv& c = cq_[rd]; lock.feed((ClockLock::Kind)c.k, c.stamp, c.spp); rd = (rd + 1) % CQ; }
            cr_.store(rd, std::memory_order_release);
        }
        int64_t rs = reseed_.exchange(-1, std::memory_order_acq_rel);
        if (rs >= 0) pmorReseed((uint32_t)rs);
        if (slotBudget) applySlots_(slotBudget); else slots.apply();
        size_t rd = pr_.load(std::memory_order_relaxed); const size_t w = pw_.load(std::memory_order_acquire);
        uint32_t pb = paramBudget ? paramBudget : 0xFFFFFFFFu;
        while (rd != w) { if (pq_[rd].t == pmorhc::HE_PARAM) { if (pb == 0) break; pb--; } apply_(pq_[rd]); rd = (rd + 1) % PQ; }
        pr_.store(rd, std::memory_order_release);
        if (fsrOwned_) {                                       // crossfade: ~13 ms one-pole toward the engine-owned FSR amount, then hand it back at 0
            fsrCur_ += (fsrTarget_ - fsrCur_) * 0.15f;
            if (fabsf(fsrTarget_ - fsrCur_) < 0.002f) fsrCur_ = fsrTarget_;
            fx.ext_fsr = fsrCur_ > pmorFsr_ ? fsrCur_ : pmorFsr_;          // the effective amount macro is the MAX of neuralgrid's (slewed) and PMOR's ch6 CC1, as PMOR itself defines it
            if (fsrCur_ == 0.f && fsrTarget_ == 0.f) fsrOwned_ = false;     // handed back: ext_fsr already holds PMOR's value
        }
        static const float zero[BLOCK] = {0};
        if (silenceMetro) metro.level = 0.f;
        pmorRenderBlock(line ? line : zero, l, r, n);
        if (revGate && !revOn_) {                              // peak history of what the ring would hold (it only records while REV is off)
            float m = 0.f; for (size_t i = 0; i < n; i++) { float a = fabsf(l[i]), b = fabsf(r[i]); if (a > m) m = a; if (b > m) m = b; }
            pk_[pkN_ % PKN] = m; pkN_++;
        }
        PostFx::Grid grid;                                      // the engine's phase-locked grid at this block's first sample (core clock, not MIDI arrival)
        { const double stepQ = (double)clk.step_q / 4294967296.0;
          if (stepQ > 1.0) {
              double rem = (double)(int32_t)(clk.next_step_whole - clk.sample_now) + (double)clk.next_step_frac / 4294967296.0; if (rem < 0.0) rem = 0.0;
              const uint32_t k = (4u - ((clk.abs16 + 1u) & 3u)) & 3u;      // steps from the next 16th boundary to the next beat boundary
              grid.valid = true; grid.beat = 4.0 * stepQ; grid.toBeat = rem + (double)k * stepQ; } }
        post_.process(l, r, n, clk.step_samples, grid);               // macros + engine-owned pad FX (post_fx.h); bit-transparent while every wet is 0
        { float a = 0.f, b = 0.f; for (size_t i = 0; i < n; i++) { const float x = fabsf(l[i]), y = fabsf(r[i]); if (x > a) a = x; if (y > b) b = y; }
          if (a > peakL.load(std::memory_order_relaxed)) peakL.store(a, std::memory_order_relaxed); if (b > peakR.load(std::memory_order_relaxed)) peakR.store(b, std::memory_order_relaxed); }
        blocks.fetch_add(1, std::memory_order_relaxed); rendered_ += (uint32_t)n;
    }

private:
    // Gate closed. true = this callback is silence (asleep); false = still in the tail, render as usual. Audio thread only.
    bool gateStep_(float* l, float* r, size_t n) {
        if (offLeft_ == UINT32_MAX) offLeft_ = offTailSamples;
        if (offLeft_ > 0) { offLeft_ = offLeft_ > n ? offLeft_ - (uint32_t)n : 0; return false; }
        if (!asleep_) {
            asleep_ = true; asleepNow.store(true, std::memory_order_relaxed); sleeps++;
            tm_.valid.store(false, std::memory_order_release);              // MIDI thread: no time base until the first awake callback republishes it
            lock.resetAll(); cr_.store(cw_.load(std::memory_order_acquire), std::memory_order_release);
        }
        memset(l, 0, n * sizeof(float)); memset(r, 0, n * sizeof(float));
        size_t rd = pr_.load(std::memory_order_relaxed); const size_t w = pw_.load(std::memory_order_acquire);
        uint32_t pb = paramBudget ? paramBudget : 0xFFFFFFFFu;
        while (rd != w) { if (pq_[rd].t == pmorhc::HE_PARAM) { if (pb == 0) break; pb--; apply_(pq_[rd]); } rd = (rd + 1) % PQ; }       // params only: notes, FX holds, EX_* are dropped
        pr_.store(rd, std::memory_order_release);
        return true;
    }
    uint32_t offLeft_ = UINT32_MAX; bool asleep_ = false;
    // pmorslot::Mailbox::apply() limited to `maxSlots` slots per call (same atomics, same order: clear the bit, then take the load). Audio thread only.
    void applySlots_(uint32_t maxSlots) {
        uint32_t m = slots.any.load(std::memory_order_acquire); if (!m) return;
        for (int sl = 0; sl < SMP_SLOTS && maxSlots; sl++) {
            if (!(m & (1u << sl))) continue;
            slots.any.fetch_and(~(1u << sl), std::memory_order_acq_rel);
            pmorslot::Mailbox::Load* l = slots.pend[sl].exchange(nullptr); if (!l) continue;
            smp.len[sl] = 0; const size_t n = l->pcm.size();
            if (n) memcpy(smp_buf[sl], l->pcm.data(), n * sizeof(float));
            smp.len[sl] = (uint32_t)n;
            if (slots.retire[sl].exchange(l)) { /* as Mailbox::apply */ }
            maxSlots--;
        }
    }
    void lock_()   { while (lk_.test_and_set(std::memory_order_acquire)) { } }
    void unlock_() { lk_.clear(std::memory_order_release); }
    void apply_(const Ev& e) {
        switch (e.t) {
            case EX_FSR:    fsrTarget_ = e.v < 0.f ? 0.f : e.v > 1.f ? 1.f : e.v; fsrOwned_ = true; post_.setFsr(fsrTarget_); break;
            case EX_BPM:    clockSetBpm(e.v); lock.wireTempo(rendered_); break;
            case EX_START:  clockReanchorNow(); pmorSetTransportRun(true); break;
            case EX_STOP:   break;                              // the engine's grid keeps counting; notes are released by the router
            case EX_MACRO:  post_.macro((int)e.id, e.v); break;
            case EX_PAD:    post_.pad((int)e.id, e.v >= 0.5f); break;
            case EX_WARP: {                                     // TIME WARP, neuralgrid ch15 CC116: 64 normal, 32 HALF, 96 DBL, 0 REV (same quantiser as csound's gkLpWarpM)
                const float m = e.v < 16.f ? -1.f : e.v < 48.f ? 0.5f : e.v < 80.f ? 1.f : 2.f;
                warpM_ = m; samplerSetWarp(m); g_drums_warp_rev = (m < 0.f) ? 1 : 0; post_.setWarpOwned(m != 1.f); break; }
            case EX_RESEED: pmorReseed((uint32_t)e.v & 0x0FFFFFFFu); break;
            case EX_PERFRESET:                                  // PMOR gone: its perform state (ch6 CC1/2/3+35/4/8-11/12) must not stay latched in the engine. Boot defaults (fxInit/synthInit).
                fx.tilt_t = 1.f; syn.perf_env_macro = 0.5f; syn.perf_octave = 0.f; st_.octMsb = 64; st_.octLsb = 0;
                fx.perf_up = fx.perf_right = fx.perf_down = fx.perf_left = 0.f; fx.perf_engine = 0xFF;
                pmorFsr_ = 0.f; fx.ext_fsr = fsrOwned_ ? fsrCur_ : 0.f; break;
            case pmorhc::HE_FXCC:
                pmorhc::apply(st_, e);
                if (e.id == 1) { pmorFsr_ = e.v / 127.f; if (fsrOwned_) fx.ext_fsr = fsrCur_ > pmorFsr_ ? fsrCur_ : pmorFsr_; }   // pmorhc set ext_fsr = PMOR's value; while neuralgrid owns it, keep the max
                break;
            case pmorhc::HE_FX_ON:
                if (e.id == FX_REV_ID) {
                    if (revGate && revWindowSilent_()) { revGated++; break; }          // empty buffer: dry pass-through
                    revOn_ = true;
                }
                pmorhc::apply(st_, e); break;
            case pmorhc::HE_FX_OFF:
                if (e.id == FX_REV_ID) revOn_ = false;
                pmorhc::apply(st_, e); break;
            default:        pmorhc::apply(st_, e); break;
        }
    }
    static constexpr uint32_t FX_REV_ID = 4;               // bank 0 pad 4 ("REV" in fx_v2.cpp)
    static constexpr uint32_t PKN = 2048;                  // peak history, blocks (2.7 s: covers a beat + a step down to ~45 BPM)
    float pk_[PKN]; uint32_t pkN_ = 0; bool revOn_ = false;
    bool revWindowSilent_() const {                        // the reverse loop reads le = step_ms*192 samples before the last 16th boundary
        uint32_t stepMs = (uint32_t)(clk.step_samples * (1000.f / SR) + 0.5f); if (stepMs < 1u) stepMs = 1u;
        uint32_t need = (stepMs * 192u + (uint32_t)clk.step_samples) / BLOCK + 2u; if (need > PKN) need = PKN; if (need > pkN_) need = pkN_;
        for (uint32_t i = 0; i < need; i++) if (pk_[(pkN_ - 1u - i) % PKN] > revGateThresh) return false;
        return true;
    }
    struct CEv { uint8_t k; uint32_t stamp; uint16_t spp; };
    static constexpr size_t CQ = 512;
    CEv cq_[CQ]; std::atomic<size_t> cw_ {0}, cr_ {0};
    struct TimeMap { std::atomic<uint32_t> seq {0}; int64_t wall = 0; uint32_t pos = 0; std::atomic<bool> valid {false}; } tm_;
    float pval_[65536]; uint8_t pset_[65536] = {0};
    uint8_t psrc_[65536] = {0}; uint16_t pcid_[65536] = {0}; uint8_t pdirty_[65536] = {0};
    static constexpr uint32_t CHG = 4096; uint16_t chg_[CHG]; uint32_t nchg_ = 0; bool chgOver_ = false;
    uint32_t rendered_ = 0;                                // samples rendered so far == the core's own sample index of the NEXT block's first sample
    Ev pq_[PQ];
    std::atomic<size_t> pw_ {0}, pr_ {0};
    std::atomic<int64_t> reseed_ {-1};
    std::atomic_flag lk_ = ATOMIC_FLAG_INIT;
    pmorhc::State st_;
    PostFx post_; float warpM_ = 1.f;
    uint32_t seed_[4] {0, 0, 0, 0};
    float sl_[BLOCK], sr_[BLOCK]; size_t fill_ = BLOCK;
    bool fsrOwned_ = false; float fsrTarget_ = 0.f, fsrCur_ = 0.f, pmorFsr_ = 0.f;   // pmorFsr_ = PMOR's ch6 CC1 as 0..1
};

}  // namespace neptr

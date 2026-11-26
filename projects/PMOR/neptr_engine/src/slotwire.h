// slotwire.h -- PMOR (CDC Client) -> core: params pushed by the device, sampler slots from PMOR's own slot map.
// Same wiring as max/pmor.proto (onSynced / onPool / onPatchSwitched / onAssigned / haveSample / onSampleDone), logic in max/pmor_slotsync.h (reused, tested by tests/test_slotsync).
// Control thread only (runs on CdcHost's thread). PARAMS ARE NEVER ECHOED BACK: onParam only queues into the core; nothing here calls setParam.
#pragma once
#include <string>
#include "pmor_host.h"
#include "pmor_cache.h"
#include "pmor_slotsync.h"
#include "engine_core.h"

namespace neptr {

class SlotWire {
public:
    pmorcache::Cache cache;
    SlotWire(pmorhost::Client& c, EngineCore& core, const std::string& cacheDir) : c_(c), core_(core), sync_(c, cache) {
        cache.cache = pmorcache::Cache::expand(cacheDir);
        sync_.emit = [this](int sl, const std::string& path, bool hasCrc, uint32_t crc, uint32_t rate, uint32_t ch) { core_.slots.post(sl, path, hasCrc, crc, rate, ch); };
        sync_.info = [this](const std::string& s) { if (c_.onInfo) c_.onInfo(s); };
        c_.onParam = [this](uint16_t id, float v) { SrcScope sc(PS_PMOR); core_.queue(pmorhc::HE_PARAM, id, v); };
        c_.onSynced = [this]() { if (pull && !pulled_) { pulled_ = true; c_.pullPresets(); start_(false); } sync_.push(); };
        c_.onPool = [this]() { sync_.manifestReloaded(); sync_.push(); };
        c_.onMode = [this](const std::string&) { if (pull) start_(false); };
        c_.onPatchSwitched = [this](int) { if (pull) start_(false); sync_.push(); };
        c_.onAssigned = [this](int, bool ok, const std::string&) { if (ok) { if (pull) start_(false); sync_.push(); } };
        c_.haveSample = [this](const pmorhost::Client::Sample& sm) { return sync_.have(sm); };
        c_.onSampleDone = [this](const pmorhost::Client::Sample& sm, const std::vector<uint8_t>& d, bool ok) { if (sync_.done(sm, d, ok)) sync_.push(); };
    }
    bool pull = true;                       // pull the current patch's samples (STUDIO). Bulk pulls hit the CDC link: keep off while playing if it ever hurts.
    void linkChanged() { if (c_.state() != pmorhost::Client::READY) { sync_.manifestReloaded(); sync_.blankAll(); pulled_ = false; } }
private:
    void start_(bool all) { if (c_.state() == pmorhost::Client::READY) c_.pullSamples(all); }
    pmorhost::Client& c_; EngineCore& core_; pmorslots::Sync sync_; bool pulled_ = false;
};

}  // namespace neptr

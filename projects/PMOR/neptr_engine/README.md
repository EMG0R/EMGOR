# neptr_engine: pmor_core as a native Demiurge stage on NEPTR (README, 2026-11-26)

`pmor-engine` = PMOR's synth/drums/sampler/FX core (`../pmor_core`, unmodified) rendered natively on aarch64, one chain stage in the Demiurge graph. neuralgrid (and PMOR when plugged in) play it over the shared MIDI pool; a web UI and a netbridge sit around it. Detail lives in the other docs: ACTIVATE.md (channel table, pool audit, clock, rollback), PMOR_BODY.md (PMOR + neuralgrid on one engine), FX_AUDIT.md (per-slot table, macros, kick, synth envelope), WEB_UI.md, netbridge/POOL_SHARING.md, STATUS.md (history).

## What runs on PRIME (live)
| piece | what | started by | restart | log |
|---|---|---|---|---|
| `pmor-engine run` | JACK client `pmor_engine` (out_0/out_1, 48 kHz) + ALSA-seq client `pmor_engine` (reads Midi Through, never transmits) + control socket | **Demiurge launcher**: `live.conf` second `chain =` block -> `~/demiurge/stages/pmor_engine.cpp` -> sh wrapper -> `/opt/demiurge/bin/pmor-engine run` | audio restart: needs EMGOR's go each time (`sudo systemctl restart demiurge`). The launcher also respawns it if it dies (<= 5 tries, budget resets after 120 s healthy; seen respawning in 3 s) | `~/.demiurge/logs/pmor_engine.log` (stats line every 10 s), `journalctl -u demiurge \| grep pmor` |
| `neptr-netbridge.service` (user, enabled, linger) | AppleMIDI initiator to neuralgrid, ALSA-seq client `neuralgrid-in` -> Midi Through; clock out from `demiurge_clock` only | systemd user manager at boot (does not wait for demiurge: it re-scans the seq graph every 2 s) | `systemctl --user restart neptr-netbridge` (no audio impact; needs EMGOR's go only because it drops neuralgrid for ~3 s) | `journalctl --user -u neptr-netbridge` |
| `pmor-web.service` (user, enabled, linger) | web UI + SSE, talks only to the control socket | systemd user manager at boot | `systemctl --user restart pmor-web` (safe any time, never touches audio) | `journalctl --user -u pmor-web` |
| `pmor-engine.service` | stand-alone fallback, **disabled, never run it together with the chain stage** | - | - | - |

Ports: `127.0.0.1:8093` engine control (loopback only), `0.0.0.0:8092` web UI (no auth, LAN + tailnet), UDP `5004/5005` netbridge (neuralgrid's responder replies to our 5005, keep `local_port = 5004`). Peer: neuralgrid `192.168.8.190:5004`, fallback tailnet `100.85.249.105:5004`.
Files: engine conf `~/demiurge/pmor_engine.conf` (all keys optional), fx map `~/demiurge/pmor_fxmap.tsv` (copy of `data/fxmap.tsv`), state `~/demiurge/state/pmor_engine_state.json` (synth algo + engine params only; pads/macros/CC64 are momentary and never remembered), presets `~/demiurge/state/pmor_presets/`, netbridge conf `~/demiurge/netbridge.conf`.
Binaries: live `/opt/demiurge/bin/pmor-engine` (older ones beside it as `.bak-20261126*`); candidates `bin/pmor-engine.next` (untracked). Never overwrite `~/demiurge/stages/pmor_engine*` (the `.cpp` stub must stay older than the binary copy; wrapper = `stage/pmor_engine.sh`).

## Quick health check (read-only)
```
tail -3 ~/.demiurge/logs/pmor_engine.log           # cb= overrun=0 worst=~4% xrun=0 pmor=0 ng=1 ; lock=on ferr_us=mean/p99/max ; state_writes
curl -s localhost:8092/api/status                  # same numbers as JSON; /api/state, /api/schema, /api/events (SSE)
journalctl --user -u neptr-netbridge -n 5          # "connected to 192.168.8.190:5004"
aconnect -l | grep -E "pmor_engine|neuralgrid-in|demiurge_clock"
```
`xrun=` is the JACK server's graph-wide count (any client / the card), not an engine counter; the engine's own deadline counter is `overrun=`.

## Boot order and failure behaviour
* Cold boot of PRIME: demiurge.service -> launcher starts csound + pmor_engine and wires them (JACK edge to `out`, `Midi Through <-> pmor_engine:0`). `neptr-netbridge` and `pmor-web` start from the user manager in parallel (linger=yes); their `After=demiurge.service` is ignored by the user manager, ordering is by retry: the bridge re-scans for `Midi Through`/`demiurge_clock` every 2 s, pmor-web retries the control socket (0.5 s doubling to 5 s) and shows "engine offline" until it is up, the engine notices `neuralgrid-in` within 2 s (`neuralgrid present` in its log).
* neuralgrid cold boot / WiFi loss: the bridge declares the link DOWN after 6 s of silence (3 CK intervals of 2 s, measured from the last answer; was 12 s count-based) and sends a new IN 0.2 s later, then every <= 10 s (backoff 2 -> 10 s) forever, LAN peer first then tailnet. Measured on loopback (netbridge/test_netbridge.py, live timing): peer mute -> DOWN 5.5 s -> new IN 5.7 s; peer back -> connected < 1 s. A restarted neuralgrid also re-adds us within 10 s through the IN refresh.
* Link lost while neuralgrid held something: the seq client `neuralgrid-in` stays in the graph, so the engine's presence scan never fired and a held note / FX pad could stick until the peer returned. The bridge now injects the release on an UP -> DOWN edge (CC123 ch11/ch9, CC0 on ch15 slots 0-63, macros 64, CC64 0). Takes effect when `neptr-netbridge` restarts (file edit only so far).
* No neuralgrid session (2026-12-07, source only until the engine + bridge are swapped): the engine is OFF (silent, no DSP, no clock lock, no PMOR TEMPO/JOIN) because `neuralgrid-in:neuralgrid-link` exists only while the AppleMIDI session is UP; it comes back by itself. While the grid is in PMOR mode it is the clock master and demiurge_clock + the looper follow it (ACTIVATE.md section 13).
* Engine crash: the launcher respawns it; state is restored from the state file (atomic tmp + fsync + rename; a truncated/garbled file is refused and defaults apply; a failed write is retried every 2 s and logged once). neuralgrid's held notes are released by the engine on `neuralgrid left the MIDI graph`.
* PMOR hot-plug: detected by USB vendor `cafe` only, flock single owner, CDC `auto`; unplug releases PMOR's notes/FX and resets its perform state (tests: test_body hot-plug stress, test_cdc against the pty sim; never exercised with the real device).

## Real-time safety (audit of everything reachable from the JACK callback)
Callback = `rtProcess -> EngineCore::process -> renderBlock -> {clock ring drain, mailbox/param drain (<= 128 params, 1 sample slot per 64-frame block), pmorRenderBlock, PostFx::process}`.
* No allocation, no lock, no syscall, no unbounded loop: the producer queue is SPSC (`pq_`), producers only spin on `lk_` among themselves (the consumer never takes it), the clock time base is a seqlock, `slots` is an atomic mailbox whose retired buffers are freed by the producer. `clock_gettime` in `process` is a vDSO read.
* Worst single events: sample-slot load = one `memcpy` per block (<= 384 KB), stutter/LOOP latch = one copy of <= 110000 stereo samples at the press, both well under 0.3 ms.
* Known soft spots (not audio-thread): `paramSnapshot`/`drainChanges` hold the producer spin lock while scanning 65536 slots (~100 us), so a MIDI-thread event can wait that long; harmless unless the MIDI thread is SCHED_FIFO (`rt = N` in the conf, off) and shares a core with the control thread: do not enable `rt` without pinning them apart. Non-finite event values (OSC NaN, corrupt state) are now refused at `queue()` (counted, warned in the log) because pmorParamSet's clamps do not catch NaN.
* Measured render cost, 256 frames (budget 5333 us), twink Pi 5, one core, offline `tests/bench_rt.sh` (same config as `run`):
| scenario | mean | p99 | max |
|---|---|---|---|
| idle | 12 us (0.2 %) | 21 us | 175 us |
| play (drums ch9 + arp ch11) | 90 us (1.7 %) | 157 us (2.9 %) | 193 us (3.6 %) |
| macros extremes (112-115) | 109-113 us (2.1 %) | 190 us (3.6 %) | 253 us (4.8 %) |
| all 64 slots held | 317 us (5.9 %) | 441 us (8.3 %) | 642 us (12 %) |
| ALL: 64 slots + 4 macros + 16 pads every 16th + 12 notes re-struck each beat | 748 us (14 %) | 899 us (17 %) | 1048 us (20 %) |
Single slots cost 90-126 us mean (WASH slot 43 is the dearest, 2.4 %); occasional 0.3-1.2 ms maxima in single runs did not reproduce (scheduler noise on a shared board). Live `worst=4-4.5 %` per 10 s matches the `play` row. Headroom: > 80 % of the cycle even in the absurd case, ~96 % in normal play. csound's 0.5-0.85 budget is a separate callback; the two share RAM bandwidth, not cores (see memory note on agent memory bandwidth).
* Level: macros 113/114 at the extremes with 112/115 up push the engine output to +0.6 dBFS (peak 1.07 measured, float, no clipping inside the engine); see Proposed.

## Rollback
* Engine binary: `sudo install -m 755 /opt/demiurge/bin/pmor-engine.bak-20261126c /opt/demiurge/bin/pmor-engine` (or the `.bak` that matches the state you want; keep a `.bak-<date>` of the current one first), then the usual audio restart (EMGOR's go).
* Whole engine out of the graph: remove the second `chain =` block from `live.conf` (`live.conf.bak-20261126*` are the pre-engine copies) and restart demiurge. Nothing else changes.
* Netbridge: `systemctl --user disable --now neptr-netbridge` (client vanishes, engine releases neuralgrid's notes/FX within 2 s). Web: `systemctl --user disable --now pmor-web`.
* State: delete `~/demiurge/state/pmor_engine_state.json` before the next engine start to return to the built-in defaults (synth algo 0, chill kick).

## Swapping in `bin/pmor-engine.next` (NEPTR; audio restart = EMGOR's go)
`sudo cp /opt/demiurge/bin/pmor-engine /opt/demiurge/bin/pmor-engine.bak-<date>; sudo install -m 755 bin/pmor-engine.next /opt/demiurge/bin/pmor-engine; sleep 1; install -m 755 /opt/demiurge/bin/pmor-engine ~/demiurge/stages/pmor_engine` (copy must stay newer than the stub), then restart. `sha256sum` is in STATUS.md. After it: `tail ~/.demiurge/logs/pmor_engine.log` shows `state restored`, `control interface on 127.0.0.1:8093`, `running`.

## Build and gate
Build on twink (never gorcave): `rsync` this dir, `cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && taskset -c 0-2 nice -n19 cmake --build build -j2`; gate `./check.sh --nobuild` (goldens bit-exact vs pmor_render, router, state, body, control, CDC against the sim, netbridge loopback on private seq clients, LOOP pad, RT cost). Netbridge and presence tests create ALSA-seq clients: run them on twink only (`netbridge/venv`, `python test_netbridge.py`; web tests `web/run_tests.sh` use loopback TCP only). Never `pmor-engine run` on PRIME.

## Proposed for EMGOR (not applied; each changes the sound or needs a restart)
1. **Output ceiling on the engine bus**: all-macro extremes reach +0.6 dBFS. A soft limiter (or -1.5 dB trim) after PostFx would cap it; today only the sink's headroom protects. Changes sound level only at the extremes.
2. **LOOP (slot 15) is engine-owned now** (bar = 16 x (0.25 + 0.75 x FSR) steps, last bar captured at the press, looped while held; FSR floors at 0.6 like the ISO pads, so ~11 steps at 124 BPM). If you want a fixed 1 or 2 bar loop, or "record forward from the press" instead of "grab the last bar", say so.
3. **Swap the new `.next`** (LOOP, NaN guard, state-write retry; no other sound change; goldens bit-exact).
4. **Restart `neptr-netbridge`** at a quiet moment to pick up the 6 s link-loss detection and the held-note release on link loss (conf `ck_interval = 2` already written).
5. If the synth envelope still sounds wrong: it is not the persisted state (the live file holds only ALGO 0 and the chill-kick params) and not CC64 (FSR only feeds `fxEffective`, never the synth; the engine no longer persists CC64). Remaining suspects are `perf_env_macro` (PMOR ch6 CC4 / a PMOR patch) and neuralgrid note lengths. A by-ear A/B with `ch11` straight vs the web UI's audition strip would separate them.

## Not verified
Anything with a real PMOR, a real browser, the new `.next` inside the live graph (`run` has never been started from this build), clock lock beyond the live log (ferr mean ~0.3 ms, p99 ~1.4 ms, max ~2 ms at 124 BPM), the netbridge timing against the real neuralgrid (only loopback, WiFi jitter untested: 6 s of silence is the trigger).

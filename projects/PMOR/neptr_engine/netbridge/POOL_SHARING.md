# MIDI pool sharing (PRIME <-> neuralgrid), design

Goal (EMGOR): the two Demiurge MIDI pools (`Midi Through 14:0` on each Pi) behave as one, both directions. `share_pool = off` by default; on PRIME the code is `bridge.py` (tested, test_netbridge.py "share on").

## Why not just forward the pool
The pool strips the sender: whatever one client writes into `Midi Through` is re-emitted as 14:0. A pool reader cannot tell a local source from something that arrived from the peer, so forwarding "the pool" would echo the peer's own traffic back (a storm, then stuck notes).

## PRIME's rule (export path)
1. Source discovery (every 2 s + on seq announce): for each seq client C (not System 0, not Midi Through, not `neuralgrid-in`, not in `share_exclude`) and each readable port P of C, P is a SOURCE iff P has Midi Through as a subscriber (that is how it feeds the pool).
2. Subscribe each source port DIRECTLY to our private port `neuralgrid-in:share` (true sender id preserved; the pool is never read).
3. Forward only complete channel-voice messages (0x80-0xEF). Never F8/FA/FB/FC/F2/other system, never SysEx (PRIME's clock leaves on its own path: demiurge_clock -> peer only).
4. Loop guard (three layers): (a) the bridge's own client and its port are never sources; (b) everything that arrived from the peer is written by `neuralgrid-in:out`, a client that is excluded by name and id, so it is never subscribed; (c) an event arriving on `share` is dropped unless its sender is in the live source set (someone `aconnect`-ing into `share` by hand is rejected, counted as `share_rej`).
5. `share_exclude` default: `demiurge_clock, neuralgrid-in, Midi Through, System`. demiurge_clock is excluded because its ch16 CC116/117/119/120/121 are its private role/tempo wire and the peer runs its own.

## Mirror side (neuralgrid implements)
Same four rules, with `neuralgrid-in` replaced by whatever client its AppleMIDI responder presents as (currently none: netmidi.py has no ALSA; neuralgrid has no sequencer, see its docstring). So neuralgrid must (1) enumerate ITS local sources (its modes' own MIDI output objects, not what it received from PRIME), (2) send those through the existing `NetworkMidiOut` to every connected peer, (3) tag everything received from a peer so it is never re-sent to a peer (a boolean `from_peer` on the message at `RtpMidiSession.on_midi` is enough), (4) never send realtime/SysEx over this path.
The PRIME->neuralgrid direction therefore works as soon as neuralgrid's on_midi consumer exists; today it only parses and `on_midi` is unset in NetworkMidiServer, so PRIME->neuralgrid traffic is received and ignored.

## Contract guards to keep
- Inbound to PRIME stays restricted to ch9/ch11/ch15 (+CC123) regardless of share_pool: share is outbound only. Peer->pool sharing is the existing inbound path, not part of this flag.
- Channel collisions are the peer's problem to avoid: PRIME's local sources use ch1-8 and 16; neuralgrid owns 9/11/15. Share forwards PRIME's ch1-6 (PMOR), ch7 (DUODECIMUS) and ch16 (Demiurge/NEPTR body) too: neuralgrid should only act on what it maps.
- Rate: no throttle; the pool's busiest source is a DUODECIMUS/pad CC stream. If neuralgrid chokes, add a per-(ch,cc) 100 Hz coalescer on PRIME before changing the protocol.
- Activation is EMGOR's call and needs both sides: set `share_pool = on` in ~/demiurge/netbridge.conf and restart the user unit; flip it back to off to stop (no state to clean).

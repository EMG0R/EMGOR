# PMOR listening packs (G2)

Private Claude artifact (db capability), not on emgor.online: https://claude.ai/artifact/EWcSRiEP1QyromVaSM5oSB

- `index.html` = page, `s1/pack.json` = the 48 S1 items, `s1/audio/` = mp3 (80 kbps, window 1.5-5.5 s of the 6 s loop, pad held 2-4 s). `<slot>_lo/mid/hi` = CC64 0/64/127, `dry_*` = family dry.
- Verdicts: db collection `verdicts`, doc id `S1_<slot>` = `{verdict: good|meh|bad, note, name, slot, group, pack, at}`. Same collection name as the purge board (`purge/board.html`), ids never collide. Agent read-back: ArtifactData `list` collection `verdicts` on the URL. The page also keeps a local copy and has "Copy all verdicts as text".
- Add a pack: put `<pack>/pack.json` + audio beside index.html, change the fetch path in `index.html`, republish with the files.
- Sources (twink, offline csound, nice 19): space + rhythm from the existing G1 renders (orc md5 = pmorfx tip); tone re-rendered at kInt 0/0.5/1 from the committed pmorfx tip orc (twink's working tone orc is newer and uncommitted, not used). `tools_*` = the scripts used.

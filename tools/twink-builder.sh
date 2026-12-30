#!/usr/bin/env bash
# twink-builder.sh — unattended overnight loop on twink (TWINK_NEPTR). One `claude -p` run per queue item; stops on STOP file,
# empty queue, low disk, or 3 consecutive failures. Everything nice 19. Branch twink-overnight; main only through the green gate
# described in docs/TWINK-BUILD-HANDOFF.md.
# Start:  nohup ~/EMGOR/tools/twink-builder.sh >> ~/nmg-builder/runner.log 2>&1 &
# Stop:   touch ~/nmg-builder/STOP        Status: tail ~/nmg-builder/runner.log ; git -C ~/EMGOR log --oneline -5 twink-overnight
set -u
REPO=$HOME/EMGOR; ST=$HOME/nmg-builder; mkdir -p "$ST"; cd "$REPO" || exit 1
export PATH=$HOME/.npm-global/bin:$PATH
MODEL=${NMG_MODEL:-sonnet}; MAXRUNS=${NMG_MAXRUNS:-60}; fails=0; n=0
log(){ echo "[$(date -u +%FT%TZ)] $*"; }
while [ $n -lt $MAXRUNS ]; do
  [ -f "$ST/STOP" ] && { log "STOP file present, exiting"; exit 0; }
  avail=$(df --output=avail -m / | tail -1 | tr -d ' ')
  [ "$avail" -lt 2000 ] && { log "disk ${avail}MB < 2000MB, exiting"; exit 2; }
  git fetch -q origin && git checkout -q twink-overnight && git pull -q --rebase origin twink-overnight
  grep -q '^- \[ \]' docs/TWINK-QUEUE.md || { log "queue empty, exiting"; exit 0; }
  item=$(grep -m1 '^- \[ \]' docs/TWINK-QUEUE.md | cut -c7-70)
  n=$((n+1)); log "run $n: $item (disk ${avail}MB, temp $(vcgencmd measure_temp 2>/dev/null))"
  nice -n 19 timeout 3h claude -p --model "$MODEL" --dangerously-skip-permissions --max-turns 500 \
    "Read docs/TWINK-BUILD-HANDOFF.md fully and follow it exactly. Do ONE queue item: the first '- [ ]' in docs/TWINK-QUEUE.md. Mark it in progress, do it, run the gates, log it in docs/TWINK-LOG.md, mark it done or blocked, commit, push origin twink-overnight, apply the green gate to main if it holds, then stop." \
    > "$ST/run-$(date -u +%Y%m%dT%H%M%SZ).log" 2>&1
  rc=$?
  git add -A && git commit -qm "builder: autosave after run $n (rc=$rc)" 2>/dev/null && git push -q origin twink-overnight 2>/dev/null
  if [ $rc -ne 0 ]; then fails=$((fails+1)); log "run $n rc=$rc (fails=$fails)"; [ $fails -ge 3 ] && { log "3 consecutive failures, exiting"; exit 3; }; else fails=0; log "run $n ok"; fi
  sleep 20
done
log "max runs reached"

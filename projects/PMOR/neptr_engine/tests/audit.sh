#!/bin/bash
# usage: audit.sh BUILD OUT ; one row per slot / macro value
B=${1:-build}; O=${2:-out}; mkdir -p $O; nice -n19 taskset -c 0-2 $B/fx_audit run dry $O/dry.f32
for s in $(seq 0 63); do nice -n19 taskset -c 0-2 $B/fx_audit run slot $s $O/x.f32 && printf "slot %2d  " $s && $B/fx_audit cmp $O/dry.f32 $O/x.f32; done
for k in 0 1 2 3; do for v in 0 16 32 48 80 96 112 127; do nice -n19 taskset -c 0-2 $B/fx_audit run macro $k $v $O/x.f32 && printf "macro %d %3d  " $((112+k)) $v && $B/fx_audit cmp $O/dry.f32 $O/x.f32; done; done
rm -f $O/x.f32

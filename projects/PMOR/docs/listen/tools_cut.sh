set -e
cd ~/work; O=~/work/pmorfx_g2/mp3; mkdir -p $O
enc(){ nice -n 19 ffmpeg -v error -y -ss 1.5 -t 4 -i "$1" -ac 2 -ar 44100 -c:a libmp3lame -b:a 80k "$2"; }
SP=pmorfx_space/tests/pmorfx/space/renders
enc pmorfx_space/tests/pmorfx/space/dry.wav $O/dry_space.mp3
enc pmorfx_tone/tests/pmorfx/tone/out/dry.wav $O/dry_tone.mp3
enc pmorfx_g2/tone/dry.wav $O/dry_tone2.mp3
RH=pmorfx_rhythm/tests/pmorfx/rhythm/work
enc $RH/0_dry.wav $O/dry_rhythm.mp3
i=0; for n in CLOUD FREEZE GRAINREV BLOOM VERBINF GATEVERB PREVERB BLACKHOLE DUBTHROW PINGDOT TAPEECHO MIMEO REVECHO KARPLUS MODAL DOPPLER; do
 enc $SP/${n}_i0_c0_d6.wav $O/${i}_lo.mp3; enc $SP/${n}_i0.5_c0_d6.wav $O/${i}_mid.mp3; enc $SP/${n}_i1_c0_d6.wav $O/${i}_hi.mp3; i=$((i+1)); done
for s in 16 17 22 23 24 25 30 31 32 33 38 39 40 41 46 47; do
 enc pmorfx_g2/tone/${s}_0.wav $O/${s}_lo.mp3; enc pmorfx_g2/tone/${s}_5.wav $O/${s}_mid.mp3; enc pmorfx_g2/tone/${s}_10.wav $O/${s}_hi.mp3; done
for s in $(seq 48 63); do
 enc $RH/${s}_i0.wav $O/${s}_lo.mp3; enc $RH/${s}_i0.5.wav $O/${s}_mid.mp3; enc $RH/${s}_i1.wav $O/${s}_hi.mp3; done
ls $O | wc -l; du -sh $O; cmp pmorfx_space/tests/pmorfx/space/dry.wav pmorfx_tone/tests/pmorfx/tone/out/dry.wav || true

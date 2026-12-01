#!/usr/bin/env bash
# Masters a rendered reel's audio to -14 LUFS (Instagram/YouTube/TikTok loudness) without re-encoding the video.
# Usage: bash scripts/master.sh out/<render>.mp4  →  writes out/<render>-master.mp4
set -euo pipefail
in="$1"
out="${in%.mp4}-master.mp4"
# Two-pass loudnorm: measure, then apply the measured values for a linear (unpumped) gain.
stats=$(ffmpeg -nostdin -hide_banner -i "$in" -af loudnorm=I=-14:TP=-1:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
get() { echo "$stats" | sed -n "s/.*\"$1\" : \"\(.*\)\".*/\1/p"; }
ffmpeg -nostdin -loglevel error -y -i "$in" -c:v copy \
  -af "loudnorm=I=-14:TP=-1:LRA=11:measured_I=$(get input_i):measured_TP=$(get input_tp):measured_LRA=$(get input_lra):measured_thresh=$(get input_thresh):offset=$(get target_offset):linear=true" \
  -ar 48000 -c:a aac -b:a 256k -movflags +faststart "$out"
echo "$out"

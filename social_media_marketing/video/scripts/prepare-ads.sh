#!/usr/bin/env bash
# Cuts the ads' new clips from the 2 Dec simulator recordings in marketing-footage/2026-12-02 (gitignored) into
# public/footage (also gitignored). Read-only Swiggy: nothing was ordered. Windows skip the long loading waits.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/../../marketing-footage/2026-12-02"
out="$here/public/footage"
mkdir -p "$out"
enc=(-c:v libx264 -crf 14 -preset slow -pix_fmt yuv420p -an -movflags +faststart)

clip() { # name source start seconds
  ffmpeg -nostdin -loglevel error -y -ss "$3" -t "$4" -i "$src/$2.mp4" -vf "fps=30,scale=1206:2622" "${enc[@]}" "$out/$1.mp4"
}

# "Something light and Middle Eastern" → Haldi thinks → Fattoush and Tabbouleh.
clip haldi-search 06-haldi-search 0 8
# "I can't decide" → one quick question with two picks.
clip haldi-unsure 08-haldi-unsure 2.5 7.5

# Where to order → tap the restaurant → its menu with the dish in the cart. The recorder stops a moment after the
# menu lands, so the menu is held from a full-resolution still of the same screen.
ffmpeg -nostdin -loglevel error -y -i "$src/07-order-loop.mp4" -loop 1 -t 3 -i "$src/07b-menu-in-cart.png" -filter_complex "
  [0:v]trim=0:3.5,setpts=PTS-STARTPTS,fps=30,scale=1206:2622,setsar=1[a];
  [0:v]trim=79.6:81.2,setpts=PTS-STARTPTS,fps=30,scale=1206:2622,setsar=1[b];
  [1:v]fps=30,scale=1206:2622,setsar=1,format=yuv420p[c];
  [a][b][c]concat=n=3:v=1[v]" -map "[v]" "${enc[@]}" "$out/order-loop.mp4"

# Ad 3 ("The Flat"): Pexels stock (free licence, no attribution needed; never shown as endorsing the product), from
# marketing-footage/2026-12-02/stock/<pexels id>.mp4.
stock() { # name pexels-id start seconds
  ffmpeg -nostdin -loglevel error -y -ss "$3" -t "$4" -i "$src/stock/$2.mp4" -vf "fps=30,scale=-2:1080" "${enc[@]}" "$out/stock-$1.mp4"
}
stock sofa-laugh   5801684 8.5  6     # friends laughing on a sofa
stock cook-looks   7351818 12.5 6     # the cook at the stove, looks up
stock cook-stir    7351818 0    9     # the cook at work
stock phone-smile  4326423 0    5.8   # smiling at his phone
stock roti         5614323 0    6     # rolling rotis
stock dinner       8811044 2    9     # friends at an Indian dinner
echo "stock clips ready in $out"

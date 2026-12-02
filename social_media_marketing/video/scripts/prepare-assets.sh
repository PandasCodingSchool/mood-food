#!/usr/bin/env bash
# Cuts the reel's clips and copies its stills from the simulator recordings in
# marketing-footage/2026-11-25 (gitignored) into public/footage (also gitignored).
# Clip windows avoid the Zomato-watermarked dish photo and screens with order history.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/../../marketing-footage/2026-11-25"
out="$here/public/footage"
mkdir -p "$out"

clip() { # name source start seconds [recording path, default compressed/<source>.mp4 from 2026-11-25]
  ffmpeg -nostdin -loglevel error -y -ss "$3" -t "$4" -i "${5:-$src/compressed/$2.mp4}" \
    -vf "fps=30" -c:v libx264 -crf 14 -preset slow -pix_fmt yuv420p -an -movflags +faststart "$out/$1.mp4"
}

clip mood-retheme   02-walkthrough                      11.5 4.5
clip roulette-spin  02-walkthrough                      97.5 6.5
clip kc-intro       02-walkthrough                      187.5 4.0
clip autofill       02-walkthrough                      247.5 5.0
clip haldi-chat     03-kitchencircle-live-cart-and-more 44.0 9.5
# v2: the 1 Dec re-take on a fresh plan (full message typed, then Haldi's steps and the swap card).
clip haldi-chat-v2  05-haldi-dal-tadka-fresh            27.5 10.0 "$src/../2026-12-01/05-haldi-dal-tadka-fresh.mp4"

for still in 14-your-house-breakdown 20-kc-planned-week 21b-kc-grocery-list-kitchen-units \
  23b-kc-live-cart-pack-labels 26-kc-haldi-chat-actions 28-kc-cook-view-hindi \
  30-kc-cook-view-tamil 31-kc-cook-view-tamil-script; do
  cp "$src/screens/$still.png" "$out/$still.png"
done

cp "$here/../../apps/mobile/assets/moodfood-logo.png" "$out/moodfood-logo.png"
cp "$here/../../apps/mobile/assets/kitchen-circle/mark.png" "$out/kc-mark.png"
echo "assets ready in $out"

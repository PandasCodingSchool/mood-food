# MoodFood + KitchenCircle reel (9:16)

A ~44.5 s vertical product reel built with [Remotion](https://www.remotion.dev) from real simulator recordings.
Silent on purpose: every cut lands on a 120 BPM beat, so drop any licensed 120 BPM track on top.

| Scene | Footage |
| --- | --- |
| Hook — "40 minutes of scrolling. Same biryani. Again." | text |
| Tell us how you feel | mood check-in re-theming yellow → orange |
| Can't decide? Spin it | Meal Roulette |
| Find your food house | house breakdown (real "go-to" order faded out) |
| MoodFood ⇄ KitchenCircle switch → "Now plan the whole week" | recreated switch + KitchenCircle intro |
| Plan the week in one tap | auto-fill |
| Just tell Haldi | household chat |
| Groceries, priced live | grocery list → live Instamart cart |
| Your cook reads it in their language | cook view: Hindi, Tamil |
| End card — "Tell us how you feel. We'll handle dinner." + "100 founding spots · Link in bio" | logos |

Copy follows `../README.md` (the line, the CTA, no Swiggy/Instamart logos or colours, real screens only).

## Make it

```bash
npm install
npm run assets   # cuts clips + copies stills from marketing-footage/2026-11-25 (gitignored) into public/footage
npm run studio   # preview and tweak
npm run render   # → out/moodfood-reel-9x16.mp4 (1080×1920, 30 fps, H.264), silent first cut
```

## Voice-over, music and the two versions

| Composition | What | Render |
| --- | --- | --- |
| `MoodFoodReel` | First cut, silent | `npm run render` |
| `MoodFoodReelV1` | First cut + voice-over + music | `npm run render:v1` → `out/moodfood-reel-v1-voiceover-master.mp4` |
| `MoodFoodReelV2` | Haldi chat re-recorded on 1 Dec (full message, fresh plan) + voice-over + music | `npm run render:v2` → `out/moodfood-reel-v2-voiceover-master.mp4` |

```bash
npm run voiceover  # ElevenLabs, voice in src/voiceover.json (Ameya); needs ELEVENLABS_API_KEY in .env (gitignored)
npm run music      # original 120 BPM track composed in numpy (no licensing), uses the intelligence venv
```

- The script is `src/voiceover.json`; `voiceover.py` trims each line's silence, levels it to −16 LUFS and writes
  `src/voiceover.timing.json`, which `src/Soundtrack.tsx` uses to place each line just after its scene's cut (or after
  the previous line if one runs long) and to duck the music under the voice.
- `scripts/music.py` follows the edit: sparse hook, MoodFood groove, a break with a riser into the KitchenCircle switch,
  a fuller second groove, a ringing end chord, soft whooshes on the cuts.
- `render:v1`/`render:v2` finish with `scripts/master.sh`: two-pass loudnorm to −14 LUFS (social platforms), video copied.
- `public/audio/` (voice lines, music) is generated and gitignored, like `public/footage/`.

`render` uses the installed Google Chrome. The Chrome Headless Shell that Remotion downloads by default crashed on this
Mac (its GPU process could not find `icudtl.dat`), and its re-download was very slow; drop the `--browser-executable`
flag to go back to it. Remotion is free for individuals and companies of up to 3 people; larger teams need a licence.

Source: `src/brand.ts` (fonts, colours, beat), `src/components.tsx` (ground, phone, headline, callouts), `src/Reel.tsx` (scenes and timeline), `src/Soundtrack.tsx` (voice and music), `src/Root.tsx` (the three compositions).

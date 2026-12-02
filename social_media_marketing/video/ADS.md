# Two product ads (December 2026)

Both are 120 BPM edits (every cut on a beat), voiced by Ameya (ElevenLabs), with original music composed in code
and mastered to −14 LUFS. Each renders in two formats: **9:16** (1080×1920, Instagram Reels / Stories) and
**4:5** (1080×1350, Instagram and LinkedIn feed). Real app footage where the data is public (catalog dishes,
restaurants near the address); designed cards in the app's own style where the data would be personal (memory,
Your Food), with illustrative dishes.

## Ad 1 — "The Bridge" (39 s)

The landscape problem: home cooking, mood and ordering live in different places, so every meal is decided from
scratch. MoodFood bridges them into one food agent.

| # | Scene | Picture | Voice |
|---|---|---|---|
| 1 | Hook | "What do we eat?" stacks up, faster each time | Every day, the same question. What do we eat? |
| 2 | Islands | Three islands drift apart: Your kitchen · Your mood · Your orders | Your kitchen is in one app. Your cravings in another. Your orders, somewhere else. |
| 3 | Fatigue | The gap glows "decision fatigue" | So you start from scratch. Every single time. |
| 4 | Bridge | A bridge draws across the three; MoodFood mark lands on it | MoodFood builds the bridge. |
| 5 | Home | KitchenCircle week auto-fills (real) | What you cook at home, planned for the whole family. |
| 6 | Mood | The app re-themes to a check-in (real) | How you feel today. |
| 7 | Orders | Haldi pick → restaurants near you → in the cart (real) | And what you order, straight from Swiggy. |
| 8 | Memory | Memory cards fly in from both sides into one stack | One memory across home and orders, so your agent truly knows your taste. |
| 9 | End | Logo, line, "MoodFood + KitchenCircle" | MoodFood. One food agent, at home and out. |

## Ad 2 — "Your Food Agent" (33.5 s)

The product in action: Haldi turns a feeling into a cart.

| # | Scene | Picture | Voice |
|---|---|---|---|
| 1 | Hook | A chat bubble types "something light… maybe Middle Eastern?" | Something light. Maybe Middle Eastern? |
| 2 | Answer | Haldi answers with Fattoush and Tabbouleh (real) | Haldi gets it. |
| 3 | Knows you | Three chips orbit the phone: your mood · your diet · home + orders | It knows your mood, your diet, and what you love, at home and out. |
| 4 | Unsure | Haldi asks one quick question (real) → Meal Roulette spins (real) | Not sure? It asks one quick question, or spins it with you. |
| 5 | Order | Tap a dish → who makes it near you → in your cart (real) | Tap a dish, see who makes it near you, and it's in your cart. |
| 6 | Voice | Mic pulses, the words appear | Or just say it. |
| 7 | Household | Haldi plans the household week in KitchenCircle (real) | The same Haldi plans the week for your whole home. |
| 8 | End | "Haldi. Your own food agent." | Haldi. Your own food agent, in MoodFood. |

Scene lengths (in beats) live in `src/ads/plan.json`; the compositions and the music both read it, so every cut
and every musical hit line up. The voice is a designed mic (the simulator has no microphone to film).

## Footage

New (2 Dec, simulator, read-only Swiggy, nothing ordered), cut by `scripts/prepare-ads.sh` from
`marketing-footage/2026-12-02`: `haldi-search.mp4`, `haldi-unsure.mp4`, `order-loop.mp4` (the restaurant menu is
held from a still of the same screen, because the recorder stops a moment after it lands). Reused: `autofill.mp4`,
`mood-retheme.mp4`, `roulette-spin.mp4`, `haldi-chat-v2.mp4`.

Privacy: the "I can't decide" answer has one line drawn from the account's own orders; it is blurred in the ad.
Memory cards are illustrative, not anyone's real memory.

## Build

```bash
npm run assets:ads                                     # clips into public/footage
npm run voiceover:bridge && npm run voiceover:agent   # ElevenLabs (key in .env)
npm run score:bridge && npm run score:agent           # music, from src/ads/plan.json
npm run render:ads                                     # out/<ad>-<ratio>-master.mp4, mastered to -14 LUFS
```

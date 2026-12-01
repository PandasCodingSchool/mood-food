"""Composes the reel's music: an original 120 BPM track synthesised with numpy, so there is nothing to license.

Its sections follow the edit (src/Reel.tsx): a sparse hook, the MoodFood groove, a break with a riser into
the KitchenCircle switch, a fuller second groove, and a ringing end chord. Soft whooshes sit on every cut.
Writes public/audio/music.wav. Usage: <python with numpy> scripts/music.py
"""
import wave
from pathlib import Path

import numpy as np

SR = 44100
BEAT = 0.5  # seconds at 120 BPM
LENGTH = 44.5
CUTS = [3, 8, 13, 16.5, 20.5, 26, 31.5, 36, 40.5]  # scene starts in seconds
BREAK, DROP, END = 16.5, 20.5, 40.5
rng = np.random.default_rng(7)
n = int(SR * (LENGTH + 0.5))
L, R = np.zeros(n), np.zeros(n)


def midi(note: float) -> float:
    return 440.0 * 2 ** ((note - 69) / 12)


def add(sig: np.ndarray, at: float, gain: float = 1.0, pan: float = 0.0) -> None:
    i = int(at * SR)
    if i >= n:
        return
    sig = sig[: n - i] * gain
    L[i : i + len(sig)] += sig * np.sqrt((1 - pan) / 2)
    R[i : i + len(sig)] += sig * np.sqrt((1 + pan) / 2)


def env(length: float, decay: float, attack: float = 0.003) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    return np.minimum(t / attack, 1) * np.exp(-t / decay)


def lowpass(sig: np.ndarray, width: int) -> np.ndarray:
    return np.convolve(sig, np.hanning(width) / np.hanning(width).sum(), mode="same") if width > 1 else sig


def kick() -> np.ndarray:
    t = np.arange(int(0.35 * SR)) / SR
    freq = 45 + 85 * np.exp(-t / 0.035)
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * env(0.35, 0.16)


def clap() -> np.ndarray:
    noise = rng.standard_normal(int(0.2 * SR))
    body = noise - lowpass(noise, 9)  # strip the lows
    return lowpass(body, 3) * (env(0.2, 0.07) + 0.6 * np.roll(env(0.2, 0.01), int(0.012 * SR)))


def hat(decay: float = 0.03) -> np.ndarray:
    noise = rng.standard_normal(int(0.12 * SR))
    return (noise - lowpass(noise, 5)) * env(0.12, decay, 0.001)


def pluck(note: int, length: float = 0.45, decay: float = 0.16) -> np.ndarray:
    """Kalimba-ish: a sine with a bright inharmonic partial that dies fast."""
    t = np.arange(int(length * SR)) / SR
    f = midi(note)
    return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 4.07 * t) * np.exp(-t / 0.03)) * env(length, decay)


def bass(note: int, length: float) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    f = midi(note)
    tone = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t) + 0.1 * np.sin(2 * np.pi * 3 * f * t)
    return tone * env(length, length * 0.7, 0.008)


def pad(notes: list[int], length: float) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    tone = sum(((2 * ((midi(m) * (1 + d) * t) % 1) - 1) for m in notes for d in (-0.004, 0.004)))
    swell = np.minimum(t / 0.4, 1) * np.minimum((length - t) / 0.4, 1)
    return lowpass(tone, 60) * swell / len(notes)


def noise_sweep(length: float, rising: bool) -> np.ndarray:
    """Riser / whoosh: noise whose brightness and level move over `length`."""
    noise, out, chunk = rng.standard_normal(int(length * SR)), np.zeros(int(length * SR)), 2048
    for s in range(0, len(noise), chunk):
        p = s / len(noise) if rising else 1 - abs(2 * s / len(noise) - 1)
        out[s : s + chunk] = lowpass(noise[s : s + chunk + 200], int(60 - 55 * p) | 1)[: len(out[s : s + chunk])]
    shape = np.linspace(0, 1, len(out)) ** 2 if rising else np.sin(np.linspace(0, np.pi, len(out)))
    return out * shape


# D major, one chord per bar: D – A – Bm – G for MoodFood; Bm – G – D – A for KitchenCircle (same key, new colour).
MOOD = [(50, [62, 66, 69, 74]), (45, [61, 64, 69, 73]), (47, [62, 66, 71, 74]), (43, [62, 67, 71, 74])]
KC = [(47, [62, 66, 71, 74]), (43, [62, 67, 71, 74]), (50, [62, 66, 69, 74]), (45, [61, 64, 69, 73])]
ARP = [0, 2, 1, 3, 2, 1, 3, 2]  # chord-tone order for the 8th-note arpeggio


def chords_at(t: float):
    prog = KC if t >= DROP else MOOD
    return prog[int(t // 2) % 4]


steps = np.arange(0, END, BEAT / 2)  # 16th-note grid up to the end card
for t in steps:
    beat, sixteenth = t / BEAT, round((t % BEAT) / (BEAT / 2))
    root, tones = chords_at(t)
    in_break, in_hook = BREAK <= t < DROP, t < CUTS[0]
    full = t >= DROP
    if sixteenth == 0 and not in_hook and not in_break:
        add(kick(), t, 0.7)
        if int(beat) % 2 == 1:
            add(clap(), t, 0.28 if full else 0.22, 0.1)
    if sixteenth == 1 and not in_hook and not (in_break and t > DROP - 2):
        add(hat(), t, 0.08 if full else 0.06, -0.3)
    if full and sixteenth == 1 and int(beat) % 4 == 3:
        add(hat(0.08), t, 0.05, 0.4)  # open hat lift every bar
    # Arpeggio in 8ths: from the start, an octave higher in the KitchenCircle half.
    if sixteenth == 0 or (full and int(beat * 2) % 2 == 1 and sixteenth == 1):
        idx = ARP[int(beat * 2) % 8]
        add(pluck(tones[idx] + (12 if full else 0)), t, 0.16 if not in_hook else 0.12, -0.35 + 0.7 * (idx / 3))
    # Bass on the beat (offbeat push in the full groove), silent in the hook and the break.
    if not in_hook and not in_break and sixteenth == 0:
        add(bass(root - 12 if root > 45 else root, BEAT * 0.9), t, 0.32)
    if full and not in_break and sixteenth == 1 and int(beat) % 2 == 1:
        add(bass(root, BEAT * 0.4), t, 0.18)

for bar in np.arange(0, END, 2.0):
    root, tones = chords_at(bar)
    add(pad(tones[:3], 2.0), bar, 0.10 if BREAK <= bar < DROP else 0.06)

# Hook hit on "Again.", the riser into the switch, the drop, and whooshes on every other cut.
add(kick(), 2.5, 0.8)
add(pad([62, 66, 69], 0.5) * 2, 2.5, 0.15)
add(noise_sweep(DROP - BREAK - 0.5, rising=True), BREAK + 0.5, 0.4)
add(kick(), DROP, 0.75)
add(clap(), DROP, 0.35)
for cut in CUTS:
    if cut not in (BREAK, DROP):
        add(noise_sweep(0.5, rising=False), cut - 0.3, 0.05, 0.2 if cut % 2 else -0.2)

# End card: the tonic rings out over one big hit.
add(kick(), END, 0.9)
for i, m in enumerate([50, 62, 66, 69, 74, 78]):
    add(pluck(m, 4.0, decay=1.4), END + i * 0.03, 0.12, -0.5 + i * 0.2)
add(pad([62, 66, 69, 74], 4.0), END, 0.2)


def reverb(sig: np.ndarray, seconds: float = 1.2, wet: float = 0.18) -> np.ndarray:
    ir_len = int(seconds * SR)
    ir = rng.standard_normal(ir_len) * np.exp(-np.arange(ir_len) / SR / (seconds / 5))
    ir = lowpass(ir, 7)
    ir /= np.sqrt((ir**2).sum())
    size = 1 << int(np.ceil(np.log2(len(sig) + ir_len)))
    tail = np.fft.irfft(np.fft.rfft(sig, size) * np.fft.rfft(ir, size), size)[: len(sig)]
    return sig + wet * tail


L, R = reverb(L), reverb(R)
mix = np.stack([L, R], axis=1)[: int(LENGTH * SR)]
mix[-int(1.2 * SR) :] *= np.linspace(1, 0, int(1.2 * SR))[:, None] ** 1.5  # fade out under the CTA
mix = np.tanh(mix / np.abs(mix).max() * 1.4) / np.tanh(1.4) * 0.89  # gentle saturation, ~-1 dBFS peak

out = Path(__file__).resolve().parent.parent / "public" / "audio" / "music.wav"
out.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(out), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print(f"wrote {out} ({LENGTH}s)")

"""Original music for the ads (src/ads), synthesised with numpy: nothing to license.

Composes to the edit: reads the scene plan the compositions use (src/ads/plan.json: scene names and lengths in
beats) and an arrangement per ad (which scenes are sparse, building, grooving or full). 120 BPM, so every cut lands
on a beat. Writes public/audio/<ad>-music.wav.
Usage: <python with numpy> scripts/score.py bridge|agent
"""
import json
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
BEAT = 0.5
HERE = Path(__file__).resolve().parent.parent
rng = np.random.default_rng(11)


def midi(note: float) -> float:
    return 440.0 * 2 ** ((note - 69) / 12)


def env(length: float, decay: float, attack: float = 0.003) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    return np.minimum(t / attack, 1) * np.exp(-t / decay)


def lowpass(sig: np.ndarray, width: int) -> np.ndarray:
    return np.convolve(sig, np.hanning(width) / np.hanning(width).sum(), mode="same") if width > 1 else sig


def kick(punch: float = 1.0) -> np.ndarray:
    t = np.arange(int(0.4 * SR)) / SR
    freq = 42 + 95 * punch * np.exp(-t / 0.03)
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * env(0.4, 0.18)


def clap() -> np.ndarray:
    noise = rng.standard_normal(int(0.22 * SR))
    body = noise - lowpass(noise, 9)
    return lowpass(body, 3) * (env(0.22, 0.08) + 0.6 * np.roll(env(0.22, 0.01), int(0.012 * SR)))


def hat(decay: float = 0.03) -> np.ndarray:
    noise = rng.standard_normal(int(0.12 * SR))
    return (noise - lowpass(noise, 5)) * env(0.12, decay, 0.001)


def keys(note: int, length: float = 0.9, decay: float = 0.45) -> np.ndarray:
    """Soft electric-piano tone: fundamental, a gentle octave and a fast bell partial."""
    t = np.arange(int(length * SR)) / SR
    f = midi(note)
    tone = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2 * f * t) + 0.2 * np.sin(2 * np.pi * f * 3.98 * t) * np.exp(-t / 0.05)
    return tone * env(length, decay, 0.006)


def pluck(note: int, length: float = 0.45, decay: float = 0.15) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    f = midi(note)
    return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 4.07 * t) * np.exp(-t / 0.03)) * env(length, decay)


def bass(note: int, length: float) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    f = midi(note)
    tone = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t) + 0.1 * np.sin(2 * np.pi * 3 * f * t)
    return np.tanh(tone * 1.4) * env(length, length * 0.7, 0.008)


def pad(notes: list[int], length: float) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    tone = sum(((2 * ((midi(m) * (1 + d) * t) % 1) - 1) for m in notes for d in (-0.005, 0.005)))
    swell = np.minimum(t / 0.5, 1) * np.minimum((length - t) / 0.5, 1)
    return lowpass(tone, 70) * swell / len(notes)


def sweep(length: float, rising: bool) -> np.ndarray:
    noise, out, chunk = rng.standard_normal(int(length * SR)), np.zeros(int(length * SR)), 2048
    for s in range(0, len(noise), chunk):
        p = s / len(noise) if rising else 1 - abs(2 * s / len(noise) - 1)
        out[s : s + chunk] = lowpass(noise[s : s + chunk + 200], int(60 - 55 * p) | 1)[: len(out[s : s + chunk])]
    shape = np.linspace(0, 1, len(out)) ** 2 if rising else np.sin(np.linspace(0, np.pi, len(out)))
    return out * shape


def reverb(sig: np.ndarray, seconds: float = 1.6, wet: float = 0.22) -> np.ndarray:
    ir_len = int(seconds * SR)
    ir = rng.standard_normal(ir_len) * np.exp(-np.arange(ir_len) / SR / (seconds / 5))
    ir = lowpass(ir, 7)
    ir /= np.sqrt((ir**2).sum())
    size = 1 << int(np.ceil(np.log2(len(sig) + ir_len)))
    return sig + wet * np.fft.irfft(np.fft.rfft(sig, size) * np.fft.rfft(ir, size), size)[: len(sig)]


# Progressions (root, chord tones), one chord per bar of 2 s.
MINOR = [(50, [62, 65, 69, 72]), (46, [62, 65, 70, 74]), (41, [60, 65, 69, 72]), (48, [60, 64, 67, 72])]   # Dm Bb F C
LIFT = [(41, [60, 65, 69, 72]), (48, [60, 64, 67, 72]), (50, [62, 65, 69, 74]), (46, [62, 65, 70, 74])]    # F C Dm Bb
BRIGHT = [(45, [61, 64, 69, 73]), (40, [59, 64, 68, 71]), (42, [61, 66, 69, 73]), (38, [62, 66, 69, 74])]  # A E F#m D

# Per ad: the energy of each scene, the progression, and where the big hits go.
ARRANGEMENTS = {
    "bridge": {"energy": {"Hook": "sparse", "Islands": "sparse", "Fatigue": "build", "Bridge": "drop", "Home": "groove",
                          "Mood": "groove", "Orders": "full", "Memory": "full", "End": "end"},
               "prog": {"sparse": MINOR, "build": MINOR, "drop": LIFT, "groove": LIFT, "full": LIFT, "end": LIFT}},
    "agent": {"energy": {"Hook": "build", "Answer": "groove", "KnowsYou": "groove", "Unsure": "full", "Order": "full",
                         "Voice": "break", "Household": "full", "End": "end"},
              "prog": {"build": BRIGHT, "groove": BRIGHT, "full": BRIGHT, "break": BRIGHT, "drop": BRIGHT, "end": BRIGHT}},
    "flat": {"energy": {"Sunday": "sparse", "Chat": "build", "Monday": "break", "Download": "drop", "Diets": "groove",
                        "Week": "groove", "Cook": "full", "Groceries": "full", "Friday": "full", "End": "end"},
             "prog": {"sparse": LIFT, "build": LIFT, "break": MINOR, "drop": BRIGHT, "groove": BRIGHT, "full": BRIGHT, "end": BRIGHT}},
}


def main(ad: str) -> None:
    scenes, at = [], 0.0
    for name, beats in json.loads((HERE / "src" / "ads" / "plan.json").read_text())[ad]:
        scenes.append({"name": name, "start": at})
        at += beats * BEAT
    length = at
    arr = ARRANGEMENTS[ad]
    n = int(SR * (length + 2))
    L, R = np.zeros(n), np.zeros(n)

    def add(sig: np.ndarray, at: float, gain: float = 1.0, pan: float = 0.0) -> None:
        i = int(at * SR)
        if i >= n:
            return
        sig = sig[: n - i] * gain
        L[i : i + len(sig)] += sig * np.sqrt((1 - pan) / 2)
        R[i : i + len(sig)] += sig * np.sqrt((1 + pan) / 2)

    def scene_at(t: float) -> dict:
        return next(s for s in reversed(scenes) if s["start"] <= t + 1e-6)

    end_at = next(s["start"] for s in scenes if arr["energy"][s["name"]] == "end")
    arp = [0, 2, 1, 3, 2, 1, 3, 2]
    for t in np.arange(0, end_at, BEAT / 2):
        e = arr["energy"][scene_at(t)["name"]]
        prog = arr["prog"][e]
        root, tones = prog[int(t // 2) % 4]
        beat, sixteenth = t / BEAT, round((t % BEAT) / (BEAT / 2))
        drums = e in ("groove", "full", "drop")
        if sixteenth == 0 and (drums or (e == "build" and int(beat) % 2 == 0)):
            add(kick(1.1 if e == "full" else 1.0), t, 0.75 if e != "build" else 0.5)
        if drums and sixteenth == 0 and int(beat) % 2 == 1:
            add(clap(), t, 0.3 if e == "full" else 0.24, 0.1)
        if sixteenth == 1 and e in ("groove", "full", "build", "drop"):
            add(hat(), t, 0.09 if e == "full" else 0.06, -0.3)
        if e == "full" and sixteenth == 1 and int(beat) % 4 == 3:
            add(hat(0.09), t, 0.05, 0.4)
        # Keys on every beat in quiet scenes (sustained), an 8th-note pluck arpeggio once it grooves.
        if e in ("sparse", "break") and sixteenth == 0:
            add(keys(tones[arp[int(beat) % 8]] , 1.2, 0.6), t, 0.16 if e == "sparse" else 0.12, -0.3 + 0.6 * (int(beat) % 3) / 2)
        elif sixteenth == 0 or (e == "full" and int(beat * 2) % 2 == 1 and sixteenth == 1):
            idx = arp[int(beat * 2) % 8]
            add(pluck(tones[idx] + (12 if e == "full" else 0)), t, 0.15, -0.35 + 0.7 * (idx / 3))
        if drums and sixteenth == 0:
            add(bass(root - 12 if root > 45 else root, BEAT * 0.9), t, 0.34)
        if e == "full" and sixteenth == 1 and int(beat) % 2 == 1:
            add(bass(root, BEAT * 0.4), t, 0.18)
    for bar in np.arange(0, end_at, 2.0):
        e = arr["energy"][scene_at(bar)["name"]]
        root, tones = arr["prog"][e][int(bar // 2) % 4]
        add(pad(tones[:3], 2.0), bar, 0.12 if e in ("sparse", "break", "build") else 0.07)

    # Risers into the drop / the full sections, soft whooshes on the other cuts.
    for i, s in enumerate(scenes[1:], 1):
        e, prev = arr["energy"][s["name"]], arr["energy"][scenes[i - 1]["name"]]
        if e in ("drop", "full", "end") and prev in ("sparse", "build", "break", "groove") and e != prev:
            rise = min(2.0, s["start"] - scenes[i - 1]["start"])
            add(sweep(rise, rising=True), s["start"] - rise, 0.32)
            add(kick(1.3), s["start"], 0.85)
            add(clap(), s["start"], 0.32)
        else:
            add(sweep(0.5, rising=False), s["start"] - 0.3, 0.05, 0.2 if i % 2 else -0.2)

    # End card: one big hit and the tonic ringing out.
    root, tones = arr["prog"]["end"][0]
    add(kick(1.3), end_at, 0.95)
    for i, m in enumerate([root, *[x + 12 for x in tones]]):
        add(pluck(m, 4.5, decay=1.5), end_at + i * 0.03, 0.12, -0.5 + i * 0.2)
    add(pad(tones, 4.5), end_at, 0.22)

    L, R = reverb(L), reverb(R)
    mix = np.stack([L, R], axis=1)[: int(length * SR)]
    fade = int(1.2 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    mix = np.tanh(mix / np.abs(mix).max() * 1.4) / np.tanh(1.4) * 0.89
    out = HERE / "public" / "audio" / f"{ad}-music.wav"
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
    print(f"wrote {out} ({length:.1f}s, {len(scenes)} scenes)")


if __name__ == "__main__":
    main(sys.argv[1])

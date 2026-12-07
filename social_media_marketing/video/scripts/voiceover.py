"""Generates a voice-over with ElevenLabs, one file per line of a script (default src/voiceover.json, the reel's).

Writes public/audio/<prefix>-NN.mp3 (gitignored; prefix "vo" by default) and <script>.timing.json beside the script
(each line's duration; the reel's is src/voiceover.timing.json). Needs ELEVENLABS_API_KEY in .env (gitignored) or the
environment. Usage: python3 scripts/voiceover.py [--script src/ads/bridge.voice.json] [--prefix bridge] [--voice <id>]
"""
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

here = Path(__file__).resolve().parent.parent
out = here / "public" / "audio"
arg = lambda name, default: sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default  # noqa: E731
script_path = here / arg("--script", "src/voiceover.json")
prefix = arg("--prefix", "vo")
script = json.loads(script_path.read_text())
timing_path = script_path.with_name(script_path.stem.replace(".voice", "") + ".timing.json") if script_path.name != "voiceover.json" \
    else here / "src" / "voiceover.timing.json"


def api_key() -> str:
    env = here / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("ELEVENLABS_API_KEY="):
                return line.split("=", 1)[1].strip()
    return os.environ["ELEVENLABS_API_KEY"]


def duration(path: Path) -> float:
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True, check=True)
    return float(probe.stdout.strip())


VOICE_LUFS = -16.0


def loudness(path: Path) -> float:
    meter = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", str(path), "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True)
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", meter.stderr)[-1])


def trim(raw: Path, path: Path) -> None:
    """Cuts the silence ElevenLabs pads around each line (so the reel can time lines to the frame) and levels it to VOICE_LUFS.

    Lines are too short for loudnorm's one pass to land, so this measures and applies the gain, with a limiter on peaks.
    """
    edge = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04"
    cut = raw.with_suffix(".cut.wav")
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(raw), "-af", f"{edge},areverse,{edge},areverse", str(cut)], check=True)
    gain = VOICE_LUFS - loudness(cut)
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(cut), "-af", f"volume={gain:.2f}dB,alimiter=limit=0.89:level=false",
                    "-c:a", "libmp3lame", "-b:a", "192k", str(path)], check=True)
    raw.unlink()
    cut.unlink()


def main() -> None:
    voice = sys.argv[sys.argv.index("--voice") + 1] if "--voice" in sys.argv else script["voice"]["id"]
    out.mkdir(parents=True, exist_ok=True)
    key, lines, manifest = api_key(), script["lines"], []
    for i, line in enumerate(lines):
        body = {
            "text": line["text"],
            "model_id": script["model"],
            # Neighbouring lines keep the read flowing like one take.
            "previous_text": " ".join(l["text"] for l in lines[:i]) or None,
            "next_text": " ".join(l["text"] for l in lines[i + 1:]) or None,
            "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.35, "use_speaker_boost": True, "speed": 1.05},
        }
        req = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
            data=json.dumps(body).encode(), headers={"xi-api-key": key, "Content-Type": "application/json"},
        )
        raw, path = out / f"{prefix}-{i:02d}.raw.mp3", out / f"{prefix}-{i:02d}.mp3"
        with urllib.request.urlopen(req) as res:
            raw.write_bytes(res.read())
        trim(raw, path)
        manifest.append({"scene": line["scene"], "file": f"audio/{path.name}", "seconds": round(duration(path), 3)})
        print(f"{path.name}  {manifest[-1]['seconds']:5.2f}s  {line['text']}")
    timing_path.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()

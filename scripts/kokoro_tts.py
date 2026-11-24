"""kokoro_tts.py <text_file> <out.wav> <voice> — free local fallback voice (Kokoro, Apache-2.0).

Used only when Gemini TTS is unavailable. Speaks the script phrase by phrase with small pace
changes (questions slower, the rest a touch faster) and short pauses, which sounds less robotic
than one long read. Model files live in .cache/kokoro (the workflow downloads them).
"""
import re, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

text_file, out, voice = sys.argv[1], sys.argv[2], sys.argv[3]
model_dir = Path(__file__).resolve().parent.parent / ".cache" / "kokoro"
k = Kokoro(str(model_dir / "kokoro-v1.0.int8.onnx"), str(model_dir / "voices-v1.0.bin"))
lang = "en-gb" if voice.startswith("b") else "en-us"
SR = 24000

text = Path(text_file).read_text().strip()
phrases = [p.strip() for p in re.split(r"(?<=[.?!])\s+", text) if p.strip()]
audio = [np.zeros(int(SR * 0.2), np.float32)]
for p in phrases:
    speed = 1.0 if p.endswith("?") else 1.07
    a, _ = k.create(p, voice=voice, speed=speed, lang=lang)
    audio += [a, np.zeros(int(SR * (0.35 if p.endswith("?") else 0.28)), np.float32)]
audio.append(np.zeros(int(SR * 0.4), np.float32))
sf.write(out, np.concatenate(audio), SR, subtype="PCM_16")

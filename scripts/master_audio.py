"""Master the audio of a rendered promo to the house loudness target (runs between render and check H3).

Remotion mixes sources at the gains in the scene, so the output loudness depends on the source files.
Measures EBU R128 loudness, applies an exact linear gain to -14 LUFS integrated with a true-peak limiter
at -1.5 dBTP, re-measures and corrects once, and copies the video stream untouched (no re-encode).
(ffmpeg's two-pass loudnorm silently falls back to dynamic mode and can miss the target by 2-3 LU.)

Usage:
  python master_audio.py in.mp4 out.mp4 [--target -14] [--tp -1.5]
Exit: 0 ok, 2 could not run.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys


def find_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found. Install it, or run: python -m pip install --user imageio-ffmpeg")


def run(cmd):
    return subprocess.run([cmd[0], "-nostdin"] + cmd[1:], capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=900)


def measure(ff: str, path: str, af: str = "") -> dict:
    chain = (af + "," if af else "") + "loudnorm=print_format=json"
    err = run([ff, "-hide_banner", "-nostats", "-i", path, "-af", chain, "-f", "null", "-"]).stderr
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        return {}
    j = json.loads(m.group(0))
    return {"i": float(j["input_i"]), "tp": float(j["input_tp"])}


def chain_for(gain_db: float, ceiling: float) -> str:
    # Exact linear gain, then a peak limiter (only acts on peaks above the ceiling).
    # The limiter runs at 4x the sample rate (192 kHz) so it also catches "true peaks" that
    # fall between samples; a plain 48 kHz limiter misses those and the file can clip on phones.
    limit = 10 ** (ceiling / 20)
    return (f"aresample=192000,volume={gain_db:.2f}dB,"
            f"alimiter=limit={limit:.4f}:attack=5:release=50:level=disabled,aresample=48000")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--target", type=float, default=-14.0)
    p.add_argument("--tp", type=float, default=-1.5)
    a = p.parse_args()
    ff = find_ffmpeg()

    m0 = measure(ff, a.src)
    if not m0:
        print("could not measure loudness (no audio stream?)", file=sys.stderr)
        sys.exit(2)
    # Pass 1: gain to target. Pass 2: the limiter can shave a little loudness, so correct once.
    gain = a.target - m0["i"]
    m1 = measure(ff, a.src, chain_for(gain, a.tp))
    if m1 and abs(m1["i"] - a.target) > 0.3:
        gain += a.target - m1["i"]
    # AAC encoding can still push peaks a little above the limiter ceiling, so measure the real
    # encoded file and lower the ceiling by the overshoot (at most 3 tries).
    ceiling = a.tp
    for _ in range(3):
        res = run([ff, "-hide_banner", "-y", "-i", a.src, "-c:v", "copy", "-af", chain_for(gain, ceiling),
                   "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", a.dst])
        if res.returncode != 0:
            print(res.stderr[-2000:], file=sys.stderr)
            sys.exit(2)
        got = measure(ff, a.dst)
        if not got or got["tp"] <= a.tp:
            break
        ceiling -= (got["tp"] - a.tp) + 0.2
    out = measure(ff, a.dst)
    print(f"mastered {a.src} ({m0['i']:.2f} LUFS) -> {a.dst} ({out.get('i', float('nan')):.2f} LUFS, "
          f"TP {out.get('tp', float('nan')):.2f} dBTP, gain {gain:+.2f} dB)")


if __name__ == "__main__":
    main()

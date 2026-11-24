"""Hard checks H1-H3 for a rendered promo MP4 (adonisbuilds verifier).

H1  1080x1920, 30 fps, H.264 video, AAC audio, file size <= --max-mb (default 250 MB)
H2  duration within [--min, --max] seconds (max never above 140)
H3  integrated loudness between -16 and -12 LUFS, and true peak at or below -1.0 dBTP

Usage:
  python check_render.py out/video.mp4 [--min 15] [--max 45] [--max-mb 250] [--json]

Needs ffmpeg. Uses ffmpeg on PATH, or falls back to the imageio-ffmpeg package
(python -m pip install --user imageio-ffmpeg). ffprobe is optional.
Exit code: 0 = all pass, 1 = a check failed, 2 = could not run.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys

WIDTH, HEIGHT, FPS = 1080, 1920, 30
HARD_MAX = 140.0
LUFS_LOW, LUFS_HIGH = -16.0, -12.0
TP_MAX = -1.0  # dBTP; above this, peaks can clip after platform re-encoding
DEFAULT_MAX_MB = 250.0  # conservative TikTok ceiling; IG/X allow more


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
    # -nostdin + DEVNULL: ffmpeg otherwise waits for keyboard input in non-interactive shells
    cmd = [cmd[0], "-nostdin"] + cmd[1:]
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                          stdin=subprocess.DEVNULL, timeout=600)


def probe(ffmpeg: str, path: str) -> dict:
    """Read stream info from `ffmpeg -i` (works without ffprobe)."""
    err = run([ffmpeg, "-hide_banner", "-i", path]).stderr
    info = {"vcodec": None, "acodec": None, "width": None, "height": None, "fps": None, "duration": None}
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", err)
    if m:
        h, mi, s = m.groups()
        info["duration"] = int(h) * 3600 + int(mi) * 60 + float(s)
    v = re.search(r"Stream #\S+.*?: Video: (\w+).*?, (\d{2,5})x(\d{2,5})[ ,\[]", err)
    if v:
        info["vcodec"], info["width"], info["height"] = v.group(1), int(v.group(2)), int(v.group(3))
    f = re.search(r"Video:.*?, ([\d.]+) fps", err)
    if f:
        info["fps"] = float(f.group(1))
    a = re.search(r"Stream #\S+.*?: Audio: (\w+)", err)
    if a:
        info["acodec"] = a.group(1)
    return info


def loudness(ffmpeg: str, path: str):
    err = run([ffmpeg, "-hide_banner", "-nostats", "-i", path, "-af",
               "loudnorm=print_format=json", "-f", "null", "-"]).stderr
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        return None
    try:
        j = json.loads(m.group(0))
        return float(j["input_i"]), float(j["input_tp"])
    except (ValueError, KeyError):
        return None


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("video")
    p.add_argument("--min", type=float, default=0.0, help="template minimum seconds")
    p.add_argument("--max", type=float, default=HARD_MAX, help="template maximum seconds (capped at 140)")
    p.add_argument("--max-mb", type=float, default=DEFAULT_MAX_MB, help="max file size in MB")
    p.add_argument("--json", action="store_true")
    a = p.parse_args()

    ffmpeg = find_ffmpeg()
    info = probe(ffmpeg, a.video)
    if info["duration"] is None:
        print(f"Could not read {a.video} (missing or not a video).", file=sys.stderr)
        sys.exit(2)
    loud = loudness(ffmpeg, a.video) if info["acodec"] else None
    lufs, tp = loud if loud else (None, None)
    max_s = min(a.max, HARD_MAX)

    checks = []
    size_mb = os.path.getsize(a.video) / (1024 * 1024)
    h1_ok = (info["width"] == WIDTH and info["height"] == HEIGHT and info["fps"] is not None
             and abs(info["fps"] - FPS) < 0.05 and info["vcodec"] == "h264" and info["acodec"] == "aac"
             and size_mb <= a.max_mb)
    checks.append(("H1", h1_ok, f"{info['width']}x{info['height']} @ {info['fps']} fps, "
                                f"video={info['vcodec']}, audio={info['acodec']}, {size_mb:.1f} MB "
                                f"(need {WIDTH}x{HEIGHT} @ {FPS}, h264, aac, <= {a.max_mb:g} MB)"))
    h2_ok = a.min <= info["duration"] <= max_s
    checks.append(("H2", h2_ok, f"duration {info['duration']:.2f}s (need {a.min:g}-{max_s:g}s)"))
    h3_ok = lufs is not None and LUFS_LOW <= lufs <= LUFS_HIGH and tp is not None and tp <= TP_MAX
    checks.append(("H3", h3_ok, f"loudness {lufs if lufs is not None else 'n/a'} LUFS, true peak "
                                f"{tp if tp is not None else 'n/a'} dBTP "
                                f"(need {LUFS_LOW:g} to {LUFS_HIGH:g} LUFS, peak <= {TP_MAX:g} dBTP)"))

    passed = all(ok for _, ok, _ in checks)
    if a.json:
        print(json.dumps({"file": a.video, "pass": passed,
                          "checks": [{"id": i, "pass": ok, "detail": d} for i, ok, d in checks]}, indent=2))
    else:
        for i, ok, d in checks:
            print(f"{'PASS' if ok else 'FAIL'}  {i}  {d}")
        print("ALL PASS" if passed else "FAILED")
    sys.exit(0 if passed else 1)


if __name__ == "__main__":
    main()

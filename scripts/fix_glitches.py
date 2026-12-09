#!/usr/bin/env python3
"""fix_glitches.py — find and repair single garbled frames in a Remotion render.

Why (6 Dec): when Remotion renders several frames at once, Chrome now and then draws one frame wrong (the outro's
lens smeared into strips of hair, a caption repeated in tiles). One tab at a time is clean but far too slow.

A glitched frame (or two in a row) looks very different from the frame before AND the frame after, while those two
(compared band by band since 9 Dec: Kobi vanishing for one frame only changes the bottom third)
look alike. Real motion never does that: across a cut, a wipe or a pop-in, the frames on either side of a frame
differ at least as much as the frame does from each of them. Such a frame is replaced by the one before it
(1/30 s, invisible). Prints JSON: {"repaired": [frame numbers], "frames": n}.

  python3 scripts/fix_glitches.py in.mp4 out.mp4      (out = in re-encoded only when something was repaired)
"""
import json
import shutil
import subprocess
import sys

W, H = 135, 240
JUMP = 12      # mean grey-level difference (0–255) that counts as a big change between two frames
RATIO = 0.6    # the frames around it must be this much closer to each other than to it


def frames(path):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-vf", f"scale={W}:{H},format=gray", "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout
    n = W * H
    return [raw[i:i + n:3] for i in range(0, len(raw) - n + 1, n)]


BANDS = 4      # the frame is compared band by band (top to bottom), so a glitch in one part is not diluted by the rest


def diff(a, b):
    # 9 Dec: a frame where only Kobi vanished (bottom third) changed the whole frame by ~8, under JUMP, and was missed.
    # Each band is compared on its own and the biggest change counts.
    step = len(a) // BANDS
    return max(sum(abs(x - y) for x, y in zip(a[k * step:(k + 1) * step], b[k * step:(k + 1) * step])) / step for k in range(BANDS))


def find(F):
    bad = []
    i = 1
    while i < len(F) - 1:
        hit = 0
        for run in (1, 2):
            if i + run >= len(F):
                continue
            din, dout, span = diff(F[i - 1], F[i]), diff(F[i + run - 1], F[i + run]), diff(F[i - 1], F[i + run])
            if din > JUMP and dout > JUMP and span < RATIO * min(din, dout):
                hit = run
                break
        if hit:
            bad.extend(range(i, i + hit))
            i += hit
        else:
            i += 1
    return bad


def main():
    src, dst = sys.argv[1], sys.argv[2]
    F = frames(src)
    bad = find(F)
    if bad:
        # each run of glitched frames is replaced by the good frame just before it
        runs, start = [], bad[0]
        for a, b in zip(bad, bad[1:] + [None]):
            if b != a + 1:
                runs.append((start, a))
                start = b
        # freezeframes takes the replacement frame from a 2nd input: the same video, split once per run
        k = len(runs)
        graph = [f"[0:v]split={k + 1}[v0]" + "".join(f"[r{j}]" for j in range(1, k + 1))]
        graph += [f"[v{j - 1}][r{j}]freezeframes=first={a}:last={b}:replace={a - 1}[v{j}]" for j, (a, b) in enumerate(runs, 1)]
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", src, "-filter_complex", ";".join(graph), "-map", f"[v{k}]", "-map", "0:a?",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "copy", dst], check=True)
    elif src != dst:
        shutil.copyfile(src, dst)
    print(json.dumps({"repaired": bad, "frames": len(F)}))


if __name__ == "__main__":
    main()

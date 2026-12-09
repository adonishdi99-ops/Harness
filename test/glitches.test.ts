/**
 * scripts/fix_glitches.py (R1): a single garbled frame is found and replaced; real motion (a cut, a slide) is left alone.
 * Builds tiny test videos with ffmpeg, so it needs ffmpeg like the render does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ff = (...a: string[]) => execFileSync("ffmpeg", ["-nostdin", "-y", "-v", "error", ...a]);
const fix = (src: string, dst: string) => JSON.parse(execFileSync("python3", ["scripts/fix_glitches.py", src, dst], { encoding: "utf8" })) as { repaired: number[]; frames: number };

test("R1: a one-frame glitch is repaired; a hard cut and a sliding box are not touched", () => {
  const d = mkdtempSync(join(tmpdir(), "glitch-"));
  // 2 s grey with a box sliding right; a hard cut to dark at 1 s; frame 15 replaced by a striped mess
  ff("-f", "lavfi", "-i", "color=c=0xEEE9E0:s=270x480:r=30:d=2", "-vf",
    "drawbox=x='t*100':y=200:w=60:h=60:c=black:t=fill:enable='lt(t,1)',drawbox=x=0:y=0:w=270:h=480:c=0x222222:t=fill:enable='gte(t,1)'," +
    "drawgrid=w=12:h=6:t=6:c=0x8B5A2B:enable='eq(n,15)'", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(d, "in.mp4"));
  const r = fix(join(d, "in.mp4"), join(d, "out.mp4"));
  assert.equal(r.frames, 60);
  assert.deepEqual(r.repaired, [15]);
  assert.deepEqual(fix(join(d, "out.mp4"), join(d, "again.mp4")).repaired, [], "nothing left after the repair");
});

test("R1: a glitch in one part of the frame only (Kobi vanishing for a frame) is found too", () => {
  const d = mkdtempSync(join(tmpdir(), "glitch-"));
  // a dark figure in the bottom third that disappears on frame 20 only (9 Dec: the whole-frame average missed it)
  ff("-f", "lavfi", "-i", "color=c=0xEEE9E0:s=270x480:r=30:d=2", "-vf",
    "drawbox=x=95:y=362:w=80:h=110:c=0x2E7D5B:t=fill:enable='not(eq(n,20))',drawbox=x='20+t*20':y=60:w=40:h=40:c=black:t=fill",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", join(d, "in.mp4"));
  assert.deepEqual(fix(join(d, "in.mp4"), join(d, "out.mp4")).repaired, [20]);
});

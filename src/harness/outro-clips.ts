/**
 * outro-clips.ts — the outro picture, rendered once per outfit and reused by every video (Phase 5, 6 Dec).
 *
 * Why: the outro's ultra-wide lens is an SVG displacement filter, and Chrome sometimes draws it wrongly when
 * Remotion renders several frames at once (smeared strips of hair on ~1 outro frame in 4; one tab at a time =
 * every frame clean). So we render it one tab at a time, check every frame for a glitch, and save
 * public/_fx/outro-<outfit>.mp4. assets/voice/outro-clips.json records a fingerprint of everything the picture
 * depends on (OUTRO_INPUTS); a test fails if one of them changes and the clips weren't made again.
 *
 *   npx tsx src/harness/cli.ts outro-clips        (CHROME=/path/to/chrome when offline)
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { WARDROBE, type Outfit } from "../brand.ts";

const run = promisify(execFile);

/** Everything the outro picture depends on. Change one → run `cli.ts outro-clips` again. */
export const OUTRO_INPUTS = [
  "src/remotion/parts/Outro.tsx", "src/remotion/mascot/Mascot.tsx", "src/remotion/mascot/rig.ts", "src/remotion/fonts.ts",
  "src/brand.ts", "assets/voice/outro.json", "public/_fx/fisheye.png",
];
export const OUTRO_CLIPS_JSON = "assets/voice/outro-clips.json";
/** A frame that differs from the one before by more than this (mean luma difference, 0–255) is a glitch. Clean
 *  outro frames stay ≤ 12 (blinks, the text arriving); a smeared lens frame jumps to ~32. */
export const GLITCH_JUMP = 20;

export function outroFingerprint(root: string): string {
  const h = createHash("sha256");
  for (const f of OUTRO_INPUTS) h.update(f).update(readFileSync(join(root, f)));
  return h.digest("hex").slice(0, 16);
}

/** Per-frame difference from the previous frame (frame 0 = 0). */
export async function frameJumps(root: string, video: string): Promise<number[]> {
  const { stdout } = await run("ffmpeg", ["-nostdin", "-v", "error", "-i", video, "-vf",
    "scale=270:-1,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"],
  { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  return [0, ...[...stdout.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]))];
}

export async function makeOutroClips(root: string, chrome?: string): Promise<{ fingerprint: string; clips: { outfit: Outfit; file: string }[] }> {
  const outro = JSON.parse(readFileSync(join(root, "assets/voice/outro.json"), "utf8"));
  const clips: { outfit: Outfit; file: string }[] = [];
  for (const outfit of Object.keys(WARDROBE) as Outfit[]) {
    const file = `public/_fx/outro-${outfit}.mp4`, props = join(root, `public/_fx/.outro-${outfit}.json`);
    writeFileSync(props, JSON.stringify({ outfit, outro }));
    for (let attempt = 1; ; attempt++) {
      await run("npx", ["remotion", "render", "src/remotion/index.ts", "OutroClip", file, `--props=${props}`, "--concurrency=1",
        "--codec=h264", "--crf=20", "--x264-preset=slow", "--muted", "--log=error", ...(chrome ? [`--browser-executable=${chrome}`] : [])],
      { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
      const jumps = await frameJumps(root, file), bad = jumps.findIndex((j) => j > GLITCH_JUMP);
      if (bad < 0) break;
      if (attempt >= 3) throw new Error(`${file}: frame ${bad} looks glitched (jump ${jumps[bad].toFixed(1)}) in 3 renders`);
      console.error(`${file}: frame ${bad} glitched (jump ${jumps[bad].toFixed(1)}), rendering again`);
    }
    await run("rm", ["-f", props]);
    clips.push({ outfit, file });
    console.error(`ok ${file}`);
  }
  const data = { fingerprint: outroFingerprint(root), clips, note: "made by `npx tsx src/harness/cli.ts outro-clips`; see src/harness/outro-clips.ts" };
  writeFileSync(join(root, OUTRO_CLIPS_JSON), JSON.stringify(data, null, 1) + "\n");
  return data;
}

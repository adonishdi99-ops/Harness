/**
 * render.ts — scene.json → raw.mp4 (Remotion) → glitched frames repaired (R1) → video.mp4 (mastered to -14 LUFS) → H1–H3 check,
 * plus a ≤16 MB 720p preview (WhatsApp's video limit) and a thumbnail.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { statSync } from "node:fs";

const run = promisify(execFile);

export type RenderResult = {
  video: string;
  preview: string;
  thumbnail: string;
  check: { pass: boolean; checks: { id: string; pass: boolean; detail: string }[] };
};

export async function renderScene(opts: {
  root: string;
  scenePath: string;
  outDir: string;
  minSeconds: number;
  maxSeconds: number;
  chrome?: string;
  /** Remotion composition id; scenePath is passed to it as props. Default "Promo". */
  composition?: string;
}): Promise<RenderResult> {
  const raw = `${opts.outDir}/raw.mp4`;
  const video = `${opts.outDir}/video.mp4`;
  const preview = `${opts.outDir}/preview.mp4`;
  const thumbnail = `${opts.outDir}/thumb.jpg`;
  const big = { cwd: opts.root, maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60 * 1000 };

  const browser = opts.chrome ? [`--browser-executable=${opts.chrome}`] : [];
  await run(
    "npx",
    ["remotion", "render", "src/remotion/index.ts", opts.composition ?? "Promo", raw, `--props=${opts.scenePath}`, "--codec=h264", "--crf=18",
      "--x264-preset=veryfast", "--audio-codec=aac", "--log=error", ...browser],
    big,
  );
  // R1 (6 Dec): Chrome sometimes draws a frame wrong when Remotion renders several at once; such a frame is
  // swapped for the one before it (scripts/fix_glitches.py). Many of them = a broken render, not a hiccup: fail.
  const fixed = `${opts.outDir}/raw.fixed.mp4`;
  const g = JSON.parse((await run("python3", ["scripts/fix_glitches.py", raw, fixed], big)).stdout) as { repaired: number[]; frames: number };
  const r1 = { id: "R1", pass: g.repaired.length <= g.frames * 0.05,
    detail: g.repaired.length ? `repaired ${g.repaired.length} glitched frame(s) of ${g.frames}: ${g.repaired.slice(0, 20).join(", ")}${g.repaired.length > 20 ? "…" : ""}` : `no glitched frames in ${g.frames}` };
  await run("python3", ["scripts/master_audio.py", fixed, video], big);

  let check: RenderResult["check"];
  try {
    const { stdout } = await run("python3", ["scripts/check_render.py", video, "--min", String(opts.minSeconds), "--max", String(opts.maxSeconds), "--json"], big);
    check = JSON.parse(stdout);
  } catch (e) {
    const out = (e as { stdout?: string }).stdout;
    if (!out) throw e;
    check = JSON.parse(out); // exit code 1 = a check failed; the JSON still describes it
  }
  check = { pass: check.pass && r1.pass, checks: [...check.checks, r1] };

  // WhatsApp Cloud API caps video at 16 MB: 720p preview, bitrate stepped down if needed.
  for (const crf of [28, 32, 36]) {
    await run("ffmpeg", ["-nostdin", "-y", "-loglevel", "error", "-i", video, "-vf", "scale=720:-2", "-c:v", "libx264", "-preset", "veryfast",
      "-crf", String(crf), "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", preview], big);
    if (statSync(`${opts.root}/${preview}`).size < 15.5 * 1024 * 1024) break;
  }
  await run("ffmpeg", ["-nostdin", "-y", "-loglevel", "error", "-ss", "1.2", "-i", video, "-vframes", "1", "-vf", "scale=540:-2", thumbnail], big);
  return { video, preview, thumbnail, check };
}

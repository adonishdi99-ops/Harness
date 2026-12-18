/**
 * takes.ts — try several ways of saying something with the real voice, side by side.
 * Input: a text file, one take per line: "label | text". Output: each take as WAV, a
 * takes.json (with what Whisper heard, to catch a tag that got read out loud), and
 * takes.mp4: all takes in a row with the label on screen, for choosing by ear on a phone.
 * Every take is one Gemini request and counts toward the daily budget.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { geminiTts, readUsage, readWav, whisperWords, alignWords, stripTags, type VoiceConfig } from "./voice.ts";

const run = promisify(execFile);
export type Take = { label: string; text: string; direction?: string };

export function parseTakes(src: string): Take[] {
  return src.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
    // "label | text" or "label | direction | text" (direction = how to say it, overrides the config one)
    const f = l.split("|").map((x) => x.trim());
    if (f.length < 2 || f.length > 3 || f.some((x) => !x)) throw new Error(`take line needs "label | text" or "label | direction | text": ${l}`);
    return f.length === 2 ? { label: f[0], text: f[1] } : { label: f[0], direction: f[1], text: f[2] };
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function makeTakes(opts: { root: string; takes: Take[]; outDir: string; cfg: VoiceConfig; env?: Record<string, string | undefined>; gapMs?: number }) {
  const env = opts.env ?? process.env, out = join(opts.root, opts.outDir);
  mkdirSync(out, { recursive: true });
  const usagePath = join(opts.root, "memory/voice-usage.json"), usage = readUsage(usagePath);
  if (!env.GEMINI_API_KEY || !env.GROQ_API_KEY) throw new Error("GEMINI_API_KEY and GROQ_API_KEY are needed for takes");
  if (usage.requests + opts.takes.length > opts.cfg.maxRequestsPerDay)
    throw new Error(`${opts.takes.length} takes would pass today's Gemini budget (${usage.requests}/${opts.cfg.maxRequestsPerDay} used)`);
  const results = [];
  for (const [i, t] of opts.takes.entries()) {
    usage.requests++;
    writeFileSync(usagePath, JSON.stringify(usage) + "\n");
    // Free tier allows 3 requests per minute, so takes are spaced ~21 s apart.
    if (i > 0) await sleep(opts.gapMs ?? 21000);
    const wav = await geminiTts(t.text, opts.cfg, env.GEMINI_API_KEY, fetch, t.direction ?? opts.cfg.direction);
    const file = `${String(i + 1).padStart(2, "0")}-${t.label.replace(/[^\w-]/g, "_")}.wav`;
    writeFileSync(join(out, file), wav);
    const { rate, samples } = readWav(wav);
    const heard = await whisperWords(wav, opts.cfg.whisperModel, env.GROQ_API_KEY);
    const { words, match } = alignWords(stripTags(t.text), heard.words, samples.length / rate);
    // words: script words with Whisper times (for captions); heardWords: what Whisper itself heard, raw.
    results.push({ ...t, file, seconds: +(samples.length / rate).toFixed(2), heard: heard.text, match: +match.toFixed(2), words, heardWords: heard.words });
  }
  writeFileSync(join(out, "takes.json"), JSON.stringify(results, null, 1) + "\n");
  await comparisonVideo(out, results);
  return results;
}

/** One video: each take plays with its number and label on screen, 0.8 s of silence between. */
export async function comparisonVideo(dir: string, takes: { label: string; file: string; seconds: number }[]) {
  const font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
  const inputs: string[] = [], parts: string[] = [], draw: string[] = [];
  let t = 0;
  takes.forEach((k, i) => {
    inputs.push("-i", join(dir, k.file));
    parts.push(`[${i}:a]aresample=48000,apad=pad_dur=0.8[a${i}]`);
    const end = t + k.seconds + 0.8, lab = `${i + 1}  ${k.label}`.replace(/[:'\\]/g, " ");
    draw.push(`drawtext=fontfile=${font}:text='${lab}':fontsize=84:fontcolor=0xF1EDE4:x=(w-tw)/2:y=860:enable='between(t,${t.toFixed(2)},${end.toFixed(2)})'`);
    t = end;
  });
  const filter = `${parts.join(";")};${takes.map((_, i) => `[a${i}]`).join("")}concat=n=${takes.length}:v=0:a=1[a];color=c=0x1B1D1F:s=1080x1920:r=10:d=${t.toFixed(2)},${draw.join(",")}[v]`;
  await run("ffmpeg", ["-nostdin", "-y", "-loglevel", "error", ...inputs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]",
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-c:a", "aac", "-b:a", "160k", "-shortest", join(dir, "takes.mp4")], { maxBuffer: 16 * 1024 * 1024 });
}

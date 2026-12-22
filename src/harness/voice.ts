/**
 * voice.ts — script text → voiceover + timing data the video needs.
 *
 *   1. Speech: Gemini TTS (voice "Mako"). If Gemini is rate-limited, down, or we've used today's
 *      request budget, fall back to Kokoro (free, runs locally) and say so in the result.
 *   2. Word timings: Gemini doesn't report when each word is spoken, so Groq Whisper listens to the
 *      audio and returns word timestamps. We line those up with the script's own words.
 *   3. Check V1: the transcript must match the script (default ≥ 90% of words). This catches a
 *      TTS that skipped a line or mumbled. Check V3: nothing of the director's notes was read out loud
 *      (5 Dec, vid_0045: Gemini read "Kobi is a young dev explaining tech…" before the script, and V1 still
 *      passed, because V1 only asks whether the script was said, not whether anything else was). One retry.
 *   4. Lip-sync: Rhubarb turns the audio into mouth shapes (A–H, X) over time.
 *   5. Loudness envelope per video frame: drives the mascot's head nods and brow lifts.
 *
 * Output: <outDir>/voice.wav and <outDir>/voice.json (VoiceData below).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const run = promisify(execFile);
type FetchLike = typeof fetch;

export type VoiceConfig = {
  model: string;
  voiceName: string;
  kokoroVoice: string;
  maxRequestsPerDay: number;
  maxCharsPerRequest: number;
  minTranscriptMatch: number;
  whisperModel: string;
  requestTimeoutMs: number;
  /** Director's notes sent with every script (how to say it, never read aloud). Optional. */
  direction?: string;
};
export type Word = { w: string; start: number; end: number };
export type MouthCue = { start: number; end: number; value: string };
export type VoiceData = {
  provider: "gemini" | "kokoro" | "fake"; // fake = silent layout preview (explainer --preview), never posted
  voice: string;
  fallbackReason?: string;
  text: string;
  duration: number;
  words: Word[];
  transcript: string;
  transcriptMatch: number;
  mouthCues: MouthCue[];
  env: number[];
  checks: { id: string; pass: boolean; detail: string }[];
};

export const FPS = 30;
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GROQ_TRANSCRIBE = "https://api.groq.com/openai/v1/audio/transcriptions";

/* ------------------------------------------------------------------ text helpers */

/** Audio tags like [short pause] steer delivery but are not spoken: drop them for captions/alignment. */
export const stripTags = (s: string) => s.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();

const NUMBER_WORDS: Record<string, string> = {
  "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten",
};
/** Compare words loosely: case, punctuation and digits-vs-words don't matter. */
export const norm = (w: string) => {
  const s = w.toLowerCase().replace(/[^a-z0-9']/g, "").replace(/'/g, "");
  return NUMBER_WORDS[s] ?? s;
};

/* ------------------------------------------------------------------ WAV helpers */

export function pcm16ToWav(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Reads a mono/stereo 16-bit PCM WAV (what both TTS paths produce) into floats of the first channel. */
export function readWav(buf: Buffer): { rate: number; samples: Float32Array } {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let off = 12, rate = 0, channels = 1, bits = 16;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") { channels = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); bits = buf.readUInt16LE(off + 22); }
    if (id === "data") {
      if (bits !== 16) throw new Error(`expected 16-bit WAV, got ${bits}-bit`);
      const n = Math.floor(size / 2 / channels), out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(off + 8 + i * 2 * channels) / 32768;
      return { rate, samples: out };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

/** RMS loudness per video frame, scaled so the loud end (95th percentile) is 1. */
export function envelope(samples: Float32Array, rate: number, fps = FPS): number[] {
  const hop = Math.round(rate / fps), rms: number[] = [];
  for (let i = 0; i < samples.length; i += hop) {
    let s = 0; const end = Math.min(samples.length, i + hop);
    for (let j = i; j < end; j++) s += samples[j] * samples[j];
    rms.push(Math.sqrt(s / Math.max(1, end - i)));
  }
  const sorted = rms.filter((x) => x > 0).sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 1;
  return rms.map((x) => Math.round(Math.min(1, x / (p95 || 1)) * 1000) / 1000);
}

/* ------------------------------------------------------------------ daily budget */

/** Gemini's daily quotas reset at midnight Pacific time, so the counter keys on the Pacific date. */
export const pacificDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(d);

export function readUsage(path: string, today = pacificDate()): { date: string; requests: number } {
  try {
    const u = JSON.parse(readFileSync(path, "utf8"));
    return u.date === today ? u : { date: today, requests: 0 };
  } catch {
    return { date: today, requests: 0 };
  }
}

/* ------------------------------------------------------------------ Gemini TTS */

export class TtsUnavailable extends Error {}

/** Pulls every audio chunk out of a streamGenerateContent reply (a JSON array of chunks). */
export function parseGeminiAudio(body: unknown): { pcm: Buffer; rate: number } {
  const chunks = Array.isArray(body) ? body : [body];
  const parts: Buffer[] = [];
  let rate = 24000;
  for (const c of chunks as { candidates?: { content?: { parts?: { inlineData?: { data: string; mimeType?: string } }[] } }[] }[]) {
    for (const p of c.candidates?.[0]?.content?.parts ?? []) {
      if (!p.inlineData?.data) continue;
      const m = /rate=(\d+)/.exec(p.inlineData.mimeType ?? "");
      if (m) rate = Number(m[1]);
      parts.push(Buffer.from(p.inlineData.data, "base64"));
    }
  }
  if (!parts.length) throw new TtsUnavailable("Gemini returned no audio");
  return { pcm: Buffer.concat(parts), rate };
}

/**
 * Did the voice read the director's notes out loud? Returns the first 5 words in a row of the notes that the
 * transcript has and the script doesn't, or "" (a run of 5 can't happen by chance; the script's own words don't count).
 */
export function leakedDirection(heard: string, direction: string | undefined, script: string): string {
  if (!direction?.trim()) return "";
  const toks = (s: string) => s.split(/[\s\-–—]+/).map(norm).filter(Boolean);
  const d = toks(direction), h = ` ${toks(heard).join(" ")} `, sc = ` ${toks(script).join(" ")} `;
  for (let i = 0; i + 5 <= d.length; i++) {
    const run = d.slice(i, i + 5).join(" ");
    if (h.includes(` ${run} `) && !sc.includes(` ${run} `)) return run;
  }
  return "";
}

/**
 * Gemini TTS prompt: optional director's notes (tone), then the words to speak. Google's docs: without a clear "synthesize
 * speech" opening and a labelled transcript, the model may read the notes out loud (18 Dec: 3 videos, both takes each).
 */
export function ttsPrompt(text: string, direction?: string): string {
  if (!direction?.trim()) return `## Transcript:\n${text}`;
  return `Synthesize speech for the transcript below. The director's notes only describe how to say it: never speak them. Speak only the words under "#### TRANSCRIPT".\n\n`
    + `### DIRECTOR'S NOTES (do not read aloud)\n${direction.trim()}\n\n#### TRANSCRIPT\n${text}`;
}

export async function geminiTts(text: string, cfg: VoiceConfig, key: string, fetchImpl: FetchLike = fetch, direction = cfg.direction): Promise<Buffer> {
  const body = {
    contents: [{ role: "user", parts: [{ text: ttsPrompt(text, direction) }] }],
    generationConfig: {
      responseModalities: ["audio"],
      temperature: 1,
      speech_config: { voice_config: { prebuilt_voice_config: { voice_name: cfg.voiceName } } },
    },
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.requestTimeoutMs);
  try {
    const res = await fetchImpl(`${GEMINI_BASE}/${cfg.model}:streamGenerateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key }, // key in a header, not the URL (keeps it out of logs)
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      // Keep the useful part of a quota error: which limit was hit (per minute or per day).
      const quota = /"quotaId":\s*"([^"]+)"/.exec(body)?.[1], retry = /"retryDelay":\s*"(\d+)s"/.exec(body)?.[1];
      const err = new TtsUnavailable(`Gemini TTS HTTP ${res.status}${quota ? ` (${quota})` : ""}: ${body.slice(0, 160)}`);
      (err as TtsUnavailable & { retryAfter?: number }).retryAfter = retry ? Number(retry) : undefined;
      throw err;
    }
    const { pcm, rate } = parseGeminiAudio(await res.json());
    return pcm16ToWav(pcm, rate);
  } catch (e) {
    if (e instanceof TtsUnavailable) throw e;
    throw new TtsUnavailable(`Gemini TTS failed: ${e instanceof Error ? e.message : e}`);
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ Groq Whisper + alignment */

export async function whisperWords(wav: Buffer, model: string, key: string, fetchImpl: FetchLike = fetch): Promise<{ text: string; words: Word[] }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "voice.wav");
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("language", "en");
  const res = await fetchImpl(GROQ_TRANSCRIBE, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!res.ok) throw new Error(`Groq Whisper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { text?: string; words?: { word: string; start: number; end: number }[] };
  return { text: (j.text ?? "").trim(), words: (j.words ?? []).map((w) => ({ w: w.word.trim(), start: w.start, end: w.end })) };
}

/**
 * Give every script word a start/end time. Whisper's words are matched to the script's words by
 * longest common subsequence (so an extra or missing word doesn't shift everything after it).
 * Script words Whisper didn't hear get times shared out between their matched neighbours.
 * match = matched script words / all script words.
 */
export function alignWords(script: string, heardRaw: Word[], duration: number): { words: Word[]; match: number } {
  const S = script.split(/\s+/).filter(Boolean), A = S.map(norm);
  const heard = resegment(heardRaw, new Set(A));
  const B = heard.map((h) => norm(h.w));
  const n = S.length, m = B.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = A[i] && A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const timed: (Word | null)[] = new Array(n).fill(null);
  let matched = 0;
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (A[i] && A[i] === B[j]) { timed[i] = { w: S[i], start: heard[j].start, end: heard[j].end }; matched++; i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  // fill gaps: spread unmatched words over the time between the matched words around them
  const out: Word[] = [];
  for (let i = 0; i < n; ) {
    if (timed[i]) { out.push(timed[i]!); i++; continue; }
    let k = i; while (k < n && !timed[k]) k++;
    const from = i > 0 ? out[i - 1].end : 0, to = k < n ? timed[k]!.start : duration;
    const weights = S.slice(i, k).map((w) => w.length + 1), total = weights.reduce((a, b) => a + b, 0);
    let t = from;
    for (let q = i; q < k; q++) { const d = ((to - from) * weights[q - i]) / total; out.push({ w: S[q], start: t, end: t + d }); t += d; }
    i = k;
  }
  return { words: out.map((w) => ({ w: w.w, start: +w.start.toFixed(3), end: +w.end.toFixed(3) })), match: n ? matched / n : 0 };
}

/**
 * Whisper spells things its own way: "vibe-coded" for "vibe coded", "front end" for "frontend".
 * Those are spelling differences, not speech errors, so before matching we split hyphenated words
 * (times shared out by length) and join a pair of heard words when together they make a script word.
 */
export function resegment(heard: Word[], scriptWords: Set<string>): Word[] {
  const split: Word[] = [];
  for (const h of heard) {
    const parts = h.w.split(/[-–—]/).filter((p) => norm(p));
    if (parts.length < 2) { split.push(h); continue; }
    const total = parts.reduce((a, p) => a + p.length, 0);
    let t = h.start;
    for (const p of parts) { const d = ((h.end - h.start) * p.length) / total; split.push({ w: p, start: t, end: t + d }); t += d; }
  }
  const out: Word[] = [];
  for (let i = 0; i < split.length; i++) {
    const a = norm(split[i].w), b = i + 1 < split.length ? norm(split[i + 1].w) : "";
    if (b && !scriptWords.has(a) && scriptWords.has(a + b)) { out.push({ w: split[i].w + split[i + 1].w, start: split[i].start, end: split[i + 1].end }); i++; }
    // dotfiles: the script says ".env" (norm "env"), Whisper writes "dot env" or "dotenv"
    else if (a === "dot" && b && scriptWords.has(b) && !scriptWords.has("dot")) { out.push({ w: split[i + 1].w, start: split[i].start, end: split[i + 1].end }); i++; }
    else if (a.startsWith("dot") && !scriptWords.has(a) && scriptWords.has(a.slice(3))) out.push({ ...split[i], w: a.slice(3) });
    else out.push(split[i]);
  }
  return out;
}

/* ------------------------------------------------------------------ local tools */

export async function kokoroTts(root: string, text: string, voice: string, out: string): Promise<void> {
  const tmp = `${out}.txt`;
  writeFileSync(tmp, text);
  await run("python3", ["scripts/kokoro_tts.py", tmp, out, voice], { cwd: root, timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 });
}

export async function rhubarb(root: string, wavPath: string, text: string): Promise<MouthCue[]> {
  const bin = process.env.RHUBARB || join(root, ".cache/rhubarb/rhubarb");
  if (!existsSync(bin)) throw new Error(`Rhubarb not found at ${bin} (set RHUBARB=/path/to/rhubarb)`);
  const dialog = `${wavPath}.dialog.txt`;
  writeFileSync(dialog, text);
  const { stdout } = await run(bin, ["-q", "-f", "json", "-d", dialog, "--extendedShapes", "GHX", wavPath], { cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 5 * 60 * 1000 });
  return JSON.parse(stdout).mouthCues;
}

/* ------------------------------------------------------------------ the whole step */

export async function makeVoice(opts: {
  root: string;
  text: string;
  outDir: string;
  cfg: VoiceConfig;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  usagePath?: string;
  /** Test hooks: replace the local tools (Kokoro, Rhubarb). */
  tools?: { kokoro?: typeof kokoroTts; rhubarb?: typeof rhubarb };
}): Promise<VoiceData> {
  const env = opts.env ?? process.env, f = opts.fetchImpl ?? fetch;
  const k = opts.tools?.kokoro ?? kokoroTts, rb = opts.tools?.rhubarb ?? rhubarb;
  const spoken = opts.text.trim(), plain = stripTags(spoken);
  const wavPath = join(opts.outDir, "voice.wav");
  mkdirSync(join(opts.root, opts.outDir), { recursive: true });
  const usagePath = join(opts.root, opts.usagePath ?? "memory/voice-usage.json");

  // 1. speech (a second time, WITHOUT the director's notes, if the first one read them out loud: nothing left to leak)
  let provider: VoiceData["provider"] = "gemini", voice = opts.cfg.voiceName, fallbackReason: string | undefined;
  const usage = readUsage(usagePath);
  const key = env.GEMINI_API_KEY;
  let heard: Awaited<ReturnType<typeof whisperWords>>, wav: Buffer, leak = "", retried = false;
  for (let attempt = 0; ; attempt++) {
    try {
      if (!key) throw new TtsUnavailable("GEMINI_API_KEY is not set");
      if (usage.requests >= opts.cfg.maxRequestsPerDay) throw new TtsUnavailable(`daily Gemini TTS budget used (${usage.requests}/${opts.cfg.maxRequestsPerDay})`);
      if (spoken.length > opts.cfg.maxCharsPerRequest) throw new TtsUnavailable(`script is ${spoken.length} chars (max ${opts.cfg.maxCharsPerRequest} per request)`);
      usage.requests++; // count the attempt even if it fails: a failed call can still use quota
      mkdirSync(dirname(usagePath), { recursive: true });
      writeFileSync(usagePath, JSON.stringify(usage) + "\n");
      writeFileSync(join(opts.root, wavPath), await geminiTts(spoken, opts.cfg, key, f, retried ? "" : opts.cfg.direction));
    } catch (e) {
      if (!(e instanceof TtsUnavailable)) throw e;
      provider = "kokoro"; voice = opts.cfg.kokoroVoice; fallbackReason = e.message;
      await k(opts.root, plain, voice, join(opts.root, wavPath));
    }

    // 2. word timings
    wav = readFileSync(join(opts.root, wavPath));
    const groqKey = env.GROQ_API_KEY;
    if (!groqKey) throw new Error("GROQ_API_KEY is not set (needed for word timings)");
    heard = await whisperWords(wav, opts.cfg.whisperModel, groqKey, f);
    leak = provider === "gemini" ? leakedDirection(heard.text, opts.cfg.direction, plain) : "";
    if (!leak || attempt > 0 || usage.requests >= opts.cfg.maxRequestsPerDay) break;
    retried = true;
  }
  const { rate, samples } = readWav(wav);
  const duration = samples.length / rate;
  const { words, match } = alignWords(plain, heard.words, duration);

  // 3–5. lip-sync, envelope, checks
  const mouthCues = await rb(opts.root, join(opts.root, wavPath), plain);
  const checks = [
    { id: "V1", pass: match >= opts.cfg.minTranscriptMatch, detail: `transcript matches ${(match * 100).toFixed(0)}% of script words (need ${(opts.cfg.minTranscriptMatch * 100).toFixed(0)}%)` },
    { id: "V2", pass: duration > 0.5 && words.length > 0, detail: `audio ${duration.toFixed(2)}s, ${words.length} timed words` },
    { id: "V3", pass: !leak, detail: leak ? `the voice read its director's notes out loud ("${leak}…")${retried ? ", twice" : ""}` : `no director's notes read out loud${retried ? " (2nd take, sent without the notes; the 1st read them)" : ""}` },
  ];
  const data: VoiceData = {
    provider, voice, ...(fallbackReason ? { fallbackReason } : {}),
    text: plain, duration: +duration.toFixed(3), words, transcript: heard.text, transcriptMatch: +match.toFixed(3),
    mouthCues, env: envelope(samples, rate), checks,
  };
  writeFileSync(join(opts.root, opts.outDir, "voice.json"), JSON.stringify(data, null, 1) + "\n");
  return data;
}

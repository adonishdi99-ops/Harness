/**
 * Voice tests. Gemini and Groq are FAKED here (scripted HTTP replies), Kokoro and Rhubarb are
 * replaced by stand-ins, so these prove the logic: fallback, budget, alignment, checks, file output.
 * Real voices are only proven by the voice-test workflow run in GitHub Actions.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTakes } from "../src/harness/takes.ts";
import {
  resegment,
  alignWords, envelope, leakedDirection, makeVoice, norm, pacificDate, parseGeminiAudio, pcm16ToWav, readUsage, readWav, stripTags, ttsPrompt, type VoiceConfig, type Word,
} from "../src/harness/voice.ts";

const repo = new URL("..", import.meta.url).pathname;
const CFG = (JSON.parse(readFileSync(join(repo, "config/harness.json"), "utf8")) as { voice: VoiceConfig }).voice;
const SCRIPT = "So you vibe coded your app? Nice. Check 1 thing.";

/** 1 s of a 220 Hz tone as 16-bit PCM. */
function tonePcm(seconds = 1, rate = 24000): Buffer {
  const b = Buffer.alloc(seconds * rate * 2);
  for (let i = 0; i < seconds * rate; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 12000), i * 2);
  return b;
}
const heardFor = (text: string, dur = 1): Word[] => {
  const ws = text.split(/\s+/);
  return ws.map((w, i) => ({ w, start: (i * dur) / ws.length, end: ((i + 1) * dur) / ws.length }));
};

/** Fake Gemini + Groq. gemini: "ok" | HTTP status to return. */
function fakeApis(opts: { gemini: "ok" | number; heard: string | string[]; calls?: string[] }): typeof fetch {
  let n = 0; // a list = what Whisper hears on each take
  return (async (url: string | URL) => {
    const u = String(url);
    opts.calls?.push(u.includes("generativelanguage") ? "gemini" : "groq");
    if (u.includes("generativelanguage")) {
      if (opts.gemini !== "ok") return new Response("{\"error\":\"rate limited\"}", { status: opts.gemini });
      const data = tonePcm().toString("base64");
      // two streamed chunks, like the real API
      const half = Math.floor(data.length / 8) * 4;
      return Response.json([
        { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: data.slice(0, half) } }] } }] },
        { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: data.slice(half) } }] } }] },
      ]);
    }
    const heard = Array.isArray(opts.heard) ? opts.heard[Math.min(n++, opts.heard.length - 1)] : opts.heard;
    return Response.json({ text: heard, words: heardFor(heard).map((w) => ({ word: w.w, start: w.start, end: w.end })) });
  }) as typeof fetch;
}
const tools = {
  kokoro: async (_root: string, _text: string, _voice: string, out: string) => writeFileSync(out, pcm16ToWav(tonePcm(), 24000)),
  rhubarb: async () => [{ start: 0, end: 0.5, value: "B" }, { start: 0.5, end: 1, value: "X" }],
};
const env = { GEMINI_API_KEY: "fake", GROQ_API_KEY: "fake" };

test("WAV write/read round trip and loudness envelope", () => {
  const { rate, samples } = readWav(pcm16ToWav(tonePcm(), 24000));
  assert.equal(rate, 24000);
  assert.equal(samples.length, 24000);
  const e = envelope(samples, rate);
  assert.equal(e.length, 30); // 1 s at 30 fps
  assert.ok(e.every((x) => x >= 0 && x <= 1));
});

test("stream chunks are joined and the sample rate is read from the mime type", () => {
  const { pcm, rate } = parseGeminiAudio([
    { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=16000", data: Buffer.from([1, 2]).toString("base64") } }] } }] },
    { candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from([3, 4]).toString("base64") } }] } }] },
  ]);
  assert.deepEqual([...pcm], [1, 2, 3, 4]);
  assert.equal(rate, 16000);
  assert.throws(() => parseGeminiAudio([{ candidates: [] }]), /no audio/);
});

test("audio tags are not captions; words compare loosely", () => {
  assert.equal(stripTags("Wait [short pause] what? [chuckle]"), "Wait what?");
  assert.equal(norm("API,"), "api");
  assert.equal(norm("1"), norm("one"));
});

test("alignment: every script word gets a time; a missed word is filled in; match ratio is honest", () => {
  const script = "Is your API key sitting in the frontend?";
  const exact = alignWords(script, heardFor(script), 1);
  assert.equal(exact.match, 1);
  assert.equal(exact.words.length, 8);
  // Whisper dropped "sitting" and added "uh": 7 of 8 words matched, "sitting" sits between its neighbours
  const heard = heardFor("Is your API key uh in the frontend");
  const a = alignWords(script, heard, 1);
  assert.equal(a.match, 7 / 8);
  const i = a.words.findIndex((w) => w.w === "sitting");
  assert.ok(a.words[i].start >= a.words[i - 1].end - 1e-9 && a.words[i].end <= a.words[i + 1].start + 1e-9);
  for (let k = 1; k < a.words.length; k++) assert.ok(a.words[k].start >= a.words[k - 1].start);
});

test("Gemini path: voice.json + voice.wav written, budget counted, V1/V2 pass", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-")), calls: string[] = [];
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env, fetchImpl: fakeApis({ gemini: "ok", heard: SCRIPT, calls }), tools });
  assert.equal(v.provider, "gemini");
  assert.equal(v.voice, "Mako");
  assert.deepEqual(calls, ["gemini", "groq"]);
  assert.ok(Math.abs(v.duration - 1) < 0.01);
  assert.ok(v.checks.every((c) => c.pass), JSON.stringify(v.checks));
  assert.ok(existsSync(join(root, "out/voice.wav")) && existsSync(join(root, "out/voice.json")));
  assert.equal(readUsage(join(root, "memory/voice-usage.json")).requests, 1);
});

test("Gemini rate-limited (429): falls back to Kokoro and says why", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-"));
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env, fetchImpl: fakeApis({ gemini: 429, heard: SCRIPT }), tools });
  assert.equal(v.provider, "kokoro");
  assert.match(v.fallbackReason ?? "", /429/);
});

test("daily budget used up: Gemini is not called at all", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-")), calls: string[] = [];
  writeFileSync(join(root, "usage.json"), JSON.stringify({ date: pacificDate(), requests: CFG.maxRequestsPerDay }));
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env, usagePath: "usage.json", fetchImpl: fakeApis({ gemini: "ok", heard: SCRIPT, calls }), tools });
  assert.equal(v.provider, "kokoro");
  assert.deepEqual(calls, ["groq"]);
  assert.match(v.fallbackReason ?? "", /budget/);
});

test("yesterday's count doesn't block today (resets on the Pacific date)", () => {
  const root = mkdtempSync(join(tmpdir(), "voice-")), p = join(root, "u.json");
  writeFileSync(p, JSON.stringify({ date: "2000-01-01", requests: 99 }));
  assert.equal(readUsage(p).requests, 0);
});

test("V1 fails when the audio doesn't say the script", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-"));
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env, fetchImpl: fakeApis({ gemini: "ok", heard: "Read in a warm conversational tone please" }), tools });
  assert.equal(v.checks.find((c) => c.id === "V1")?.pass, false);
});

test("V3: the voice read its director's notes out loud (vid_0045): one more take; twice = the check fails", async () => {
  const leaked = `Kobi is a young dev explaining tech to a friend. Relaxed, casual and warm. ${SCRIPT}`;
  assert.equal(leakedDirection(leaked, CFG.direction, SCRIPT), "kobi is a young dev");
  assert.equal(leakedDirection(SCRIPT, CFG.direction, SCRIPT), "");
  assert.equal(leakedDirection("a friend to explain it", "explaining it to a friend", "a friend to explain it"), "", "a few shared words are not a leak");
  // 1st take leaks, 2nd is clean: passes, says so, 2 voice requests counted
  const root = mkdtempSync(join(tmpdir(), "voice-")), calls: string[] = [], prompts: string[] = [];
  const fake = fakeApis({ gemini: "ok", heard: [leaked, SCRIPT], calls });
  const spy = (async (u: string, i?: RequestInit) => { if (String(u).includes("generativelanguage")) prompts.push(JSON.parse(String(i!.body)).contents[0].parts[0].text); return fake(u, i); }) as typeof fetch;
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env, fetchImpl: spy, tools });
  assert.ok(prompts[0].includes(CFG.direction!), "1st take: with the notes");
  assert.equal(prompts[1], `## Transcript:\n${SCRIPT}`, "2nd take: only the script");
  assert.deepEqual(calls, ["gemini", "groq", "gemini", "groq"]);
  const v3 = v.checks.find((c) => c.id === "V3")!;
  assert.equal(v3.pass, true);
  assert.match(v3.detail, /2nd take/);
  assert.equal(readUsage(join(root, "memory/voice-usage.json")).requests, 2);
  // both takes leak: V3 fails (V1 alone would have passed it)
  const root2 = mkdtempSync(join(tmpdir(), "voice-"));
  const w = await makeVoice({ root: root2, text: SCRIPT, outDir: "out", cfg: CFG, env, fetchImpl: fakeApis({ gemini: "ok", heard: leaked }), tools });
  assert.equal(w.checks.find((c) => c.id === "V1")!.pass, true);
  assert.equal(w.checks.find((c) => c.id === "V3")!.pass, false);
  assert.match(w.checks.find((c) => c.id === "V3")!.detail, /twice/);
});

test("no Gemini key: Kokoro, no crash; no Groq key: clear error", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-"));
  const v = await makeVoice({ root, text: SCRIPT, outDir: "out", cfg: CFG, env: { GROQ_API_KEY: "k" }, fetchImpl: fakeApis({ gemini: "ok", heard: SCRIPT }), tools });
  assert.equal(v.provider, "kokoro");
  await assert.rejects(makeVoice({ root, text: SCRIPT, outDir: "out2", cfg: CFG, env: { GEMINI_API_KEY: "k" }, fetchImpl: fakeApis({ gemini: "ok", heard: SCRIPT }), tools }), /GROQ_API_KEY/);
});

test("real Whisper spellings from the first live run don't count as errors (vibe-coded, front end)", () => {
  // transcript Groq Whisper returned for Gemini/Mako on 2026-11-24 (word times simplified)
  const script = readFileSync(join(repo, "fixtures/voice/script.txt"), "utf8").trim();
  const heard = "So you've vibe-coded your app? Nice. But before you ship it, check one thing. Is your API key sitting in the front end? Because if it is, anyone can copy it.";
  const a = alignWords(script, heardFor(heard, 10), 10);
  assert.equal(a.words.length, script.split(/\s+/).length);
  assert.ok(a.match >= 0.95, `match ${a.match}`); // only "you" vs "you've" differs
  const fe = a.words.find((w) => w.w.startsWith("frontend"))!;
  assert.ok(fe.end > fe.start);
});

test("takes file: 'label | text' lines, comments and blanks skipped, bad lines rejected", async () => {

  assert.deepEqual(parseTakes("# c\n\nnice | So? Nice!\nout | Kobi here."), [{ label: "nice", text: "So? Nice!" }, { label: "out", text: "Kobi here." }]);
  assert.throws(() => parseTakes("no bar here"), /label \| text/);
});

test("ttsPrompt puts director's notes before the transcript, only when given", () => {
  assert.equal(ttsPrompt("Hi.", undefined), "## Transcript:\nHi.");
  const p = ttsPrompt("Hi.", "  calm ");
  assert.match(p, /^Synthesize speech .*never speak them/);
  assert.ok(p.indexOf("\ncalm\n") > 0 && p.indexOf("\ncalm\n") < p.indexOf("#### TRANSCRIPT\nHi."));
  assert.ok(p.endsWith("#### TRANSCRIPT\nHi."));
});

test("parseTakes reads an optional per-take direction", () => {
  assert.deepEqual(parseTakes("a | Hi.\nb | calm | Kobi here."), [{ label: "a", text: "Hi." }, { label: "b", direction: "calm", text: "Kobi here." }]);
  assert.throws(() => parseTakes("a | b | c | d"));
});

test("resegment: Whisper's 'dot env' / 'dotenv' match a script's .env", () => {
  const words = new Set([".env", "file"].map(norm));
  const out = resegment([{ w: "dot", start: 0, end: 0.2 }, { w: "env", start: 0.2, end: 0.5 }, { w: "dotenv", start: 0.6, end: 1 }, { w: "file", start: 1, end: 1.3 }], words);
  assert.deepEqual(out.map((w) => norm(w.w)), ["env", "env", "file"]);
  assert.equal(out[0].start, 0);
});

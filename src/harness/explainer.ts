/**
 * explainer.ts — Kobi explainer: draft checks, script, beat timing and the post-voice checks.
 *
 * Order matters because Gemini voice requests are scarce (10 a day):
 *   1. checkDraft()  — everything that can be judged from the words alone (E1–E5, E7). A draft that
 *                      fails here never spends a voice request.
 *   2. makeVoice()   — one request for the whole script (voice.ts), word timestamps from Whisper.
 *   3. timeBeats()   — each beat starts on its first spoken word, so cards land on the words.
 *   4. checkTiming() — E6 pacing (each card long enough to read, total length).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { BEAT_SECONDS, EXPLAINER_MAX_SECONDS, EXPLAINER_TARGET, ExplainerDraftSchema, LIST_PICKS, type Card, type ExplainerDraft, type TimedBeat } from "../explainer.schema.ts";
import { DEFAULT_BANNED, NUMBER_RE, normNumber, type CheckResult, type Facts } from "../validate_scene.ts";
import { norm, pcm16ToWav, stripTags, type VoiceData } from "./voice.ts";

export type ExplainerScene = {
  version: 1;
  id: string;
  topic: string;
  /** LOOKS name; picked from the id so a re-render keeps its colours. */
  look?: string;
  audio: string;
  voice: VoiceData;
  outro: import("../remotion/parts/Outro.tsx").OutroData;
  beats: TimedBeat[];
};

const wordsOf = (s: string) => stripTags(s).split(/\s+/).filter(Boolean);

/** The whole voiceover: every beat's line, in order. One TTS request. */
export const explainerScript = (d: ExplainerDraft) => d.beats.map((b) => b.say.trim()).join(" ");

/** Text a viewer reads or hears, with where it came from. Code/terminal lines are checked for banned
 *  phrases but not for numbers (ports, versions and line numbers are not claims). */
function texts(d: ExplainerDraft): { where: string; text: string; numbers: boolean }[] {
  const out: { where: string; text: string; numbers: boolean }[] = [];
  const add = (where: string, text: string | undefined, numbers = true) => text && out.push({ where, text, numbers });
  d.beats.forEach((b, i) => {
    const w = `beat ${i + 1}`, c = b.card;
    add(`${w} say`, b.say);
    if (c.kind === "hook") { add(`${w} title`, c.title); add(`${w} kicker`, c.kicker); }
    if (c.kind === "code") { c.lines.forEach((l) => add(`${w} code`, l, false)); add(`${w} badge`, c.badge); add(`${w} file`, c.file, false); }
    if (c.kind === "terminal") c.lines.forEach((l) => add(`${w} terminal`, l, false));
    if (c.kind === "chat") c.messages.forEach((m) => add(`${w} chat`, m.text));
    if (c.kind === "post") add(`${w} post`, c.text);
    if (c.kind === "checklist" || c.kind === "steps") { add(`${w} title`, c.title); c.items.forEach((t) => add(`${w} item`, t)); }
    if (c.kind === "compare") { add(`${w} bad`, c.bad); add(`${w} good`, c.good); }
    if (c.kind === "stat") { add(`${w} label`, c.label); add(`${w} source`, c.source); }
    if (c.kind === "screenshot") add(`${w} caption`, c.caption);
    if (c.kind === "cta") add(`${w} cta`, c.text);
    if (c.kind === "flow") { add(`${w} title`, c.title); c.nodes.forEach((n) => add(`${w} node`, n.label)); }
    if (c.kind === "concept") { add(`${w} word`, c.word); add(`${w} sub`, c.sub); }
    if (c.kind === "verdict") { add(`${w} title`, c.title); c.items.forEach((x) => add(`${w} item`, x.text)); }
    // a pick's name is checked against the sources by E7 (names like "Kokoro-82M" carry digits), its line is a claim
    if (c.kind === "pick") { add(`${w} pick name`, c.name, false); add(`${w} pick`, c.does); }
    add(`${w} chapter`, b.chapter);
  });
  Object.entries(d.posts).forEach(([k, v]) => add(`posts.${k}`, v));
  return out;
}

/** Lowercase, punctuation → spaces (keeps / . - + inside names like "/clear" or "piper1-gpl"), padded for whole-word search. */
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9/.+-]+/g, " ").replace(/\s+/g, " ").trim()} `;
/** Is this tool/step name written in the source? Whole words only ("Piper" must not match "pipe"). */
export function namedInSource(name: string, sourceText: string): boolean {
  const n = plain(name).trim(), src = plain(sourceText);
  if (!n) return false;
  return src.includes(` ${n} `) || new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z0-9]`).test(src);
}

/** What checkDraft needs to know about the topic: its format and the source text picks must come from. */
export type DraftTopic = { format?: "list"; source?: { text: string } };

/** E1–E5 and E7: checks that need no audio. `root` is the repo (screenshots are looked up in public/). */
export function checkDraft(input: unknown, opts: { facts: Facts; root: string; topic?: DraftTopic }): { draft?: ExplainerDraft; checks: CheckResult[] } {
  const parsed = ExplainerDraftSchema.safeParse(input);
  if (!parsed.success)
    return { checks: [{ id: "E1", pass: false, details: parsed.error.issues.map((i) => `${i.path.join(".") || "draft"}: ${i.message}`) }] };
  const d = parsed.data;
  const checks: CheckResult[] = [{ id: "E1", pass: true, details: [] }];

  // E2 structure: hook first; highlights and caption keys point at things that exist.
  const e2: string[] = [];
  if (d.beats[0].card.kind !== "hook") e2.push(`beat 1 must be a hook card (got ${d.beats[0].card.kind})`);
  // engagement: exactly one call to action, as the last beat (the outro adds "Follow for more" after it)
  const last = d.beats[d.beats.length - 1].card, ctas = d.beats.filter((b) => b.card.kind === "cta").length;
  if (last.kind !== "cta" || ctas !== 1) e2.push(`the last beat must be the only "cta" card (found ${ctas}, last is ${last.kind})`);
  if (last.kind === "cta" && last.action === "comment" && !last.text.trim().endsWith("?")) e2.push(`cta "comment" text must be a question viewers can answer`);
  d.beats.forEach((b, i) => {
    const c = b.card, sayWords = new Set(wordsOf(b.say).map(norm));
    if (c.kind === "code" && c.highlight && c.highlight > c.lines.length) e2.push(`beat ${i + 1}: highlight ${c.highlight} but the card has ${c.lines.length} lines`);
    if (c.kind === "flow" && c.bad && c.bad > c.nodes.length) e2.push(`beat ${i + 1}: flow "bad" is ${c.bad} but there are ${c.nodes.length} nodes`);
    if (b.chapter && i === 0) e2.push(`beat 1: no chapter on the hook (the tracker shows only dots there)`);
    if (b.chapter && /\b(hook|intro|cta|outro|call to action)\b/i.test(b.chapter)) e2.push(`beat ${i + 1}: chapter "${b.chapter}" is production jargon; name it for the viewer ("THE FIX")`);
    for (const k of b.keys) if (!sayWords.has(norm(k))) e2.push(`beat ${i + 1}: key "${k}" is not a word in its "say" line`);
    if (wordsOf(b.say).length < 3) e2.push(`beat ${i + 1}: "say" needs at least 3 words (a card needs time on screen)`);
  });
  checks.push({ id: "E2", pass: !e2.length, details: e2 });

  // E3 truth: banned phrases, numbers only from facts.md, stat values must be allowed numbers.
  // A list video may say how many picks it has and number them ("3 skills", "tip 2"): those numbers are
  // counted from this draft's own pick cards, not invented, so they're allowed for this draft only.
  const e3: string[] = [];
  const picks = d.beats.filter((b) => b.card.kind === "pick").length;
  const allowed = new Set(opts.facts.allowedNumbers);
  for (let n = 1; n <= picks; n++) allowed.add(normNumber(String(n)));
  const banned = [...new Set([...DEFAULT_BANNED, ...opts.facts.bannedPhrases])];
  for (const { where, text, numbers } of texts(d)) {
    const lower = text.toLowerCase();
    for (const p of banned) if (lower.includes(p)) e3.push(`${where}: banned phrase "${p}"`);
    if (numbers) for (const m of text.matchAll(NUMBER_RE)) {
      if (!allowed.has(normNumber(m[0])) && !allowed.has(normNumber(m[1])))
        e3.push(`${where}: number "${m[0].trim()}" is not in facts.md "Allowed numbers"`);
    }
  }
  d.beats.forEach((b, i) => {
    if (b.card.kind === "stat" && !opts.facts.allowedNumbers.has(normNumber(b.card.value)))
      e3.push(`beat ${i + 1}: stat "${b.card.value}" is not in facts.md "Allowed numbers"`);
  });
  checks.push({ id: "E3", pass: !e3.length, details: e3 });

  // E4 keyword: in the first beat's words and the first line of every post (search + hook).
  const e4: string[] = [], kw = norm(d.keyword);
  if (!norm(d.beats[0].say + " " + (d.beats[0].card.kind === "hook" ? d.beats[0].card.title : "")).includes(kw))
    e4.push(`keyword "${d.keyword}" is not in beat 1 (say or title)`);
  for (const [k, v] of Object.entries(d.posts)) if (!norm(v.split("\n")[0]).includes(kw)) e4.push(`posts.${k}: first line is missing the keyword "${d.keyword}"`);
  checks.push({ id: "E4", pass: !e4.length, details: e4 });

  // E5 assets: screenshots must be real files Adonis added.
  const e5: string[] = [];
  d.beats.forEach((b, i) => {
    if (b.card.kind === "screenshot" && !existsSync(join(opts.root, "public", b.card.asset))) e5.push(`beat ${i + 1}: public/${b.card.asset} does not exist`);
  });
  checks.push({ id: "E5", pass: !e5.length, details: e5 });

  // E7 picks: a "save this" list has 3–5 pick cards, and every tool/step it names is written in the topic's
  // fetched source pages. Plain string matching, before any model sees it: no invented tools, ever.
  const e7: string[] = [];
  const pickBeats = d.beats.map((b, i) => ({ c: b.card, i })).filter((x) => x.c.kind === "pick");
  if (opts.topic?.format === "list" && (pickBeats.length < LIST_PICKS.min || pickBeats.length > LIST_PICKS.max))
    e7.push(`this is a "save this" list: use ${LIST_PICKS.min}–${LIST_PICKS.max} "pick" cards, one per tool or step (found ${pickBeats.length})`);
  const seen = new Set<string>();
  for (const { c, i } of pickBeats) {
    if (c.kind !== "pick") continue;
    const key = plain(c.name).trim();
    if (seen.has(key)) e7.push(`beat ${i + 1}: "${c.name}" is already a pick; each pick must be a different tool or step`);
    seen.add(key);
    if (!opts.topic?.source?.text) e7.push(`beat ${i + 1}: pick cards need a topic with source pages (nothing to check "${c.name}" against)`);
    else if (!namedInSource(c.name, opts.topic.source.text))
      e7.push(`beat ${i + 1}: pick "${c.name}" is not named in the source pages; use only tools/steps the sources name, spelled the same way`);
  }
  checks.push({ id: "E7", pass: !e7.length, details: e7 });
  return { draft: d, checks };
}

/** Map each beat onto the spoken words. voice.words is aligned 1:1 with the script's words. */
export function timeBeats(d: ExplainerDraft, voice: VoiceData): TimedBeat[] {
  const counts = d.beats.map((b) => wordsOf(b.say).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (total !== voice.words.length) throw new Error(`script has ${total} words but the voice has ${voice.words.length} (re-run the voice step)`);
  let w = 0;
  const starts = counts.map((n) => { const s = w; w += n; return s; });
  return d.beats.map((b, i) => {
    const w0 = starts[i], w1 = w0 + counts[i] - 1;
    const t0 = i === 0 ? 0 : voice.words[w0].start - 0.12; // card lands a hair before the word
    const t1 = i === d.beats.length - 1 ? voice.duration : voice.words[starts[i + 1]].start - 0.12;
    return { ...b, w0, w1, t0: +t0.toFixed(3), t1: +t1.toFixed(3) };
  });
}

/** E6 pacing, once real timings exist. */
export function checkTiming(beats: TimedBeat[], voice: VoiceData): { check: CheckResult; warnings: string[] } {
  const details: string[] = [], warnings: string[] = [];
  beats.forEach((b, i) => {
    const s = b.t1 - b.t0;
    if (s < BEAT_SECONDS.min) details.push(`beat ${i + 1} is on screen ${s.toFixed(1)} s (min ${BEAT_SECONDS.min} s: merge it or say more)`);
    if (s > BEAT_SECONDS.max) details.push(`beat ${i + 1} holds one card for ${s.toFixed(1)} s (max ${BEAT_SECONDS.max} s: split it)`);
  });
  if (voice.duration > EXPLAINER_MAX_SECONDS) details.push(`voice is ${voice.duration.toFixed(0)} s (max ${EXPLAINER_MAX_SECONDS})`);
  if (voice.duration < EXPLAINER_TARGET.min || voice.duration > EXPLAINER_TARGET.max)
    warnings.push(`voice is ${voice.duration.toFixed(0)} s; target is ${EXPLAINER_TARGET.min}–${EXPLAINER_TARGET.max} s`);
  return { check: { id: "E6", pass: !details.length, details }, warnings };
}


/** Layout preview without any voice service: silent audio, words evenly paced (2.7 words/s),
 *  no lip-sync. provider "fake" so it can never be mistaken for a real voice. */
export function previewVoice(text: string): { voice: VoiceData; wav: Buffer } {
  const words = stripTags(text).split(/\s+/).filter(Boolean), per = 1 / 2.7;
  const voice: VoiceData = {
    provider: "fake", voice: "none", fallbackReason: "layout preview", text, duration: +(words.length * per + 0.3).toFixed(3),
    words: words.map((w, i) => ({ w, start: +(0.15 + i * per).toFixed(3), end: +(0.15 + (i + 0.85) * per).toFixed(3) })),
    transcript: "", transcriptMatch: 0, mouthCues: [], env: [], checks: [],
  };
  const rate = 24000;
  return { voice, wav: pcm16ToWav(Buffer.alloc(Math.ceil(voice.duration * rate) * 2), rate) };
}

/**
 * explainer.ts — Kobi explainer: draft checks, script, beat timing and the post-voice checks.
 *
 * Order matters because Gemini voice requests are scarce (10 a day):
 *   1. checkDraft()  — everything that can be judged from the words alone (E1–E5, E7, E8). A draft that
 *                      fails here never spends a voice request.
 *   2. makeVoice()   — one request for the whole script (voice.ts), word timestamps from Whisper.
 *   3. timeBeats()   — each beat starts on its first spoken word, so cards land on the words.
 *   4. checkTiming() — E6 pacing (each card long enough to read, total length).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BEAT_MAX_WORDS, BEAT_SECONDS, EXPLAINER_MAX_SECONDS, EXPLAINER_TARGET, ExplainerDraftSchema, LENGTHS, LIST_PICKS, type Card, type ExplainerDraft, type TimedBeat } from "../explainer.schema.ts";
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
  /** Two-part videos: "PART 1 OF 2" badge. */
  part?: { n: number; of: number };
  /** Countdown list: pick cards count down (5 → 1), the last one labelled. */
  countdown?: boolean;
  /** Phase 3: the writer's corner counter (the beats it counts have `count: true`). */
  counter?: import("../explainer.schema.ts").Counter;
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
    // Phase 2c: page text and settings are claims; the url, branch, file and diff are code (ports, versions aren't claims)
    if (c.kind === "browser") { add(`${w} url`, c.url, false); add(`${w} tab`, c.title); c.lines.forEach((l) => add(`${w} page`, l)); }
    if (c.kind === "pr") { add(`${w} pr title`, c.title); add(`${w} branch`, c.branch, false); add(`${w} file`, c.file, false); c.diff.forEach((x) => add(`${w} diff`, x.text, false)); }
    if (c.kind === "settings") { add(`${w} title`, c.title); c.rows.forEach((r) => { add(`${w} setting`, r.label); add(`${w} hint`, r.hint); }); }
    if (c.kind === "demo") { add(`${w} before`, c.before); add(`${w} after`, c.after); }
    if (c.kind === "meter") { add(`${w} title`, c.title); c.rows.forEach((r) => add(`${w} meter`, r.label)); }
    // what the hook shows is held to the same rules as the full card of that kind
    if (c.kind === "hook" && c.show) {
      if (c.show.kind === "chat") c.show.messages.forEach((m) => add(`${w} chat`, m.text));
      else if (c.show.kind === "browser") { add(`${w} tab`, c.show.title); c.show.lines.forEach((l) => add(`${w} page`, l)); }
      else c.show.lines.forEach((l) => add(`${w} ${(c.show as { kind: string }).kind}`, l, false));
    }
    add(`${w} chapter`, b.chapter);
    // Phase 2: the stamp / chips are on-screen claims like any card text (numbers, banned phrases)
    if (b.then && "stamp" in b.then) add(`${w} stamp`, b.then.stamp);
    if (b.then && "chips" in b.then) b.then.chips.forEach((x) => add(`${w} chip`, x));
  });
  Object.entries(d.posts).forEach(([k, v]) => add(`posts.${k}`, v));
  return out;
}

/** Phase 2c: browser cards may show these made-up sites (they read as "your site"), or a site named in the sources. */
export const PLACEHOLDER_HOSTS = ["yoursite.com", "yourapp.com", "yourdomain.com", "example.com", "localhost", "127.0.0.1"];
export function urlHostAllowed(host: string, topic?: DraftTopic): boolean {
  if (PLACEHOLDER_HOSTS.some((p) => host === p || host.endsWith(`.${p}`))) return true;
  const src = `${topic?.source?.url ?? ""} ${topic?.source?.text ?? ""}`.toLowerCase();
  return host.includes(".") && new RegExp(`(^|[^a-z0-9.-])(www\\.)?${host.replace(/[.]/g, "\\.")}($|[^a-z0-9-])`).test(src);
}

/** Lowercase, punctuation → spaces (keeps / . - + inside names like "/clear" or "piper1-gpl"), padded for whole-word search. */
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9/.+-]+/g, " ").replace(/\s+/g, " ").trim()} `;
/** Is this tool/step name written in the source? Whole words only ("Piper" must not match "pipe"). */
export function namedInSource(name: string, sourceText: string): boolean {
  const n = plain(name).trim(), src = plain(sourceText);
  if (!n) return false;
  return src.includes(` ${n} `) || new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z0-9]`).test(src);
}

/** knowledge/hashtags.md: "## Community" and "## Banned" bullet lists (Adonis edits the file, not code). */
export type HashtagRules = { community: Set<string>; banned: Set<string> };
export function parseHashtagRules(md: string): HashtagRules {
  const out: HashtagRules = { community: new Set(), banned: new Set() };
  let section: keyof HashtagRules | null = null;
  for (const l of md.split("\n")) {
    const h = /^##\s+(\w+)/.exec(l);
    if (h) { section = /^community$/i.test(h[1]) ? "community" : /^banned$/i.test(h[1]) ? "banned" : null; continue; }
    const t = /^\s*-\s*#([a-z0-9_]+)\s*$/i.exec(l);
    if (section && t) out[section].add(t[1].toLowerCase());
  }
  return out;
}
/** How many hashtags each caption may carry (min, max). TikTok/IG: a few specific; YouTube shows only 3; X: 0–2. */
export const HASHTAG_LIMITS = { tiktok: [3, 5], instagram: [3, 5], x: [0, 2] } as const;
const tagsIn = (s: string) => [...s.matchAll(/(^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) => m[2]);

/** E8: hashtags that tell the platform what the video is about (knowledge/hashtags.md), never generic noise. */
export function checkHashtags(d: ExplainerDraft, rules: HashtagRules): string[] {
  const e: string[] = [];
  for (const [k, [min, max]] of Object.entries(HASHTAG_LIMITS) as [keyof typeof HASHTAG_LIMITS, readonly [number, number]][]) {
    const tags = tagsIn(d.posts[k]);
    if (tags.length < min || tags.length > max) e.push(`posts.${k}: use ${min}–${max} hashtags (found ${tags.length})`);
    for (const t of tags) {
      if (t !== t.toLowerCase() || !/^[a-z0-9]+$/.test(t)) e.push(`posts.${k}: "#${t}" must be lowercase letters/numbers only (e.g. #${t.toLowerCase().replace(/[^a-z0-9]/g, "")})`);
      if (rules.banned.has(t.toLowerCase())) e.push(`posts.${k}: "#${t}" is banned (generic, tells the algorithm nothing); use a community or topic tag`);
    }
    if (new Set(tags.map((t) => t.toLowerCase())).size !== tags.length) e.push(`posts.${k}: a hashtag is repeated`);
    if (min > 0 && rules.community.size && !tags.some((t) => rules.community.has(t.toLowerCase())))
      e.push(`posts.${k}: include at least one community tag from knowledge/hashtags.md (e.g. #${[...rules.community].slice(0, 3).join(", #")})`);
  }
  return e;
}

/** What checkDraft needs to know about the topic: its format and the source text picks must come from. */
export type DraftTopic = { format?: "list" | "countdown" | "parts"; source?: { text: string; url?: string }; part?: { n: number; of: number }; length?: keyof typeof LENGTHS };

/** E1–E5 and E7: checks that need no audio. `root` is the repo (screenshots are looked up in public/). */
export function checkDraft(input: unknown, opts: { facts: Facts; root: string; topic?: DraftTopic }): { draft?: ExplainerDraft; checks: CheckResult[] } {
  const parsed = ExplainerDraftSchema.safeParse(input);
  if (!parsed.success)
    return { checks: [{ id: "E1", pass: false, details: parsed.error.issues.map((i) => `${i.path.join(".") || "draft"}: ${i.message}`) }] };
  const d = parsed.data;
  // A caption highlight is one word. Models often write a phrase ("agent skills"): when it is said just like that, use its
  // words. A phrase that isn't in the line still fails E2. (23 Dec: this failed vid_0111 and all 6 new hooks of the day.)
  const spoken = (t: string) => ` ${wordsOf(t).map(norm).join(" ")} `;
  for (const b of d.beats)
    b.keys = [...new Set(b.keys.flatMap((k) => (/\s/.test(k) && spoken(b.say).includes(spoken(k)) ? wordsOf(k) : [k])))].slice(0, 4);
  const checks: CheckResult[] = [{ id: "E1", pass: true, details: [] }];

  // E2 structure: hook first; highlights and caption keys point at things that exist.
  const e2: string[] = [];
  if (d.beats[0].card.kind !== "hook") e2.push(`beat 1 must be a hook card (got ${d.beats[0].card.kind})`);
  // engagement: exactly one call to action, as the last beat (the outro adds "Follow for more" after it)
  const last = d.beats[d.beats.length - 1].card, ctas = d.beats.filter((b) => b.card.kind === "cta").length;
  if (last.kind !== "cta" || ctas !== 1) e2.push(`the last beat must be the only "cta" card (found ${ctas}, last is ${last.kind})`);
  if (last.kind === "cta" && last.action === "comment" && !last.text.trim().endsWith("?")) e2.push(`cta "comment" text must be a question viewers can answer`);
  if (last.kind === "cta" && last.action === "follow" && !(opts.topic?.part && opts.topic.part.n < opts.topic.part.of))
    e2.push(`cta "follow" is only for Part 1 of a two-part video; use comment, save or share`);
  d.beats.forEach((b, i) => {
    const c = b.card, sayWords = new Set(wordsOf(b.say).map(norm));
    if (c.kind === "code" && c.highlight && c.highlight > c.lines.length) e2.push(`beat ${i + 1}: highlight ${c.highlight} but the card has ${c.lines.length} lines`);
    // what Kobi counts out loud must be what the card shows (3 Dec, vid_0026: "you need to do two things" over a
    // three-item card; the third item had no words to land on and showed up out of order)
    const shown = c.kind === "checklist" || c.kind === "steps" || c.kind === "verdict" ? c.items.length : c.kind === "flow" ? c.nodes.length : 0;
    if (shown) for (const m of b.say.toLowerCase().matchAll(COUNTED)) {
      const said = COUNT_WORDS.indexOf(m[1]) >= 0 ? COUNT_WORDS.indexOf(m[1]) : Number(m[1]);
      if (said !== shown) e2.push(`beat ${i + 1}: Kobi says "${m[0]}" but the ${c.kind} card shows ${shown}: make them match (change the words or the card)`);
    }
    if (c.kind === "terminal") c.lines.forEach((l, k) => {
      if (k > 0 && /^\$ (from|to|on|where|using|values|returning)\b/i.test(l))
        e2.push(`beat ${i + 1}: terminal line ${k + 1} "${l}" is the rest of the command above, not a new one: start it with two spaces instead of "$ " (or put SQL on a code card)`);
    });
    if (c.kind === "hook" && c.show?.kind === "code" && c.show.highlight && c.show.highlight > c.show.lines.length) e2.push(`beat ${i + 1}: highlight ${c.show.highlight} but the hook's code has ${c.show.lines.length} lines`);
    if (c.kind === "browser" && c.highlight && c.highlight > c.lines.length) e2.push(`beat ${i + 1}: highlight ${c.highlight} but the page has ${c.lines.length} lines`);
    if (c.kind === "settings" && c.flip && c.flip > c.rows.length) e2.push(`beat ${i + 1}: flip ${c.flip} but there are ${c.rows.length} rows`);
    if (c.kind === "flow" && c.bad && c.bad > c.nodes.length) e2.push(`beat ${i + 1}: flow "bad" is ${c.bad} but there are ${c.nodes.length} nodes`);
    if (b.chapter && i === 0) e2.push(`beat 1: no chapter on the hook (the tracker shows only dots there)`);
    if (b.chapter && /\b(hook|intro|cta|outro|call to action)\b/i.test(b.chapter)) e2.push(`beat ${i + 1}: chapter "${b.chapter}" is production jargon; name it for the viewer ("THE FIX")`);
    for (const k of b.keys) if (!sayWords.has(norm(k))) e2.push(`beat ${i + 1}: key "${k}" is not a word in its "say" line`);
    if (b.then && (c.kind === "hook" || c.kind === "cta")) e2.push(`beat ${i + 1}: no "then" on a ${c.kind} card (the hook has its own stamp, the CTA is the last word)`);
    if (wordsOf(b.say).length < 3) e2.push(`beat ${i + 1}: "say" needs at least 3 words (a card needs time on screen)`);
    // 22 Dec (vid_0101): a 7-word goodbye was said in 1.4 s and failed E6 after the voice was already recorded
    if (b.card.kind === "cta" && wordsOf(b.say).length < 8) e2.push(`beat ${i + 1}: the closing line has ${wordsOf(b.say).length} words; say at least 8 so its card stays up 1.5 s`);
  });
  checks.push({ id: "E2", pass: !e2.length, details: e2 });

  // E3 truth: banned phrases, numbers only from facts.md, stat values must be allowed numbers.
  // A list video may say how many picks it has and number them ("3 skills", "tip 2"): those numbers are
  // counted from this draft's own pick cards, not invented, so they're allowed for this draft only.
  const e3: string[] = [];
  const picks = d.beats.filter((b) => b.card.kind === "pick").length;
  const allowed = new Set(opts.facts.allowedNumbers);
  for (let n = 1; n <= picks; n++) allowed.add(normNumber(String(n)));
  // a two-parter may say "Part 1" / "Part 2": counted from the format, not invented
  for (let n = 1; n <= (opts.topic?.part?.of ?? 0); n++) allowed.add(normNumber(String(n)));
  const banned = [...new Set([...DEFAULT_BANNED, ...opts.facts.bannedPhrases])];
  for (const { where, text, numbers } of texts(d)) {
    const lower = text.toLowerCase();
    // "#1" is a boast, "#1b1d1f" is a colour (22 Dec: any dark hex code on a code card was rejected)
    for (const p of banned) if (p === "#1" ? /#1(?![0-9a-z])/.test(lower) : lower.includes(p)) e3.push(`${where}: banned phrase "${p}"`);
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
  if ((opts.topic?.format === "list" || opts.topic?.format === "countdown") && (pickBeats.length < LIST_PICKS.min || pickBeats.length > LIST_PICKS.max))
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

  // E9 two-parters: Part 1 sends viewers to Part 2 (and says so out loud); Part 2 opens by connecting to Part 1.
  // The badge ("PART 1 OF 2") is drawn by the template; these are the words.
  const part = opts.topic?.part;
  if (part) {
    const e9: string[] = [];
    const spoken = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
    const mentions = (s: string, n: number) => new RegExp(`\\bpart (${n}|${["zero", "one", "two", "three"][n]})\\b`).test(spoken(s));
    if (part.n < part.of) {
      if (last.kind !== "cta" || last.action !== "follow") e9.push(`Part ${part.n}: the last card must be a "follow" cta ("Part ${part.n + 1}: …, follow so you don't miss it")`);
      if (!mentions(d.beats[d.beats.length - 1].say, part.n + 1)) e9.push(`Part ${part.n}: the last line must say what Part ${part.n + 1} shows ("in part ${part.n + 1}, …")`);
    }
    if (part.n > 1 && !mentions(d.beats[0].say, part.n - 1) && !mentions(d.beats[1]?.say ?? "", part.n - 1))
      e9.push(`Part ${part.n}: open with a one-line recap of Part ${part.n - 1} ("In part ${part.n - 1}, …") in the first or second beat`);
    checks.push({ id: "E9", pass: !e9.length, details: e9 });
  }

  // E10 length, counted before any voice request: the script fits its slot (the day's ~1 min video or the 30–45 s
  // one), and no beat says so much that its card would stay up longer than E6 allows once voiced.
  const e10: string[] = [];
  if (opts.topic?.length) {
    const L = LENGTHS[opts.topic.length], words = d.beats.reduce((n, b) => n + wordsOf(b.say).length, 0);
    if (words < L.words.min || words > L.words.max) e10.push(`this is the ${opts.topic.length} video: ${L.say}; the script has ${words} spoken words (allowed ${L.words.min}–${L.words.max})`);
  }
  d.beats.forEach((b, i) => {
    const n = wordsOf(b.say).length;
    if (n > BEAT_MAX_WORDS) e10.push(`beat ${i + 1} says ${n} words (max ${BEAT_MAX_WORDS} per beat, or its card stays up over ${BEAT_SECONDS.max} s): split it into two beats with two different cards`);
  });
  checks.push({ id: "E10", pass: !e10.length, details: e10 });

  // E11 no chatbot voice (Adonis, 2 Dec: "let it not be as if old ChatGPT is trying to explain a concept"): the
  // phrases that give it away, in what Kobi says or on screen. Plain code, no model.
  const e11: string[] = [];
  d.beats.forEach((b, i) => {
    const text = `${b.say} ${JSON.stringify(b.card)} ${JSON.stringify(b.then ?? "")}`;
    for (const [re, name] of CHATBOT) if (re.test(text)) e11.push(`beat ${i + 1}: "${name}" sounds like a chatbot; say it the way a friend would`);
  });
  checks.push({ id: "E11", pass: !e11.length, details: e11 });

  // E12 corner counter (Phase 3): code does the counting, so the draft only says what is counted and where.
  const e12: string[] = [], counted = d.beats.map((b, i) => ({ b, i })).filter(({ b }) => b.count);
  if (d.counter) {
    if (/\d/.test(d.counter.label)) e12.push(`counter label "${d.counter.label}" has a number in it: give only the word (e.g. "MISTAKES"); code counts`);
    if (counted.length < 2) e12.push(`the counter counts ${counted.length} beat(s): mark at least 2 beats with "count": true, or leave the counter out`);
    if (opts.topic?.format === "list" || opts.topic?.format === "countdown") e12.push("list videos get their counter from the pick cards: leave \"counter\" out");
  } else if (counted.length) e12.push('beats are marked "count": true but there is no "counter": add one ({"label", "mode"}) or remove the marks');
  for (const { b, i } of counted) if (b.card.kind === "hook" || b.card.kind === "cta") e12.push(`beat ${i + 1} is the ${b.card.kind}: it can't be counted`);
  checks.push({ id: "E12", pass: !e12.length, details: e12 });

  // E13 addresses (Phase 2c): a browser card's site is a placeholder or one the topic's sources name, so a card never
  // shows a real-looking address nobody checked.
  const e13: string[] = [];
  d.beats.forEach((b, i) => {
    const page = b.card.kind === "browser" ? b.card : b.card.kind === "hook" && b.card.show?.kind === "browser" ? b.card.show : undefined;
    if (!page) return;
    const host = page.url.split(/[/:]/)[0].toLowerCase().replace(/^www\./, "");
    if (urlHostAllowed(host, opts.topic)) return;
    e13.push(`beat ${i + 1}: "${host}" isn't a placeholder (${PLACEHOLDER_HOSTS.join(", ")}) or a site the sources name: use a placeholder`);
  });
  checks.push({ id: "E13", pass: !e13.length, details: e13 });

  // E8 captions: hashtags by Adonis's rules (knowledge/hashtags.md). Skipped only when the file doesn't exist.
  const tagFile = join(opts.root, "knowledge/hashtags.md");
  if (existsSync(tagFile)) {
    const e8 = checkHashtags(d, parseHashtagRules(readFileSync(tagFile, "utf8")));
    checks.push({ id: "E8", pass: !e8.length, details: e8 });
  }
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

/** E2 count check: "two things", "3 steps" … said over a list/steps/verdict/flow card. */
const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six"];
const COUNTED = /\b(two|three|four|five|six|[2-6])\s+(?:quick\s+|simple\s+|easy\s+|key\s+|main\s+|big\s+)?(things|steps|ways|checks|rules|fixes|tips|commands|settings|mistakes|reasons|places|tools|items|moves|parts|questions)\b/g;

/** E11: phrases that make a script sound like a chatbot explaining a concept (prompts/explainer.md lists them). */
const CHATBOT: [RegExp, string][] = [
  [/\blet'?s dive in\b|\bdive (right )?into\b/i, "let's dive in"], [/\bdelv(e|es|ing)\b/i, "delve"],
  [/\bin today'?s (video|fast[- ]paced|digital|world)\b/i, "in today's…"], [/\bit'?s (important|worth) not(e|ing)\b/i, "it's important to note"],
  [/\bin conclusion\b/i, "in conclusion"], [/\bgame[- ]?changer\b/i, "game-changer"], [/\bseamless(ly)?\b/i, "seamless"],
  [/\bleverag(e|es|ing)\b/i, "leverage"], [/\b(unlock|harness) the power\b/i, "unlock the power"], [/\belevate your\b/i, "elevate your"],
  [/\blevel up\b/i, "level up"], [/\bsupercharg(e|es|ed|ing)\b/i, "supercharge"], [/\bwhether you'?re an? .{1,40} or an? /i, "whether you're a… or a…"],
  [/\blook no further\b/i, "look no further"], [/\bwithout further ado\b/i, "without further ado"], [/\b(first|next) up\b/i, "first up / next up"],
  [/\bcheck (these|this|them) out\b/i, "check these out"], [/\bworth checking out\b/i, "worth checking out"],
];

/** E6 pacing, once real timings exist. */
export function checkTiming(beats: TimedBeat[], voice: VoiceData, target: { min: number; max: number } = EXPLAINER_TARGET): { check: CheckResult; warnings: string[] } {
  const details: string[] = [], warnings: string[] = [];
  beats.forEach((b, i) => {
    const s = b.t1 - b.t0;
    if (s < BEAT_SECONDS.min) details.push(`beat ${i + 1} is on screen ${s.toFixed(1)} s (min ${BEAT_SECONDS.min} s: merge it or say more)`);
    if (s > BEAT_SECONDS.max) details.push(`beat ${i + 1} holds one card for ${s.toFixed(1)} s (max ${BEAT_SECONDS.max} s: split it)`);
  });
  if (voice.duration > EXPLAINER_MAX_SECONDS) details.push(`voice is ${voice.duration.toFixed(0)} s (max ${EXPLAINER_MAX_SECONDS})`);
  if (voice.duration < target.min || voice.duration > target.max)
    warnings.push(`voice is ${voice.duration.toFixed(0)} s; target is ${target.min}–${target.max} s`);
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

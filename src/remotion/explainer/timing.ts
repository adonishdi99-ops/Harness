/**
 * timing.ts — pure timing helpers for the explainer template (no React, no fonts), so tests can import them.
 * Everything here works on the voice's word timestamps: things land on the words Kobi says.
 */
import type { Counter, TimedBeat } from "../../explainer.schema.ts";

type Words = { w: string; start: number; end: number }[];

export const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "it", "is", "your", "you", "for", "with", "this", "that", "just", "its", "it's", "are", "be"]);
/** Content words of a phrase (3+ letters, no filler), used to find when Kobi says an item's words. */
// dots stay inside names ("business.google.com") but not at a sentence end: "bill." must match "bill"
export const toks = (s: string) => s.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).map((w) => w.replace(/\.+$/, ""))
  .filter((w) => w.length >= 3 && !STOP.has(w));

/** When a beat's "then" lands (Phase 2), local seconds. The stamp / first chip: the start of the beat's second
 *  sentence; with one sentence, the first key said after a third of the beat, else halfway. Later chips: when
 *  Kobi says one of their words, else spaced out after the first. Never before the card has landed (0.8 s) and
 *  never in the last half second. */
export function thenTimes(b: TimedBeat, W: Words): number[] {
  if (!b.then) return [];
  const dur = b.t1 - b.t0, local = (i: number) => W[i].start - b.t0 - 0.05, fit = (x: number) => Math.max(0.8, Math.min(x, dur - 0.5));
  let base: number | undefined;
  for (let i = b.w0 + 1; i <= b.w1 && base === undefined; i++) if (/[.?!]$/.test(W[i - 1].w)) base = local(i);
  if (base === undefined) {
    const keys = new Set(b.keys.map(bare));
    for (let i = b.w0; i <= b.w1 && base === undefined; i++) if (keys.has(bare(W[i].w)) && local(i) > dur / 3) base = local(i);
  }
  const first = fit(base ?? dur / 2);
  if ("stamp" in b.then) return [first];
  const out = [first], n = b.then.chips.length, step = Math.min(0.7, Math.max(0.3, (dur - 0.5 - first) / n));
  let from = b.w0;
  while (from <= b.w1 && local(from) < first) from++;
  for (let j = 1; j < n; j++) {
    const want = new Set(toks(b.then.chips[j]));
    let at: number | undefined;
    for (let i = from; i <= b.w1 && at === undefined; i++) if (toks(W[i].w).some((w) => want.has(w))) { at = local(i); from = i + 1; }
    out.push(fit(Math.max(out[j - 1] + 0.3, at ?? out[j - 1] + step)));
  }
  return out;
}


/**
 * When each item of a card lands (local seconds): the moment Kobi first says one of its words.
 * Fix (3 Dec, Adonis on the first Phase 2 video: "it was saying the second one, but the third one showed"):
 *  - words that appear in more than one item ("your", "business") don't count: they can't tell which item he's on;
 *  - `ordered` cards (lists, flows, chats, compare) never show an item before the one above it (≥ 0.35 s apart);
 *  - an item he says in other words lands between its neighbours, not in a fixed slot that may come after the next one.
 * Returns undefined when nothing matched (the card keeps its own even timing). Empty items stay undefined.
 */
export function itemCues(items: string[], b: Pick<TimedBeat, "t0" | "t1" | "w0" | "w1">, W: Words, ordered: boolean): (number | undefined)[] | undefined {
  const dur = b.t1 - b.t0, own = items.map((it) => toks(it)), count = new Map<string, number>();
  own.forEach((ts) => new Set(ts).forEach((t) => count.set(t, (count.get(t) ?? 0) + 1)));
  let from = b.w0;
  const raw = own.map((ts, k): number | undefined => {
    if (!items[k]) return undefined;
    const distinct = ts.filter((t) => count.get(t) === 1), want = new Set(distinct.length ? distinct : ts);
    for (let i = from; i <= b.w1; i++) if (toks(W[i].w).some((w) => want.has(w))) { from = i + 1; return Math.max(0, W[i].start - b.t0 - 0.12); }
    return undefined;
  });
  if (!ordered) return raw;
  if (raw.every((x) => x === undefined)) return undefined;
  const out: number[] = [], GAP = 0.35, n = items.length;
  for (let i = 0; i < n; i++) {
    const prev = i ? out[i - 1] : undefined;
    let at = raw[i];
    if (at === undefined) {
      // between the previous item and the next one he does say; after the last match, spread over the rest of the beat
      const j = raw.findIndex((x, k) => k > i && x !== undefined), p = prev ?? 0.25;
      const next = j >= 0 ? raw[j]! : Math.max(p + GAP * (n - i), dur * 0.8), steps = (j >= 0 ? j : n) - i + 1;
      at = prev === undefined && j >= 0 ? Math.min(0.25, next - GAP) : p + (next - p) / steps;
    }
    out.push(prev === undefined ? Math.max(0, at) : Math.max(at, prev + GAP));
  }
  return out;
}

/**
 * Phase 5 (6 Dec): chapter wipes. A beat that starts a new chapter (after the first one; the hook → first card is
 * the push) gets a 0.3 s panel sweeping across the card area with the chapter name. The start of the LAST chapter
 * is the payoff ("THE FIX", "THE BEST ONE", the last pick): its panel is the accent colour, the video's one accent
 * flash. Videos with fewer than two chapters get none. Never on the CTA.
 */
export type Wipe = { at: number; label: string; payoff: boolean };
export function chapterWipes(beats: TimedBeat[]): Wipe[] {
  const starts = beats.map((b, i) => ({ b, i })).filter(({ b, i }) => i > 0 && b.chapter && b.card.kind !== "cta");
  if (starts.length < 2) return [];
  const last = starts[starts.length - 1].i;
  return starts.filter(({ i }) => i > 1).map(({ b, i }) => ({ at: b.t0, label: b.chapter!, payoff: i === last }));
}
/** The wipe's motion, seconds around the chapter start: in over WIPE_IN before it, held, out over WIPE_OUT after.
 *  Exits faster than entrances. Returns the panel's x offset (px, 0 = covering) or null when off screen. */
export const WIPE_IN = 0.16, WIPE_HOLD = 0.04, WIPE_OUT = 0.12;
export function wipeX(w: Wipe, t: number): number | null {
  const d = t - w.at;
  if (d < -WIPE_IN || d > WIPE_HOLD + WIPE_OUT) return null;
  const easeOut = (x: number) => 1 - (1 - x) ** 3, easeIn = (x: number) => x ** 3;
  if (d < 0) return 1080 * (1 - easeOut((d + WIPE_IN) / WIPE_IN));
  if (d <= WIPE_HOLD) return 0;
  return -1080 * easeIn((d - WIPE_HOLD) / WIPE_OUT);
}

/**
 * Phase 4 (7 Dec): Kobi acting. Before this, code picked his move from the card kind and the writer almost never
 * overrode it ("auto" on ~59 of 60 beats), so he pointed at nearly every card. Now the video's structure picks:
 *  - compare → hands on head at the bad side, thumbs up when the good side lands ("ohNoThenFix");
 *  - verdict / pick cards and the payoff chapter (the one with the accent wipe) → thumbs up, then he points at it;
 *  - stat → shocked; hook → wave (first) / neutral; the rest → point.
 *  - an "auto" gesture never repeats the previous beat's: it falls back to pointing.
 * The writer can still choose any move for a beat (KOBI_MOVES), including shrug / handsOnHead / thumbsUp.
 */
export type Act = "wave" | "point" | "think" | "shocked" | "neutral" | "shrug" | "handsOnHead" | "thumbsUp" | "ohNoThenFix";
export function pickActs(beats: TimedBeat[]): Act[] {
  const payoff = chapterWipes(beats).find((w) => w.payoff)?.at;
  const out: Act[] = [];
  let last: Act | undefined; // the gesture the previous beat ended on
  beats.forEach((b, i) => {
    let act: Act;
    if (b.kobi !== "auto") act = b.kobi;
    else {
      const k = b.card.kind;
      act = k === "hook" ? (i === 0 ? "wave" : "neutral") : k === "compare" ? "ohNoThenFix" : k === "stat" ? "shocked"
        : k === "verdict" || k === "pick" || (b.t0 === payoff && k !== "cta") ? "thumbsUp" : "point";
      const first = act === "ohNoThenFix" ? "handsOnHead" : act;
      if (first !== "point" && first !== "neutral" && first === last) act = "point";
    }
    out.push(act);
    last = act === "ohNoThenFix" ? "thumbsUp" : act;
  });
  return out;
}

/** How long before a word the pose key goes in, so the spring arrives (and overshoots) as the word is said. */
export const GESTURE_LEAD = 0.15;
/**
 * When a gesture hits (absolute seconds): on the loudest word (3+ letters, not filler like "your") in the first part of the beat after
 * `from` (when he has arrived at his spot), so the move and the stress in his voice land on the same frame.
 * Loudness = the voice envelope's peak over the word (the same data the head nods use). No word → `from`.
 */
export function hitTime(b: TimedBeat, W: Words, env: number[], fps: number, from: number): number {
  const until = from + Math.min(1.2, (b.t1 - b.t0) * 0.5);
  let best = -1, at = from;
  for (let i = b.w0; i <= b.w1; i++) {
    const w = W[i];
    if (w.start < from || w.start > until || bare(w.w).length < 3 || STOP.has(bare(w.w))) continue;
    let loud = 0;
    for (let f = Math.floor(w.start * fps); f <= Math.ceil(w.end * fps); f++) loud = Math.max(loud, env[f] ?? 0);
    if (loud > best) { best = loud; at = w.start; }
  }
  return Math.max(from, at - GESTURE_LEAD);
}

/**
 * Phase 3 (7 Dec): the corner counter's ticks. Every number comes from counting beats: the writer's `count: true`
 * beats (with the draft's counter), or, with no counter, a list video's pick cards ("LEFT 3"). Each tick lands
 * when Kobi first says one of the beat's caption keys (that's him naming the item), else 0.35 s into the beat;
 * never later than 1.5 s in.
 * "up" shows 1, 2, 3; "left" shows how many are still to come after this one and "LAST ONE" on the last.
 * The counter goes away when the CTA starts. Null when the video counts nothing (fewer than 2 beats).
 */
export type CounterTicks = { label: string; ticks: { at: number; value: string }[]; until: number };
export function counterTicks(beats: TimedBeat[], counter: Counter | undefined, W: Words): CounterTicks | null {
  const counted = counter ? beats.filter((b) => b.count) : beats.filter((b) => b.card.kind === "pick");
  if (counted.length < 2) return null;
  const { label, mode } = counter ?? { label: "LEFT", mode: "left" as const };
  const ticks = counted.map((b, k) => {
    const keys = new Set(b.keys.map(bare));
    let at = b.t0 + 0.35;
    for (let i = b.w0; i <= b.w1; i++) if (keys.has(bare(W[i].w)) && W[i].start >= b.t0 + 0.2) { at = W[i].start; break; }
    at = Math.min(at, b.t0 + Math.min(1.5, (b.t1 - b.t0) * 0.4)); // a key said late in the beat would leave the old number up too long
    const left = counted.length - k - 1;
    return { at, value: mode === "up" ? String(k + 1) : left ? String(left) : "LAST ONE" };
  });
  const cta = beats.find((b) => b.card.kind === "cta");
  return { label, ticks, until: cta ? cta.t0 : beats[beats.length - 1].t1 };
}

// Phase 2c card timing (pure, so tests can import it; cards.tsx re-exports these)
/** When item i of n appears inside a beat of `dur` seconds. */
export const itemAt = (i: number, n: number, dur: number) => 0.25 + (Math.max(0.6, dur - 1.2) * i) / Math.max(1, n);

/** When a browser card's URL has finished typing (local s). */
export const urlDoneAt = (c: { url: string }) => 0.25 + c.url.length * 0.028;

/** When a "merged" PR card flips from Open to Merged (local s): after its last diff line has landed. */
export function prMergeAt(c: { status: string; diff: unknown[] }, dur: number, cues?: (number | undefined)[]): number | undefined {
  if (c.status !== "merged") return undefined;
  const last = Math.max(...c.diff.map((_, i) => cues?.[i] ?? itemAt(i, c.diff.length, dur)));
  return Math.min(Math.max(last + 0.7, dur * 0.55), dur - 0.6);
}

/** When a settings card's chosen row flips (local s): when Kobi says that row's words, else a bit before halfway. */
export function settingsFlipAt(c: { flip?: number }, dur: number, cues?: (number | undefined)[]): number | undefined {
  if (!c.flip) return undefined;
  return Math.min(Math.max(0.7, cues?.[c.flip - 1] ?? dur * 0.4), dur - 0.6);
}

/** When a demo card flips from broken to fixed (local s): on the first caption key Kobi says in the second half of the
 *  beat's life, else a bit before halfway; always long enough on both sides to be read. */
export function demoFlipAt(dur: number, key?: number): number {
  return Math.min(Math.max(1.4, key && key > dur * 0.3 ? key : dur * 0.45), Math.max(1.4, dur - 1.4));
}
/** When meter row i starts moving (local s). */
export const meterAt = (i: number, n: number, dur: number, cues?: (number | undefined)[]) => Math.min(cues?.[i] ?? itemAt(i, n, dur), Math.max(0.2, dur - 1.2));

/**
 * timing.ts — pure timing helpers for the explainer template (no React, no fonts), so tests can import them.
 * Everything here works on the voice's word timestamps: things land on the words Kobi says.
 */
import type { TimedBeat } from "../../explainer.schema.ts";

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

/**
 * Explainer — Kobi explains one tech idea, card by card. Props = ExplainerScene (compiled by
 * src/harness/explainer.ts): every beat's t0/t1 comes from the real word timestamps, so each card
 * lands on the words that introduce it. Ends with the signature ultra-wide "Kobi here." outro.
 *
 * Layout (1080×1920), three fixed zones (Phase 1, 2 Dec, from Adonis's reference videos): "// 02 · chapter" + dots
 * y≈150 · caption y≈228–478 (left-aligned, ≤ 2 lines, building word by word) · card y≈560–1200 · Kobi big along
 * the bottom, stepping between three spots (left / centre / centre-right) when the card changes, always fully in frame.
 *
 * V2 (after Adonis's reference reel): fewer, bigger caption words with ONE italic-serif accent word;
 * a chapter tracker; a "camera" that pushes in on every card and punches in on the important line
 * (scaling around the point Kobi points at, so his aim stays true); Kobi full size for the hook and
 * the CTA, smaller while a card needs the room.
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { ACCENT_GLYPHS, LOOKS, WARDROBE, pickLook, type Look } from "../../brand.ts";
import type { ExplainerScene } from "../../harness/explainer.ts";
import type { TimedBeat } from "../../explainer.schema.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot, type LookKey, type PoseKey } from "../mascot/Mascot.tsx";
import { Outro, outroSeconds } from "../parts/Outro.tsx";
import { AREA, CardView, ThenLayer, cardAnchor, cardShift, itemAt, prMergeAt, settingsFlipAt, urlDoneAt, type Pal } from "./cards.tsx";
import { GESTURE_LEAD, bare, demoFlipAt, meterAt, chapterWipes, counterTicks, hitTime, itemCues, pickActs, thenTimes, wipeX, type CounterTicks } from "./timing.ts";

/** Gap between the last word and the hard cut to the outro. */
const CUT_AFTER = 0.25;
export const explainerSeconds = (s: ExplainerScene) => s.voice.duration + CUT_AFTER + outroSeconds(s.outro);

const KOBI_W = 620, KOBI_TOP = 1920 - 356 * (KOBI_W / 320), KOBI_S = KOBI_W / 320;
/** Where Kobi can stand (Placement.left). RIGHT stops short of TikTok/Reels' like–comment–share
 *  column, so his face never sits under the buttons. */
// Phase 1 (2 Dec): he stays full size now, so the side spots keep his whole body (and a pointing arm) in frame
const STATION = { left: 40, center: 230, right: 340 } as const;
type Station = keyof typeof STATION;
/** His eyes on screen when standing at `left`: looking here = looking at the viewer. */
const viewer = (left: number): [number, number] => [left + (200 - 40) * KOBI_S, KOBI_TOP + (253 - 128) * KOBI_S];
const MOVE_S = 0.55; // seconds to step from one spot to another
const DISPLAY = fontFamily("display"), ACCENT = fontFamily("accent"), MONO = fontFamily("mono");
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Kobi's spots, poses and gaze for the whole video. He moves only when the card changes: hook and
 *  CTA in the centre facing you; otherwise he steps to the side away from what he's explaining and
 *  points across at it (right arm from the left, left arm from the right).
 *  Phase 4: the gesture per beat comes from pickActs (timing.ts) and hits on the loudest word near the start of
 *  the beat (hitTime), not on the beat's first frame. */
function choreography(beats: TimedBeat[], end: number, W: ExplainerScene["voice"]["words"], env: number[], fps: number): { poses: PoseKey[]; looks: LookKey[]; moves: [number, number][] } {
  const poses: PoseKey[] = [], looks: LookKey[] = [], moves: [number, number][] = [];
  const acts = pickActs(beats);
  let at: Station = "center";
  beats.forEach((b, i) => {
    const a = cardAnchor(b.card), dur = b.t1 - b.t0, t = b.t0, move = acts[i];
    // where to stand: centred to talk to you, else opposite the focus point (alternate when it's central)
    let next: Station = b.card.kind === "hook" || b.card.kind === "cta" || move === "wave" ? "center"
      : a[0] > 600 ? "left" : a[0] < 480 ? "right" : at === "left" ? "right" : "left";
    if (b.card.kind === "cta") next = "center";
    const from = STATION[at], to = STATION[next], moving = from !== to;
    if (moving) moves.push([Math.max(0, t - 0.1), to]);
    at = next;
    const V = viewer(to), land = t + (moving ? MOVE_S : 0);  // gestures start once he has arrived
    const toCard = V[0] < a[0];
    const arm = (toCard ? "pointAt" : "pointAtL") as "pointAt" | "pointAtL";
    const thumb = (toCard ? "thumbsUp" : "thumbsUpL") as "thumbsUp" | "thumbsUpL"; // same arm as the point, so it swings into it
    const hit = hitTime(b, W, env, fps, land);
    const back = hit + Math.min(2.2, dur * 0.55);
    const calm = Math.min(t + dur - 0.2, hit + Math.min(1.6, dur * 0.6)); // when a held gesture lets go
    looks.push([t, move === "wave" || move === "neutral" ? V : a]); // eyes lead the step
    if (move === "wave") { poses.push([t, "wave"], [t + Math.min(1.4, dur * 0.6), "neutral"]); }
    else if (move === "point") { poses.push([hit, arm, a], [back, "neutral"]); looks.push([back + 0.1, V]); }
    else if (move === "think") { poses.push([land, "thinking"], [t + dur * 0.45, arm, a], [t + dur * 0.8, "neutral"]); looks.splice(-1, 1, [t, [a[0], a[1] - 200]], [t + dur * 0.45, a]); looks.push([t + dur * 0.8, V]); }
    else if (move === "shocked" || move === "handsOnHead" || move === "shrug") {
      // a reaction: he looks at the card, reacts to you on the stressed word, then settles
      poses.push([hit, move], [calm, "neutral"]); looks.push([hit, V], [calm + 0.1, a]);
    } else if (move === "thumbsUp") {
      // thumbs up to you, then the same arm swings over to point at the card
      const swing = Math.min(hit + Math.min(1.1, dur * 0.35), t + dur - 0.6);
      poses.push([hit, thumb], [swing, arm, a], [Math.max(swing + 0.6, Math.min(swing + 1.8, t + dur - 0.2)), "neutral"]);
      looks.push([hit, V], [swing, a]);
    } else if (move === "ohNoThenFix") {
      // compare: hands on head while the bad side is up, thumbs up when the good side lands
      const cue = itemCues([(b.card as { bad: string }).bad, (b.card as { good: string }).good], b, W, true)?.[1];
      const good = Math.max(hit + 0.7, t + (cue ?? dur * 0.55) - GESTURE_LEAD);
      poses.push([hit, "handsOnHead"], [good, thumb], [Math.max(good + 0.6, Math.min(good + 1.4, t + dur - 0.2)), "neutral"]);
      // a reaction held for seconds looks stuck: after ~1.5 s he points at the card until the good side lands
      if (good - hit > 2.1) poses.push([hit + 1.5, arm, a]);
      looks.push([hit, a], [good, V]);
    }
    else poses.push([t, "neutral"]);
  });
  poses.push([end - 0.4, "neutral"]);
  if (!looks.length || looks[0][0] > 0) looks.unshift([0, viewer(STATION.center)]);
  const byTime = <T extends [number, ...unknown[]]>(x: T, y: T) => x[0] - y[0];
  return { poses: poses.sort(byTime), looks: looks.sort(byTime), moves };
}

function stage(moves: [number, number][], t: number, fps: number): { left: number; bounce: number; lean: number } {
  let left: number = STATION.center, prev: number = STATION.center, bounce = 0, lean = 0;
  for (const [at, to] of moves) {
    if (t < at) break;
    const k = spring({ frame: Math.round((t - at) * fps), fps, config: { damping: 16, stiffness: 120, mass: 0.8 } });
    const kPrev = spring({ frame: Math.round((t - at) * fps) - 1, fps, config: { damping: 16, stiffness: 120, mass: 0.8 } });
    left = prev + (to - prev) * k;
    const raw = (t - at) / MOVE_S;
    if (raw < 1) bounce = -Math.abs(Math.sin(raw * Math.PI * 2)) * 18;
    lean = Math.max(-7, Math.min(7, (to - prev) * (k - kPrev) * 0.18));
    prev = to;
  }
  return { left, bounce, lean };
}

/** Caption phrases: a clause of up to 8 words (two lines), building word by word; broken at a sentence end or a
 *  pause once it has 4+ words, never across beats (Phase 1: the references build a sentence, not 4-word flashes). */
function phrases(scene: ExplainerScene): { i0: number; i1: number; keys: Set<string> }[] {
  const out: { i0: number; i1: number; keys: Set<string> }[] = [], W = scene.voice.words;
  for (const b of scene.beats) {
    const keys = new Set(b.keys.map(bare));
    let cur: { i0: number; i1: number; keys: Set<string> } | null = null;
    for (let i = b.w0; i <= b.w1; i++) {
      if (!cur) { cur = { i0: i, i1: i, keys }; out.push(cur); }
      cur.i1 = i;
      // break at a sentence end, at a comma once there are 2+ words, or at 4 words; never leave 1 word alone at a beat's end
      const n = cur.i1 - cur.i0 + 1, left = b.w1 - i;
      // two lines at 76 px hold ~40 characters (32 leaves room for wrapping): count letters too, not just words ("business.google.com/add")
      const chars = W.slice(cur.i0, i + 2).map((x) => x.w).join(" ").length;
      if ((/[.?!]$/.test(W[i].w) || (/[,;:]$/.test(W[i].w) && n >= 4) || n >= 8 || chars > 32) && left > 1) cur = null;
    }
  }
  return out;
}

const Captions: React.FC<{ scene: ExplainerScene; t: number; P: Pal; fps: number }> = ({ scene, t, P, fps }) => {
  const W = scene.voice.words, all = phrases(scene), cur = all.filter((p) => W[p.i0].start <= t + 0.05).pop();
  if (!cur || t > W[cur.i1].end + 0.4) return null;
  // the phrase's accent word: a "key" if it has one, else none (accent stays rare, so it means something)
  // left-aligned, two lines at most, unspoken words faint; key words in the accent colour (one style only:
  // no font switching, so the eye reads one sentence)
  return (
    <div style={{ position: "absolute", top: 228, left: 64, right: 64, height: 250, display: "flex", flexWrap: "wrap", alignContent: "flex-start",
      fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, lineHeight: 1.12, color: P.ink, letterSpacing: -1.5 }}>
      {W.slice(cur.i0, cur.i1 + 1).map((w, i) => {
        const on = t >= w.start - 0.03, key = cur.keys.has(bare(w.w));
        const k = spring({ frame: Math.round((t - w.start + 0.03) * fps), fps, config: { damping: 14, stiffness: 220 } });
        return (
          <span key={i} style={{ display: "inline-block", marginRight: 20, opacity: on ? 0.22 + 0.78 * clamp(k * 1.5) : 0.22,
            transform: `translateY(${on ? (1 - k) * 10 : 0}px)`, color: key && on ? P.accent : P.ink }}>
            {w.w}
          </span>
        );
      })}
    </div>
  );
};

/** Fallback labels when the writer gave no chapter names (older drafts). Never "the hook": viewers don't need the jargon. */
const CHAPTER: Record<string, string> = { code: "THE CODE", terminal: "TERMINAL", chat: "ASK THE AI", post: "EXAMPLE", checklist: "CHECKLIST",
  browser: "LOOK", pr: "THE FIX", settings: "SETTINGS", demo: "LOOK", meter: "WHAT HAPPENS",
  steps: "THE FIX", compare: "DO / DON'T", stat: "THE NUMBER", screenshot: "LOOK", flow: "HOW IT HAPPENS", verdict: "CHECK", concept: "THE IDEA", pick: "THE LIST", cta: "YOUR TURN" };

/** Phase 3: the corner counter ("MISTAKES 2", "LEFT 3", "LAST ONE"). The number rolls: the old one slides up and out,
 *  the new one comes up from below, on the word that names the item (a tick sound on the same frame, see sfx).
 *  Ink, not accent: the payoff wipe stays the video's one accent flash. */
const CounterView: React.FC<{ c: CounterTicks; t: number; P: Pal; fps: number }> = ({ c, t, P, fps }) => {
  const j = c.ticks.filter((x) => x.at <= t).length - 1;
  const show = spring({ frame: Math.round((t - c.ticks[0].at) * fps), fps, config: { damping: 15, stiffness: 220 } });
  const roll = spring({ frame: Math.round((t - c.ticks[Math.max(0, j)].at) * fps), fps, config: { damping: 14, stiffness: 260 } });
  const text = (v: string) => (/^\d+$/.test(v) ? `${c.label} ${v}` : v);
  const cur = c.ticks[Math.max(0, j)].value, prev = j > 0 ? c.ticks[j - 1].value : null;
  const line = (v: string, y: number, o: number) => (
    <div style={{ position: "absolute", right: 0, top: 0, whiteSpace: "nowrap", transform: `translateY(${y}px)`, opacity: o }}>{text(v)}</div>
  );
  return (
    <div style={{ position: "relative", height: 46, minWidth: 240, overflow: "hidden", fontFamily: MONO, fontWeight: 700, fontSize: 32, letterSpacing: 2,
      lineHeight: "46px", color: P.ink, opacity: clamp(show * 1.4), transform: `scale(${0.8 + 0.2 * clamp(show)})`, transformOrigin: "right center" }}>
      {prev !== null && roll < 1 && line(prev, -46 * roll, 1 - roll)}
      {line(cur, prev === null ? 0 : 46 * (1 - roll), prev === null ? 1 : clamp(roll * 1.5))}
    </div>
  );
};

const Tracker: React.FC<{ beats: TimedBeat[]; t: number; P: Pal; fps: number; end: number; part?: { n: number; of: number }; counter?: CounterTicks | null }> = ({ beats, t, P, fps, end, part, counter }) => {
  const i = Math.max(0, beats.findIndex((b) => t >= b.t0 && t < b.t1));
  if (t >= end) return null;
  const usesChapters = beats.some((b) => b.chapter);
  // the chapter carries on until a later beat starts a new one; the hook shows only the dots
  const own = beats.slice(1, i + 1).map((b) => b.chapter).filter(Boolean).pop();
  const label = i === 0 ? "" : usesChapters ? (beats[i].card.kind === "cta" ? beats[i].chapter ?? "YOUR TURN" : own ?? "") : CHAPTER[beats[i].card.kind] ?? "";
  const startedAt = beats.slice(0, i + 1).reduce((acc, b, j) => (j === 0 || b.chapter || !usesChapters ? b.t0 : acc), beats[0].t0);
  const k = spring({ frame: Math.round((t - startedAt) * fps), fps, config: { damping: 16, stiffness: 200 } });
  return (
    <div style={{ position: "absolute", top: 150, left: 64, right: 64, display: "flex", justifyContent: "flex-start", alignItems: "center", gap: 12 }}>
      {part && <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 26, letterSpacing: 2, background: P.accent, color: P.onAccent, padding: "9px 18px", borderRadius: 999 }}>
        PART {part.n} OF {part.of}
      </div>}
      {/* "// 02 · create": a quiet label, like a code comment, not a pill */}
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 28, letterSpacing: 1, color: P.muted, textTransform: "lowercase",
        transform: `translateY(${(1 - k) * -10}px)`, opacity: clamp(k * 1.4), whiteSpace: "nowrap" }}>
        {`// ${String(i + 1).padStart(2, "0")}${label ? ` · ${label}` : ""}`}
      </div>
      <div style={{ flex: 1 }} />
      {/* Phase 3: from the first tick to the CTA the counter takes the dots' place, so the bar doesn't get crowded */}
      {counter && t >= counter.ticks[0].at && t < counter.until ? <CounterView c={counter} t={t} P={P} fps={fps} /> : beats.map((_, j) => (
        <div key={j} style={{ width: j === i ? 34 : 12, height: 12, borderRadius: 6, background: j <= i ? (j === i ? P.accent : P.ink) : "transparent",
          border: `3px solid ${j === i ? P.accent : P.muted}`, opacity: j < i ? 0.45 : 1 }} />
      ))}
    </div>
  );
};

// ---------------------------------------------------------------- V2.2b: motion that follows the words

const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3);

/** Local times when each item of a card should land: the moment Kobi first says one of its words (in order).
 *  An item whose words he never says falls back to even timing inside the card. */
function revealCues(b: TimedBeat, W: ExplainerScene["voice"]["words"]): (number | undefined)[] | undefined {
  const c = b.card;
  if (c.kind === "stat") { // the count-up starts when Kobi says the number
    const want = bare(c.value);
    for (let i = b.w0; i <= b.w1; i++) if (want && bare(W[i].w) === want) return [Math.max(0, W[i].start - b.t0 - 0.12)];
    return undefined;
  }
  // Phase 2: pick / concept / chat parts land on their words too (cards.tsx caps how late)
  const items = c.kind === "checklist" || c.kind === "steps" ? c.items : c.kind === "verdict" ? c.items.map((x) => x.text)
    : c.kind === "flow" ? c.nodes.map((x) => x.label) : c.kind === "compare" ? [c.bad, c.good]
    : c.kind === "pick" ? [c.does, c.tag ?? ""] : c.kind === "concept" ? [c.word, c.sub ?? ""] : c.kind === "chat" ? c.messages.map((m) => m.text)
    : c.kind === "browser" ? c.lines : c.kind === "pr" ? c.diff.map((x) => x.text) : c.kind === "settings" || c.kind === "meter" ? c.rows.map((r) => r.label) : null;
  if (!items) return undefined;
  // lists, flows, chats, compare, pages and diffs show their items strictly in order; a pick's line/tag, a concept's
  // word/sub and settings rows (all on screen from the start; only the flipped row needs its moment) don't need it
  return itemCues(items, b, W, c.kind !== "pick" && c.kind !== "concept" && c.kind !== "settings");
}

/** Highlighter (Phase 2): each caption key with the local time Kobi first says it in this beat. */
function marksFor(b: TimedBeat, W: ExplainerScene["voice"]["words"]): { w: string; at: number }[] {
  const out: { w: string; at: number }[] = [];
  for (const k of b.keys) {
    for (let i = b.w0; i <= b.w1; i++) if (bare(W[i].w) === bare(k)) { out.push({ w: k, at: Math.max(0, W[i].start - b.t0 - 0.05) }); break; }
  }
  return out;
}

/** A pick card's place in its list: "2 of 4", counted over the whole video. A countdown counts down: 4, 3, 2, 1. */
function pickPlace(beats: TimedBeat[], i: number, countdown = false): { n: number; of: number; countdown?: boolean } | undefined {
  if (beats[i].card.kind !== "pick") return undefined;
  const of = beats.filter((b) => b.card.kind === "pick").length, k = beats.slice(0, i + 1).filter((b) => b.card.kind === "pick").length;
  return countdown ? { n: of - k + 1, of, countdown: true } : { n: k, of };
}

/** When the important line lights up: the first caption key Kobi says in this beat. */
function keyAt(b: TimedBeat, W: ExplainerScene["voice"]["words"]): number | undefined {
  const keys = new Set(b.keys.map((k) => bare(k)));
  for (let i = b.w0; i <= b.w1; i++) if (keys.has(bare(W[i].w))) return Math.max(0, W[i].start - b.t0 - 0.05);
  return undefined;
}

/** Scene changes, never hard cuts (motion-graphics rule: "premium = one object changing shape").
 *  - morph (default, inside a chapter): the old card squashes into a thin bar at the centre, the bar
 *    then opens up into the new card. Read as ONE object changing shape, not two slides.
 *  - fly (a new chapter starts): the camera flies into the old card, the new section opens behind it.
 *  - push (hook → first card): the hook slides away, the story arrives.
 *  Exits are quicker than entrances. Times are in seconds from the new beat's start. */
type Move = "push" | "fly" | "morph";
const EXIT = 0.2, ENTER = 0.38, TRANS = EXIT + ENTER;
const moveFor = (beats: TimedBeat[], i: number): Move => (i === 1 ? "push" : beats[i].chapter || beats[i].card.kind === "cta" ? "fly" : "morph");
const MORPH_ORIGIN = `540px ${AREA.top + 300}px`;
function exitStyle(m: Move, local: number): React.CSSProperties {
  const e = ease(local / EXIT);
  if (m === "push") return { transform: `translateX(${-e * 1080}px)` };
  if (m === "fly") return { transform: `scale(${1 + 0.5 * e})`, opacity: 1 - e, filter: `blur(${10 * e}px)` };
  return { transform: `scale(${1 - 0.42 * e}, ${1 - 0.94 * e})`, transformOrigin: MORPH_ORIGIN, opacity: local > EXIT * 0.85 ? 0 : 1 };
}
function enterStyle(m: Move, local: number, fps: number): React.CSSProperties {
  const k = spring({ frame: Math.round((local - EXIT * (m === "morph" ? 1 : 0.4)) * fps), fps, config: { damping: 22, stiffness: 300 } }); // ~2% overshoot
  if (local < EXIT * (m === "morph" ? 1 : 0.4)) return { opacity: 0 };
  if (m === "push") return { transform: `translateX(${(1 - k) * 1080}px)` };
  if (m === "fly") return { transform: `scale(${0.8 + 0.2 * k})`, opacity: clamp(k * 1.6) };
  return { transform: `scale(${0.58 + 0.42 * k}, ${0.06 + 0.94 * k})`, transformOrigin: MORPH_ORIGIN };
}

/** Sound design: every sound lands on the same frame as the move it belongs to (our own synthesized
 *  files in public/sfx, quiet under the voice). Riser into a new chapter, soft thud on a morph, whoosh on
 *  fly/push, rising blips as items land, a stamp when something is stamped, a scan with the code sweep. */
function sfx(beats: TimedBeat[], W: ExplainerScene["voice"]["words"], counter?: CounterTicks | null): { at: number; src: string; volume: number }[] {
  const out: { at: number; src: string; volume: number }[] = [];
  const at = (t: number, src: string, volume: number) => out.push({ at: Math.max(0, t), src, volume });
  beats.forEach((b, i) => {
    const dur = b.t1 - b.t0, c = b.card, cues = revealCues(b, W), key = keyAt(b, W);
    if (i > 0) {
      const m = moveFor(beats, i);
      if (m === "fly" && b.card.kind !== "cta") at(b.t0 - 1.1, "sfx/riser.wav", 0.07);
      at(b.t0 - 0.03, m === "morph" ? "sfx/morph.wav" : "sfx/whoosh.wav", m === "morph" ? 0.18 : 0.1);
    }
    const n = c.kind === "checklist" || c.kind === "steps" || c.kind === "verdict" ? c.items.length : c.kind === "flow" ? c.nodes.length : 0;
    for (let k = 0; k < n; k++) {
      const t = b.t0 + (cues?.[k] ?? itemAt(k, n, dur));
      at(t, `sfx/blip${Math.min(k, 3)}.wav`, 0.12);
      if (c.kind === "verdict") at(t + 0.3, "sfx/stamp.wav", 0.16);
    }
    if (c.kind === "concept") at(b.t0 + 0.12, "sfx/stamp.wav", 0.2);
    if (c.kind === "pick") { at(b.t0 + 0.1, "sfx/stamp.wav", 0.18); if (c.tag) at(b.t0 + 0.85, "sfx/blip0.wav", 0.1); }
    if (c.kind === "code" && c.highlight) at(b.t0 + (key ?? Math.min(1.1, dur * 0.35)), "sfx/scan.wav", 0.1);
    if (c.kind === "cta") at(b.t0 + 0.1, "sfx/pop.wav", 0.14);
    // Phase 2c: the page lines and diff lines blip in, a merge thuds, a switch clicks, each on the frame it moves
    if (c.kind === "browser") c.lines.forEach((_, k) => at(b.t0 + Math.max(urlDoneAt(c) + 0.35 + k * 0.12, cues?.[k] ?? 0), `sfx/blip${Math.min(k, 3)}.wav`, 0.1));
    if (c.kind === "pr") {
      c.diff.forEach((_, k) => at(b.t0 + (cues?.[k] ?? itemAt(k, c.diff.length, dur)), `sfx/blip${Math.min(k, 3)}.wav`, 0.1));
      const m = prMergeAt(c, dur, cues); if (m !== undefined) at(b.t0 + m, "sfx/stamp.wav", 0.16);
    }
    if (c.kind === "settings") { const f = settingsFlipAt(c, dur, cues); if (f !== undefined) at(b.t0 + f, "sfx/tick.wav", 0.16); }
    if (c.kind === "demo") at(b.t0 + demoFlipAt(dur, key), "sfx/pop.wav", 0.16);
    if (c.kind === "meter") c.rows.forEach((_, k) => at(b.t0 + meterAt(k, c.rows.length, dur, cues), "sfx/scan.wav", 0.09));
    if (c.kind === "hook" && c.show && c.kicker) at(b.t0 + 1.5, "sfx/stamp.wav", 0.16);
    // Phase 2: the stamp thuds, chips blip, on the same frame they land
    thenTimes(b, W).forEach((x, k) => at(b.t0 + x, b.then && "stamp" in b.then ? "sfx/stamp.wav" : `sfx/blip${Math.min(k, 3)}.wav`, b.then && "stamp" in b.then ? 0.18 : 0.12));
  });
  for (const x of counter?.ticks ?? []) at(x.at, "sfx/tick.wav", 0.12); // Phase 3: the counter rolls on this frame
  return out;
}

/** The camera on the card: gentle push-in for the whole beat, plus a punch-in on the important line of
 *  code/terminal cards halfway through. It scales around the card's anchor (the point Kobi aims at), so
 *  his pointing stays on target while the card grows. */
function camera(b: TimedBeat, t: number, fps: number, punchAt?: number): { scale: number; origin: [number, number] } {
  const local = t - b.t0, dur = b.t1 - b.t0, a = cardAnchor(b.card);
  const push = 1.08 + 0.05 * clamp(local / Math.max(1, dur));
  const punchy = (b.card.kind === "code" && b.card.highlight) || b.card.kind === "terminal";
  const p = punchy && dur > 2.4 ? spring({ frame: Math.round((local - (punchAt ?? dur * 0.45)) * fps), fps, config: { damping: 18, stiffness: 120 } }) : 0;
  // never let the zoom push the card off screen: cap the scale so both side edges keep a 24 px margin
  const L = AREA.left, R = AREA.left + AREA.width, M = 24;
  const fit = Math.min(a[0] > L ? (a[0] - M) / (a[0] - L) : 9, R > a[0] ? (1080 - M - a[0]) / (R - a[0]) : 9);
  return { scale: Math.max(1, Math.min(1.18, fit, push + 0.09 * p)), origin: a };
}

/** Kobi's size: full for the hook and the CTA (he's the one talking to you), smaller while a card needs the room. */
function kobiScale(beats: TimedBeat[], t: number, fps: number): number {
  let from = 1, to = 1, at = 0;
  beats.forEach((b, i) => {
    if (t < b.t0) return;
    const big = (i === 0 && b.card.kind === "hook") || b.card.kind === "cta";
    // Phase 1 (2 Dec): he stays big; shrinking him to 74% under every card made him a small figure in an empty band
    const want = big ? 1 : 0.96;
    if (want !== to) { from = to; to = want; at = b.t0; }
  });
  const k = spring({ frame: Math.round((t - at) * fps), fps, config: { damping: 18, stiffness: 140 } });
  return from + (to - from) * k;
}

export const Explainer: React.FC<ExplainerScene> = (scene) => {
  const frame = useCurrentFrame(), { fps } = useVideoConfig(), t = frame / fps;
  const look: Look = LOOKS.find((l) => l.name === scene.look) ?? pickLook(scene.id);
  const P: Pal = { bg: look.bg, card: look.card, ink: look.ink, muted: look.muted, accent: look.accent, line: look.line, onAccent: look.onAccent, dark: look.dark };
  const D = scene.voice.duration;
  const counter = React.useMemo(() => counterTicks(scene.beats, scene.counter, scene.voice.words), [scene.beats, scene.counter, scene.voice.words]);
  const { poses, looks, moves } = React.useMemo(() => choreography(scene.beats, D, scene.voice.words, scene.voice.env, fps), [scene.beats, D, scene.voice, fps]);
  const st = stage(moves, t, fps);
  const beat = scene.beats.find((b) => t >= b.t0 && t < b.t1);

  // Only the very first card springs in and only the last one leaves before the outro; every change in
  // between is a scene transition (enterStyle/exitStyle) instead of fade-out + fade-in.
  const firstAndLast = (b: TimedBeat): React.CSSProperties => {
    const i = scene.beats.indexOf(b), last = i === scene.beats.length - 1;
    const inS = i === 0 ? spring({ frame: Math.round((t - b.t0) * fps), fps, config: { damping: 15, stiffness: 170 } }) : 1;
    const out = last ? clamp((t - (b.t1 - 0.16)) / 0.16) : 0;
    return { opacity: clamp(inS * 1.6) * (1 - out), transform: `translateY(${(1 - inS) * 60 - out * 40}px) scale(${0.94 + 0.06 * inS})` };
  };

  return (
    <AbsoluteFill style={{ background: P.bg }}>
      <Audio src={staticFile(scene.audio)} />
      {sfx(scene.beats, scene.voice.words, counter).map((x, i) => (
        <Sequence key={i} from={Math.round(x.at * fps)} durationInFrames={Math.round(0.6 * fps)} layout="none">
          <Audio src={staticFile(x.src)} volume={x.volume} />
        </Sequence>
      ))}
      <div style={{ position: "absolute", inset: 0, backgroundImage: `radial-gradient(${P.line} 2.5px, transparent 2.5px)`, backgroundSize: "44px 44px" }} />
      <Tracker beats={scene.beats} t={t} P={P} fps={fps} end={D} part={scene.part} counter={counter} />
      <Captions scene={scene} t={t} P={P} fps={fps} />
      {beat && t < D && (() => {
        const bi = scene.beats.indexOf(beat), prev = bi > 0 ? scene.beats[bi - 1] : undefined;
        const local = t - beat.t0, move = bi > 0 ? moveFor(scene.beats, bi) : "push", moving = bi > 0 && local < TRANS;
        // gentle idle drift so a card is never perfectly still
        const drift = `translateY(${Math.sin(t * 1.4) * 5}px) rotate(${Math.sin(t * 0.9) * 0.3}deg)`;
        const card = (b: TimedBeat, style: React.CSSProperties) => {
          const cam = camera(b, t, fps, keyAt(b, scene.voice.words));
          return (
            <div style={{ position: "absolute", inset: 0, ...style }}>
              <div style={{ position: "absolute", inset: 0, transform: `scale(${cam.scale})`, transformOrigin: `${cam.origin[0]}px ${cam.origin[1]}px` }}>
                <div style={{ position: "absolute", inset: 0, transform: drift }}>
                  <div style={{ position: "absolute", inset: 0, ...firstAndLast(b) }}>
                    <div style={{ position: "absolute", inset: 0, top: cardShift(b.card) }}>
                    <ThenLayer then={b.then} P={P} t={t - b.t0} fps={fps} at={thenTimes(b, scene.voice.words)} kind={b.card.kind}>
                      <CardView card={b.card} P={P} t={t - b.t0} dur={b.t1 - b.t0} fps={fps} cues={revealCues(b, scene.voice.words)} hlAt={keyAt(b, scene.voice.words)}
                        pick={pickPlace(scene.beats, scene.beats.indexOf(b), scene.countdown)} marks={marksFor(b, scene.voice.words)} />
                    </ThenLayer>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        };
        return (
          <>
            {prev && moving && local < EXIT && card(prev, exitStyle(move, local))}
            {card(beat, moving ? enterStyle(move, local, fps) : {})}
            {moving && move === "morph" && local > EXIT * 0.55 && local < EXIT + 0.16 && (() => {
              // the solid bar the old card squashes into and the new one opens out of: one object changing shape
              const k = clamp((local - EXIT * 0.55) / (EXIT * 0.45 + 0.16)), w = 520 + 380 * ease(clamp((local - EXIT) / 0.16));
              return <div style={{ position: "absolute", left: 540 - w / 2, top: AREA.top + 300 - 20, width: w, height: 40, borderRadius: 20, background: P.card,
                border: `5px solid ${P.ink}`, boxSizing: "border-box", opacity: local > EXIT + 0.08 ? 1 - (local - EXIT - 0.08) / 0.08 : Math.min(1, k * 3) }} />;
            })()}
          </>
        );
      })()}
      {chapterWipes(scene.beats).map((w, i) => {
        // Phase 5: the chapter wipe (accent on the payoff), over the cards and captions, under Kobi
        const x = wipeX(w, t);
        if (x === null) return null;
        return (
          <div key={i} style={{ position: "absolute", left: 0, top: AREA.top - 70, width: 1080, height: KOBI_TOP + 40 - (AREA.top - 70), transform: `translateX(${x}px)`,
            background: w.payoff ? P.accent : P.ink, display: "flex", alignItems: "center", justifyContent: "center", paddingBottom: 60, boxSizing: "border-box" }}>
            <div style={{ fontFamily: fontFamily("display"), fontWeight: 800, fontSize: 112, lineHeight: 1, letterSpacing: -2, textAlign: "center", padding: "0 60px",
              color: w.payoff ? P.onAccent : P.bg }}>{w.label}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", inset: 0, transform: `scale(${kobiScale(scene.beats, t, fps)})`, transformOrigin: `${st.left + KOBI_W / 2}px 1920px` }}>
        <Mascot frame={frame} fps={fps} poses={poses} looks={looks} mouthCues={scene.voice.mouthCues} env={scene.voice.env}
          place={{ left: st.left, top: KOBI_TOP + st.bounce, width: KOBI_W }} moveLean={st.lean} theme={WARDROBE[look.outfit]} />
      </div>
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: look.dark ? 0.1 : 0.07, mixBlendMode: look.dark ? "screen" : "multiply", pointerEvents: "none" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <Outro frame={frame} fps={fps} from={D + CUT_AFTER} look={look} outro={scene.outro} />
    </AbsoluteFill>
  );
};

/**
 * Explainer — Kobi explains one tech idea, card by card. Props = ExplainerScene (compiled by
 * src/harness/explainer.ts): every beat's t0/t1 comes from the real word timestamps, so each card
 * lands on the words that introduce it. Ends with the signature ultra-wide "Kobi here." outro.
 *
 * Layout (1080×1920): captions y≈250–470 · card y≈560–1200 · Kobi along the bottom, stepping
 * between three spots (left / centre / centre-right) when the card changes.
 */
import React from "react";
import { AbsoluteFill, Audio, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { LOOKS, WARDROBE, pickLook, type Look } from "../../brand.ts";
import type { ExplainerScene } from "../../harness/explainer.ts";
import type { TimedBeat } from "../../explainer.schema.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot, type LookKey, type PoseKey } from "../mascot/Mascot.tsx";
import { Outro, outroSeconds } from "../parts/Outro.tsx";
import { CardView, cardAnchor, type Pal } from "./cards.tsx";

/** Gap between the last word and the hard cut to the outro. */
const CUT_AFTER = 0.25;
export const explainerSeconds = (s: ExplainerScene) => s.voice.duration + CUT_AFTER + outroSeconds(s.outro);

const KOBI_W = 620, KOBI_TOP = 1920 - 356 * (KOBI_W / 320), KOBI_S = KOBI_W / 320;
/** Where Kobi can stand (Placement.left). RIGHT stops short of TikTok/Reels' like–comment–share
 *  column, so his face never sits under the buttons. */
const STATION = { left: -20, center: 230, right: 380 } as const;
type Station = keyof typeof STATION;
/** His eyes on screen when standing at `left`: looking here = looking at the viewer. */
const viewer = (left: number): [number, number] => [left + (200 - 40) * KOBI_S, KOBI_TOP + (253 - 128) * KOBI_S];
const MOVE_S = 0.55; // seconds to step from one spot to another
const DISPLAY = fontFamily("display");
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Kobi's spots, poses and gaze for the whole video. He moves only when the card changes: hook and
 *  CTA in the centre facing you; otherwise he steps to the side away from what he's explaining and
 *  points across at it (right arm from the left, left arm from the right). */
function choreography(beats: TimedBeat[], end: number): { poses: PoseKey[]; looks: LookKey[]; moves: [number, number][] } {
  const poses: PoseKey[] = [], looks: LookKey[] = [], moves: [number, number][] = [];
  let at: Station = "center";
  beats.forEach((b, i) => {
    const a = cardAnchor(b.card), dur = b.t1 - b.t0, t = b.t0;
    const move = b.kobi !== "auto" ? b.kobi
      : b.card.kind === "hook" ? (i === 0 ? "wave" : "neutral")
      : b.card.kind === "compare" ? "think"
      : b.card.kind === "stat" ? "shocked" : "point";
    // where to stand: centred to talk to you, else opposite the focus point (alternate when it's central)
    let next: Station = b.card.kind === "hook" || b.card.kind === "cta" || move === "wave" ? "center"
      : a[0] > 600 ? "left" : a[0] < 480 ? "right" : at === "left" ? "right" : "left";
    if (b.card.kind === "cta") next = "center";
    const from = STATION[at], to = STATION[next], moving = from !== to;
    if (moving) moves.push([Math.max(0, t - 0.1), to]);
    at = next;
    const V = viewer(to), land = t + (moving ? MOVE_S : 0);  // gestures start once he has arrived
    const arm = (V[0] < a[0] ? "pointAt" : "pointAtL") as "pointAt" | "pointAtL";
    const back = land + Math.min(2.2, dur * 0.55);
    looks.push([t, move === "wave" || move === "neutral" ? V : a]); // eyes lead the step
    if (move === "wave") { poses.push([t, "wave"], [t + Math.min(1.4, dur * 0.6), "neutral"]); }
    else if (move === "point") { poses.push([land, arm, a], [back, "neutral"]); looks.push([back + 0.1, V]); }
    else if (move === "think") { poses.push([land, "thinking"], [t + dur * 0.45, arm, a], [t + dur * 0.8, "neutral"]); looks.splice(-1, 1, [t, [a[0], a[1] - 200]], [t + dur * 0.45, a]); looks.push([t + dur * 0.8, V]); }
    else if (move === "shocked") { poses.push([land, "shocked"], [land + Math.min(1.5, dur * 0.6), "neutral"]); looks.push([land + 0.9, V]); }
    else poses.push([t, "neutral"]);
  });
  poses.push([end - 0.4, "neutral"]);
  if (!looks.length || looks[0][0] > 0) looks.unshift([0, viewer(STATION.center)]);
  const byTime = <T extends [number, ...unknown[]]>(x: T, y: T) => x[0] - y[0];
  return { poses: poses.sort(byTime), looks: looks.sort(byTime), moves };
}

/** Kobi's spot at time t: a sideways glide with two little steps (bounce) and a lean into the move. */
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

/** Caption phrases: ≤ 6 words, broken at punctuation, never across beats. */
function phrases(scene: ExplainerScene): { i0: number; i1: number; keys: Set<string> }[] {
  const out: { i0: number; i1: number; keys: Set<string> }[] = [], W = scene.voice.words;
  for (const b of scene.beats) {
    const keys = new Set(b.keys.map(bare));
    let cur: { i0: number; i1: number; keys: Set<string> } | null = null;
    for (let i = b.w0; i <= b.w1; i++) {
      if (!cur) { cur = { i0: i, i1: i, keys }; out.push(cur); }
      cur.i1 = i;
      // break at a sentence end, at a comma once there are 3+ words, or at 6 words; never leave 1 word alone at a beat's end
      const n = cur.i1 - cur.i0 + 1, left = b.w1 - i;
      if ((/[.?!]$/.test(W[i].w) || (/[,;:]$/.test(W[i].w) && n >= 3) || n >= 6) && left !== 1) cur = null;
    }
  }
  return out;
}

const Captions: React.FC<{ scene: ExplainerScene; t: number; P: Pal }> = ({ scene, t, P }) => {
  const W = scene.voice.words, cur = phrases(scene).filter((p) => W[p.i0].start <= t + 0.05).pop();
  if (!cur || t > W[cur.i1].end + 0.4) return null;
  return (
    <div style={{ position: "absolute", top: 250, left: 80, right: 80, textAlign: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 74, lineHeight: 1.18, color: P.ink, letterSpacing: -1 }}>
      {W.slice(cur.i0, cur.i1 + 1).map((w, i) => {
        const on = t >= w.start - 0.03, key = cur.keys.has(bare(w.w)), lit = on && key;
        return (
          <span key={i} style={{ opacity: on ? 1 : 0.2, display: "inline-block", margin: "0 10px", position: "relative", transform: `translateY(${on ? 0 : 8}px)` }}>
            {key && <span style={{ position: "absolute", inset: "4px -10px 0 -10px", background: P.accent, borderRadius: 10, transform: `scaleX(${lit ? clamp((t - w.start) / 0.15) : 0})`, transformOrigin: "left", zIndex: -1 }} />}
            <span style={{ color: lit ? P.onAccent : P.ink }}>{w.w}</span>
          </span>
        );
      })}
    </div>
  );
};

export const Explainer: React.FC<ExplainerScene> = (scene) => {
  const frame = useCurrentFrame(), { fps } = useVideoConfig(), t = frame / fps;
  const look: Look = LOOKS.find((l) => l.name === scene.look) ?? pickLook(scene.id);
  const P: Pal = { bg: look.bg, card: look.card, ink: look.ink, muted: look.muted, accent: look.accent, line: look.line, onAccent: look.onAccent, dark: look.dark };
  const D = scene.voice.duration;
  const { poses, looks, moves } = React.useMemo(() => choreography(scene.beats, D), [scene.beats, D]);
  const st = stage(moves, t, fps);
  const beat = scene.beats.find((b) => t >= b.t0 && t < b.t1);

  let cardStyle: React.CSSProperties = {};
  if (beat) {
    const local = t - beat.t0, inS = spring({ frame: Math.round(local * fps), fps, config: { damping: 15, stiffness: 170 } });
    const out = clamp((t - (beat.t1 - 0.16)) / 0.16);
    cardStyle = { opacity: clamp(inS * 1.6) * (1 - out), transform: `translateY(${(1 - inS) * 60 - out * 40}px) scale(${0.94 + 0.06 * inS})` };
  }

  return (
    <AbsoluteFill style={{ background: P.bg }}>
      <Audio src={staticFile(scene.audio)} />
      <div style={{ position: "absolute", inset: 0, backgroundImage: `radial-gradient(${P.line} 2.5px, transparent 2.5px)`, backgroundSize: "44px 44px" }} />
      <Captions scene={scene} t={t} P={P} />
      {beat && t < D && (
        <div style={{ position: "absolute", inset: 0, ...cardStyle }}>
          <CardView card={beat.card} P={P} t={t - beat.t0} dur={beat.t1 - beat.t0} fps={fps} />
        </div>
      )}
      <Mascot frame={frame} fps={fps} poses={poses} looks={looks} mouthCues={scene.voice.mouthCues} env={scene.voice.env}
        place={{ left: st.left, top: KOBI_TOP + st.bounce, width: KOBI_W }} moveLean={st.lean} theme={WARDROBE[look.outfit]} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: look.dark ? 0.1 : 0.07, mixBlendMode: look.dark ? "screen" : "multiply", pointerEvents: "none" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <Outro frame={frame} fps={fps} from={D + CUT_AFTER} look={look} outro={scene.outro} />
    </AbsoluteFill>
  );
};

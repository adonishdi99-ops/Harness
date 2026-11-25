/**
 * Explainer — Kobi explains one tech idea, card by card. Props = ExplainerScene (compiled by
 * src/harness/explainer.ts): every beat's t0/t1 comes from the real word timestamps, so each card
 * lands on the words that introduce it. Ends with the signature ultra-wide "Kobi here." outro.
 *
 * Layout (1080×1920): captions y≈250–470 · card y≈560–1200 · Kobi bottom-left.
 */
import React from "react";
import { AbsoluteFill, Audio, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { LOOKS, WARDROBE, pickLook, type Look } from "../../brand.ts";
import type { ExplainerScene } from "../../harness/explainer.ts";
import type { TimedBeat } from "../../explainer.schema.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot, type LookKey, type Placement, type PoseKey } from "../mascot/Mascot.tsx";
import { Outro, outroSeconds } from "../parts/Outro.tsx";
import { CardView, cardAnchor, type Pal } from "./cards.tsx";

/** Gap between the last word and the hard cut to the outro. */
const CUT_AFTER = 0.25;
export const explainerSeconds = (s: ExplainerScene) => s.voice.duration + CUT_AFTER + outroSeconds(s.outro);

const PLACE: Placement = { left: -20, width: 620, top: 1920 - 356 * (620 / 320) };
/** Kobi's eyes on screen: looking here = looking at the viewer. */
const VIEWER: [number, number] = [290, 1472];
const DISPLAY = fontFamily("display");
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Kobi's poses + gaze for the whole video, from each beat's card and `kobi` move. */
function choreography(beats: TimedBeat[], end: number): { poses: PoseKey[]; looks: LookKey[] } {
  const poses: PoseKey[] = [], looks: LookKey[] = [[0, VIEWER]];
  beats.forEach((b, i) => {
    const a = cardAnchor(b.card), dur = b.t1 - b.t0, t = b.t0;
    const move = b.kobi !== "auto" ? b.kobi
      : b.card.kind === "hook" ? (i === 0 ? "wave" : "neutral")
      : b.card.kind === "compare" ? "think"
      : b.card.kind === "stat" ? "shocked" : "point";
    const back = t + Math.min(2.4, dur * 0.65);
    if (move === "wave") { poses.push([t, "wave"], [t + Math.min(1.4, dur * 0.6), "neutral"]); looks.push([t, VIEWER]); }
    else if (move === "point") { poses.push([t + 0.15, "pointAt", a], [back, "neutral"]); looks.push([t, a], [back + 0.1, VIEWER]); }
    else if (move === "think") { poses.push([t, "thinking"], [t + dur * 0.45, "pointAt", a], [t + dur * 0.8, "neutral"]); looks.push([t, [a[0], a[1] - 200]], [t + dur * 0.45, a], [t + dur * 0.8, VIEWER]); }
    else if (move === "shocked") { poses.push([t + 0.1, "shocked"], [t + Math.min(1.6, dur * 0.7), "neutral"]); looks.push([t, a], [t + 0.9, VIEWER]); }
    else { poses.push([t, "neutral"]); looks.push([t, VIEWER]); }
  });
  poses.push([end - 0.4, "neutral"]);
  return { poses: poses.sort((x, y) => x[0] - y[0]), looks: looks.sort((x, y) => x[0] - y[0]) };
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
  const { poses, looks } = React.useMemo(() => choreography(scene.beats, D), [scene.beats, D]);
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
      <Mascot frame={frame} fps={fps} poses={poses} looks={looks} mouthCues={scene.voice.mouthCues} env={scene.voice.env} place={PLACE} theme={WARDROBE[look.outfit]} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: look.dark ? 0.1 : 0.07, mixBlendMode: look.dark ? "screen" : "multiply", pointerEvents: "none" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <Outro frame={frame} fps={fps} from={D + CUT_AFTER} look={look} outro={scene.outro} />
    </AbsoluteFill>
  );
};

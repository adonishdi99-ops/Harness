/**
 * Mascot.tsx — the rigged mascot, animated. Everything is driven by data:
 *   poses   [time, poseName, aimAt?]  → arms/brows/tilt spring between them (with overshoot)
 *   looks   [time, canvasPoint]       → eyes + head turn toward what's being explained
 *   mouth   Rhubarb cues              → lip-sync; the pose's expression shows when silent
 *   env     loudness per frame        → head nods + brow lifts on stressed words
 * Plus "life": blinks, eye saccades, breathing, idle bob, anticipation squash, wrist follow-through.
 */
import React from "react";
import { Img, spring } from "remotion";
import { applyTheme, mascotSvg, EYE_CENTER, SL, SR, VIEW, type ArmPose, type Hand, type Pt, type Theme } from "./rig.ts";

export type PoseName = "wave" | "neutral" | "smile" | "pointAt" | "pointAtL" | "thinking" | "shocked"
  | "shrug" | "handsOnHead" | "thumbsUp" | "thumbsUpL";
export type PoseKey = [number, PoseName, Pt?];
export type LookKey = [number, Pt];
export type Placement = { left: number; top: number; width: number };

type Pose = { L: ArmPose; R: ArmPose; brow: [number, number]; tilt: number; lean?: number; expr?: string; wide?: boolean; wave?: boolean };
const DOWN_L: ArmPose = { e: [122, 452], w: [118, 530] };
const DOWN_R: ArmPose = { e: [278, 452], w: [282, 530] };
const POSES: Record<PoseName, Pose> = {
  wave: { L: DOWN_L, R: { e: [306, 446], w: [316, 364], hand: { type: "palm", twist: 2 } }, brow: [3, 3], tilt: -3, expr: "grin", wave: true },
  neutral: { L: DOWN_L, R: DOWN_R, brow: [0, 0], tilt: 0 },
  /** Arms down, open grin (profile picture, friendly beats). */
  smile: { L: DOWN_L, R: DOWN_R, brow: [2, 2], tilt: -2, expr: "grin" },
  pointAt: { L: DOWN_L, R: { e: [310, 446], w: [316, 362], hand: { type: "point" } }, brow: [0, 6], tilt: -2, lean: 2.5 },
  /** Mirror of pointAt: points with the left arm (used when the target is on his left). */
  pointAtL: { L: { e: [90, 446], w: [84, 362], hand: { type: "point", flip: -1 } }, R: DOWN_R, brow: [6, 0], tilt: 2, lean: -2.5 },
  thinking: { L: DOWN_L, R: { e: [282, 448], w: [236, 352], hand: { type: "fist", twist: -25 } }, brow: [7, 0], tilt: 3, lean: 1.5, expr: "flat" },
  shocked: {
    L: { e: [112, 446], w: [140, 356], hand: { type: "palm", twist: -16 } },
    R: { e: [288, 446], w: [260, 356], hand: { type: "palm", flip: -1, twist: 16 } }, brow: [9, 9], tilt: 0, lean: -2, expr: "shock", wide: true,
  },
  // Phase 4 (7 Dec): more acting, so he doesn't point at every card.
  /** "It depends" / "nobody does this": forearms out, palms up, brows up, lopsided mouth. */
  shrug: {
    L: { e: [110, 452], w: [50, 428], hand: { type: "palm", twist: 30 } },
    R: { e: [290, 452], w: [350, 428], hand: { type: "palm", flip: -1, twist: -30 } }, brow: [8, 8], tilt: -4, expr: "meh",
  },
  /** "Oh no": both hands on his head, wide eyes (the bad side of a compare). */
  handsOnHead: {
    L: { e: [80, 316], w: [127, 242], hand: { type: "palm", twist: 15 } },
    R: { e: [320, 316], w: [273, 242], hand: { type: "palm", flip: -1, twist: -15 } }, brow: [9, 9], tilt: 0, lean: -1.5, expr: "shock", wide: true,
  },
  /** The fix / the payoff: thumbs up with the arm on the card's side, so it swings straight into the point. */
  thumbsUp: { L: DOWN_L, R: { e: [312, 440], w: [318, 362], hand: { type: "thumb" } }, brow: [4, 4], tilt: -3, lean: 1, expr: "grin" },
  thumbsUpL: { L: { e: [88, 440], w: [82, 362], hand: { type: "thumb", flip: -1 } }, R: DOWN_R, brow: [4, 4], tilt: 3, lean: -1, expr: "grin" },
};
/** Every pose name, for tests and the pose sheet. */
export const POSE_NAMES = Object.keys(POSES) as PoseName[];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpPt = (a: Pt, b: Pt, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const foreAng = (p: ArmPose) => (Math.atan2(p.w[1] - p.e[1], p.w[0] - p.e[0]) * 180) / Math.PI;

export function useMascotSvg(p: {
  frame: number; fps: number; poses: PoseKey[]; looks: LookKey[];
  mouthCues: { start: number; end: number; value: string }[]; env: number[]; place: Placement;
  /** Hoodie colours for this video (brand.ts WARDROBE). */
  theme?: Theme;
  /** Extra body lean in degrees, e.g. leaning into a step when he moves sideways. */
  moveLean?: number;
}): { svg: string; bob: number } {
  const { frame, fps, place } = p, t = frame / fps, S = place.width / VIEW.w;
  const toSvg = ([X, Y]: Pt): Pt => [VIEW.x + (X - place.left) / S, VIEW.y + (Y - place.top) / S];
  const resolve = (name: PoseName, aim?: Pt): Pose => {
    const base = POSES[name];
    if (!aim) return base;
    // Reach toward the target with the whole arm (shoulder → elbow → finger nearly in line, slight
    // natural bend), so the point reads as "that thing" instead of a raised finger.
    const left = name === "pointAtL", sh = left ? SL : SR, arm = left ? base.L : base.R;
    const tgt = toSvg(aim), a = Math.atan2(tgt[1] - sh[1], tgt[0] - sh[0]), bend = ((left ? -14 : 14) * Math.PI) / 180; // elbow bends outward
    const e: Pt = [sh[0] + Math.cos(a + bend) * 82, sh[1] + Math.sin(a + bend) * 82];
    const b = Math.atan2(tgt[1] - e[1], tgt[0] - e[0]);
    const reach: ArmPose = { ...arm, e, w: [e[0] + Math.cos(b) * 86, e[1] + Math.sin(b) * 86] };
    return left ? { ...base, L: reach } : { ...base, R: reach };
  };
  const poseAt = (f: number) => {
    let cur = resolve(p.poses[0][1], p.poses[0][2]);
    let hands = { L: cur.L.hand, R: cur.R.hand }, expr = cur.expr, wide = cur.wide, wave = cur.wave, lean = cur.lean ?? 0;
    for (const [at, name, aim] of p.poses.slice(1)) {
      const nx = resolve(name, aim);
      const k = spring({ frame: f - at * fps, fps, config: { damping: 11, stiffness: 140, mass: 0.9 } });
      if (k <= 0) continue;
      cur = { ...cur, L: { e: lerpPt(cur.L.e, nx.L.e, k), w: lerpPt(cur.L.w, nx.L.w, k) }, R: { e: lerpPt(cur.R.e, nx.R.e, k), w: lerpPt(cur.R.w, nx.R.w, k) },
        brow: [lerp(cur.brow[0], nx.brow[0], k), lerp(cur.brow[1], nx.brow[1], k)], tilt: lerp(cur.tilt, nx.tilt, k) };
      lean = lerp(lean, nx.lean ?? 0, k);
      if (k > 0.4) { hands = { L: nx.L.hand, R: nx.R.hand }; expr = nx.expr; wide = nx.wide; wave = nx.wave; }
    }
    return { cur, hands, expr, wide, wave, lean };
  };
  const now = poseAt(frame), prev = poseAt(frame - 2), { cur } = now;
  // follow-through: hands trail the forearm's swing, so wrists flex
  const lag = (side: "L" | "R") => clamp(-(foreAng(cur[side]) - foreAng(prev.cur[side])) * 0.9, -22, 22);
  const handL: Hand | undefined = now.hands.L && { ...now.hands.L, twist: (now.hands.L.twist ?? 0) + lag("L") };
  let handR: Hand | undefined = now.hands.R && { ...now.hands.R, twist: (now.hands.R.twist ?? 0) + lag("R") };
  if (now.wave && handR) handR = { ...handR, twist: (handR.twist ?? 0) + Math.sin(t * 10) * 18 };

  let look: Pt = p.looks[0][1];
  for (const [at, pt] of p.looks.slice(1)) look = lerpPt(look, pt, spring({ frame: frame - at * fps, fps, config: { damping: 18, stiffness: 200 } }));
  const sac = Math.floor(t / 0.6), eye = toSvg(look);
  const dx = eye[0] - EYE_CENTER[0], dy = eye[1] - EYE_CENTER[1], dist = Math.hypot(dx, dy) || 1;
  const lookVec: Pt = [(dx / dist) * 4.4 + (hash(sac) - 0.5) * 1.4, (dy / dist) * 4.0 + (hash(sac + 9) - 0.5) * 1.2];

  const env = p.env[frame] ?? 0, envPrev = p.env[frame - 3] ?? 0;
  const nod = Math.max(0, env - envPrev) * 7;
  const tilt = cur.tilt + clamp(dx * 0.012, -4, 4) + Math.sin(t * 1.3) * 1.3 + Math.sin(t * 2.3 + 1) * 0.7 + env * 1.5;
  const brow: [number, number] = [cur.brow[0] + env * 3, cur.brow[1] + env * 3];

  const cue = p.mouthCues.find((c) => t >= c.start && t < c.end)?.value ?? "X";
  const mouth = cue === "X" && now.expr ? now.expr : cue;

  // blinks every ~2.6–3.4s (half, closed, closed, half), timing varied by a hash so it never looks mechanical
  let lid = 0;
  for (let b = 1.1, i = 0; b < t + 1; b += 2.6 + hash(i++) * 0.8) {
    const k = Math.floor((t - b) * fps);
    if (k >= 0 && k < 4) lid = [0.5, 1, 1, 0.5][k];
  }
  let squash = 1;
  for (const [at] of p.poses.slice(1)) {
    const d = t - at;
    squash += -0.03 * Math.exp(-(((d + 0.04) / 0.05) ** 2)) + 0.018 * Math.exp(-(((d - 0.14) / 0.07) ** 2));
  }
  const svg = mascotSvg({ ...cur.L, hand: handL }, { ...cur.R, hand: handR },
    { mouth, brow, look: lookVec, tilt, lid, wide: now.wide, dy: nod },
    { lean: now.lean + (p.moveLean ?? 0) + Math.sin(t * 0.9) * 0.6, squash, breathe: Math.sin((t * Math.PI * 2) / 3.2) * 0.008 });
  return { svg: applyTheme(svg, p.theme), bob: Math.sin((t * Math.PI * 2) / 2.6) * 5 };
}

/** Margin (in rig units) around the rig's view box: a pointing arm can reach outside it. */
const PAD = 160;

/**
 * Drawn as an image, not as inline SVG markup (2 Dec): with inline markup the renderer sometimes grabbed a
 * frame before the browser had repainted it, so single frames showed only an arm or Kobi at an old spot.
 * Remotion's <Img> holds the frame until the picture is decoded. The view box gets a margin so raised or
 * pointing arms aren't clipped, and the image is shifted back by that margin so he stands where he did.
 */
export const Mascot: React.FC<Parameters<typeof useMascotSvg>[0]> = (props) => {
  const { svg, bob } = useMascotSvg(props);
  const { place } = props, S = place.width / VIEW.w;
  const padded = svg.replace(/viewBox="[^"]*"/, `viewBox="${VIEW.x - PAD} ${VIEW.y - PAD} ${VIEW.w + 2 * PAD} ${VIEW.h + 2 * PAD}"`)
    .replace(/width="100%" height="100%"/, `width="${(VIEW.w + 2 * PAD) * S}" height="${(VIEW.h + 2 * PAD) * S}"`);
  return (
    <Img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(padded)}`}
      style={{ position: "absolute", left: place.left - PAD * S, top: place.top + bob - PAD * S, width: (VIEW.w + 2 * PAD) * S, height: (VIEW.h + 2 * PAD) * S }} />
  );
};

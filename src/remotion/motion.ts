/**
 * motion.ts — the house motion vocabulary. Every template uses these, so timing and
 * easing stay identical across the whole video (playbook §4.2: consistency).
 */
import { Easing, interpolate, spring } from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Entrance progress 0→1, ease-out, house range 8–12 frames. */
export const enter = (frame: number, start = 0, dur = 10) =>
  interpolate(frame, [start, start + dur], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

/** Exit progress 0→1 ending exactly at `end`, ease-in, house range 6–8 frames. */
export const exit = (frame: number, end: number, dur = 7) =>
  interpolate(frame, [end - dur, end], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });

/** UI pop: low bounce, at most one small overshoot. */
export const pop = (frame: number, fps: number, start = 0) =>
  spring({ frame: frame - start, fps, config: { damping: 18, stiffness: 180, mass: 0.8 } });

/** "Sharp peak, soft landing" curve for wipes and reveals. */
export const wipe = (frame: number, start: number, dur: number) =>
  interpolate(frame, [start, start + dur], [0, 1], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });

export const STAGGER_WORD = 3; // frames between words
export const dbToGain = (db: number) => Math.pow(10, db / 20);

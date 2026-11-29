/**
 * Pfp — Kobi Explains profile picture (1080×1080 still). Approved direction: Kobi's normal face, no code
 * marks, charcoal background, charcoal hoodie, a friendly grin, centred for circular crops.
 */
import React from "react";
import { AbsoluteFill } from "remotion";
import { PALETTE, WARDROBE } from "../brand.ts";
import { Mascot } from "./mascot/Mascot.tsx";

const S = 4.3, LEFT = 540 - (200 - 40) * S, TOP = 540 - (245 - 128) * S; // head fills the circle so it reads at tiny avatar sizes
const EYES: [number, number] = [LEFT + 160 * S, TOP + 125 * S];

export const Pfp: React.FC = () => (
  <AbsoluteFill style={{ background: PALETTE.charcoal }}>
    <Mascot frame={0} fps={30} poses={[[0, "smile"]]} looks={[[0, EYES]]} mouthCues={[]} env={[]}
      place={{ left: LEFT, top: TOP, width: 320 * S }} theme={WARDROBE.charcoal} />
    <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0.1, mixBlendMode: "screen" }}>
      <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={7} stitchTiles="stitch" /></filter>
      <rect width="100%" height="100%" filter="url(#g)" />
    </svg>
  </AbsoluteFill>
);

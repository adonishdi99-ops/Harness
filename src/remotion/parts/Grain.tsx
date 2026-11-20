/** Grain — subtle animated noise (house replacement for glow). SVG turbulence, no image file needed. */
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";

export const Grain: React.FC = () => {
  const frame = useCurrentFrame();
  const seed = frame % 6; // re-seed every frame in a short cycle = moving film grain
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity: BRAND.grain.maxOpacity }}>
      <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <filter id={`g${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={seed} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#g${seed})`} />
      </svg>
    </AbsoluteFill>
  );
};

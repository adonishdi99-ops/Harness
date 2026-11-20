/**
 * CTAEnd — stencil reveal (craft recipe §8): an accent circle leads, the background circle
 * follows 3 frames later, then the CTA text. The last frame holds still so it loops cleanly.
 */
import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../../brand.ts";
import { TextBlock } from "../parts/TextBlock.tsx";
import { pop } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

export const CTAEnd: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const lead = pop(frame, fps, 0);
  const follow = pop(frame, fps, 3);
  return (
    <AbsoluteFill style={{ background: BRAND.colors.bg }}>
      <AbsoluteFill style={{ background: BRAND.colors.accent, clipPath: `circle(${lead * 130}% at 50% 55%)` }} />
      <AbsoluteFill style={{ background: BRAND.colors[seg.background], clipPath: `circle(${follow * 130}% at 50% 55%)` }} />
      {seg.texts.map((t, i) => (
        <TextBlock key={i} block={{ ...t, from: Math.max(t.from, seg.from + 6) }} segFrom={seg.from} align="center" />
      ))}
    </AbsoluteFill>
  );
};

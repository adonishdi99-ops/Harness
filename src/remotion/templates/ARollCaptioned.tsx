/**
 * ARollCaptioned — Adonis on camera, full bleed, with the clip's own audio.
 * Punch in/out every 4 s (alternating 1.00 / 1.08) with a 6-frame ease so long talking shots keep moving.
 * Captions come from the global Captions layer, not from here.
 */
import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { Media } from "../parts/Media.tsx";
import { TextBlock } from "../parts/TextBlock.tsx";
import { enter } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

export const ARollCaptioned: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const step = 4 * fps;
  const k = Math.floor(frame / step);
  const from = k % 2 === 0 ? 1.08 : 1;
  const to = k % 2 === 0 ? 1 : 1.08;
  const scale = k === 0 ? 1 : from + (to - from) * enter(frame, k * step, 6);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})` }}>
        <Media path={seg.asset!.path} trimStartFrames={seg.asset!.trimStartFrames} muted={false} fit="cover" />
      </AbsoluteFill>
      {seg.texts.map((t, i) => (
        <TextBlock key={i} block={t} segFrom={seg.from} />
      ))}
    </AbsoluteFill>
  );
};

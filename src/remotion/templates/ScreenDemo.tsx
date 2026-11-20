/**
 * ScreenDemo — a real screen recording in a framed panel, slow punch-in, label on top.
 * Panel sits in the central zone (x 90–990, y 420–1480) so UI isn't under platform chrome.
 */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";
import { Media } from "../parts/Media.tsx";
import { TextBlock } from "../parts/TextBlock.tsx";
import { enter } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

export const ScreenDemo: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  const p = enter(frame, 0, 10);
  const zoom = interpolate(frame, [0, seg.durationInFrames], [1, 1.05]);
  return (
    <AbsoluteFill style={{ background: BRAND.colors[seg.background] }}>
      <div
        style={{
          position: "absolute",
          left: 90,
          top: 420,
          width: 900,
          height: 1060,
          borderRadius: 28,
          overflow: "hidden",
          background: BRAND.colors.surface,
          border: `2px solid ${BRAND.colors.muted}`,
          opacity: p,
          transform: `translateY(${(1 - p) * 40}px)`,
        }}
      >
        <div style={{ width: "100%", height: "100%", transform: `scale(${zoom})` }}>
          <Media path={seg.asset!.path} trimStartFrames={seg.asset!.trimStartFrames} fit="contain" />
        </div>
      </div>
      {seg.texts.map((t, i) => (
        <TextBlock key={i} block={t} segFrom={seg.from} />
      ))}
    </AbsoluteFill>
  );
};

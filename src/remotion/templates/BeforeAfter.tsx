/**
 * BeforeAfter — "before" media, then a left-to-right wipe at the midpoint reveals "after",
 * led by a thin accent edge. Small mono chips label each side.
 */
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";
import { Media } from "../parts/Media.tsx";
import { TextBlock } from "../parts/TextBlock.tsx";
import { wipe } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

const Chip: React.FC<{ label: string; on: boolean }> = ({ label, on }) => (
  <div
    style={{
      position: "absolute",
      left: 90,
      top: 360,
      padding: "8px 18px",
      borderRadius: 10,
      fontFamily: fontFamily("mono"),
      fontWeight: 700,
      fontSize: 34,
      letterSpacing: "0.08em",
      color: on ? BRAND.colors.bg : BRAND.colors.ink,
      background: on ? BRAND.colors.accent : BRAND.colors.surface,
    }}
  >
    {label}
  </div>
);

export const BeforeAfter: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  const mid = Math.floor(seg.durationInFrames / 2);
  const p = wipe(frame, mid, 12);
  const panel: React.CSSProperties = { position: "absolute", left: 90, top: 420, width: 900, height: 1060, borderRadius: 28, overflow: "hidden" };
  return (
    <AbsoluteFill style={{ background: BRAND.colors[seg.background] }}>
      <div style={panel}>
        <Media path={seg.asset!.path} trimStartFrames={seg.asset!.trimStartFrames} fit="cover" />
      </div>
      <div style={{ ...panel, clipPath: `inset(0 ${100 - p * 100}% 0 0)` }}>
        <Media path={seg.assetAfter!.path} trimStartFrames={seg.assetAfter!.trimStartFrames} fit="cover" />
      </div>
      {p > 0 && p < 1 && (
        <div style={{ position: "absolute", top: 420, height: 1060, left: 90 + 900 * p - 3, width: 6, background: BRAND.colors.accent }} />
      )}
      <Chip label={p < 0.5 ? "BEFORE" : "AFTER"} on={p >= 0.5} />
      {seg.texts.map((t, i) => (
        <TextBlock key={i} block={t} segFrom={seg.from} />
      ))}
    </AbsoluteFill>
  );
};

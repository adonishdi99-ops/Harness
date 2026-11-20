/**
 * HookCard — staggered bar wipe that reveals the text (craft recipe §1).
 * Motion starts on frame 0: the accent bar sweeps in (0–8f), then retracts (8–16f)
 * while the text is revealed behind it. Solid colours only.
 */
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";
import { TextBlock } from "../parts/TextBlock.tsx";
import { wipe } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

export const HookCard: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: BRAND.colors[seg.background] }}>
      {seg.texts.map((t, i) => {
        const start = t.from - seg.from + i * 5; // lines sequenced 5f apart
        const sweepIn = wipe(frame, start, 8);
        const sweepOut = wipe(frame, start + 8, 8);
        return (
          <React.Fragment key={i}>
            {/* Clip a full-frame layer, not a zero-size wrapper (that would hide everything). */}
            <AbsoluteFill style={{ clipPath: `inset(0 ${100 - sweepIn * 100}% 0 0)` }}>
              <TextBlock block={t} segFrom={seg.from} />
            </AbsoluteFill>
            <div
              style={{
                position: "absolute",
                left: t.box.x,
                top: t.box.y,
                width: t.box.w,
                height: t.box.h,
                background: BRAND.colors.accent,
                clipPath: `inset(0 ${100 - sweepIn * 100}% 0 ${sweepOut * 100}%)`,
              }}
            />
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};

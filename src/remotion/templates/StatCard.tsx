/** StatCard — one big claim with a low-bounce pop and an accent underline that draws in. */
import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND } from "../../brand.ts";
import { TextBlock } from "../parts/TextBlock.tsx";
import { pop, wipe } from "../motion.ts";
import type { TemplateProps } from "./types.ts";

export const StatCard: React.FC<TemplateProps> = ({ seg }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: BRAND.colors[seg.background] }}>
      {seg.texts.map((t, i) => {
        const start = t.from - seg.from;
        const s = pop(frame, fps, start);
        const line = wipe(frame, start + 6, 12); // ~6f hold before the underline lands
        return (
          <React.Fragment key={i}>
            <AbsoluteFill style={{ transform: `scale(${0.92 + 0.08 * s})`, transformOrigin: `${t.box.x}px ${t.box.y + t.box.h / 2}px` }}>
              <TextBlock block={t} segFrom={seg.from} />
            </AbsoluteFill>
            <div
              style={{
                position: "absolute",
                left: t.box.x,
                top: Math.min(t.box.y + t.box.h + 12, 1500 - 10),
                width: t.box.w * 0.4 * line,
                height: 10,
                background: BRAND.colors.accent,
              }}
            />
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};

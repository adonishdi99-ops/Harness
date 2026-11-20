/**
 * TextBlock — renders one scene text block inside its box (the box H4 validated).
 * Text never spills: the font shrinks (down to 80%) to fit 2 lines, then clips.
 * Entrance: per-word rise + opacity + blur, 3-frame stagger. Exit: ease-in fade-up.
 */
import React from "react";
import { useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";
import type { TextBlock as TB } from "../../scene.schema.ts";
import { fontFamily } from "../fonts.ts";
import { enter, exit, STAGGER_WORD } from "../motion.ts";

const CHAR_W = 0.56; // average glyph width / font size (rough, deliberately conservative)
const LINE_H = 1.08;

export function fitFontSize(content: string, fontSize: number, w: number, h: number): number {
  const min = Math.round(fontSize * 0.8);
  for (let fs = fontSize; fs >= min; fs -= 2) {
    const perLine = Math.max(1, Math.floor(w / (fs * CHAR_W)));
    const lines = content.split("\n").reduce((n, l) => n + Math.ceil(Math.max(1, l.length) / perLine), 0);
    if (lines <= 2 && lines * fs * LINE_H <= h) return fs;
  }
  return min;
}

export const TextBlock: React.FC<{ block: TB; segFrom: number; align?: "left" | "center" }> = ({
  block,
  segFrom,
  align = "left",
}) => {
  const frame = useCurrentFrame(); // relative to the segment
  const start = block.from - segFrom;
  const end = start + block.durationInFrames;
  const out = exit(frame, end);
  const fs = fitFontSize(block.content, block.fontSize, block.box.w, block.box.h);
  const words = block.content.split(" ");
  const isKey = block.role === "key";

  return (
    <div
      style={{
        position: "absolute",
        left: block.box.x,
        top: block.box.y,
        width: block.box.w,
        height: block.box.h,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: align === "center" ? "center" : "flex-start",
        opacity: 1 - out,
        transform: `translateY(${-24 * out}px)`,
      }}
    >
      <div
        style={{
          fontFamily: fontFamily(block.font),
          fontSize: fs,
          lineHeight: LINE_H,
          fontWeight: isKey ? 800 : 500,
          letterSpacing: isKey ? "-0.02em" : "0",
          color: BRAND.colors[block.color],
          textAlign: align,
          whiteSpace: "pre-wrap",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {words.map((w, i) => {
          const p = enter(frame, start + i * STAGGER_WORD);
          return (
            <span
              key={i}
              style={{
                display: "inline-block",
                opacity: p,
                transform: `translateY(${(1 - p) * 40}px)`,
                filter: `blur(${(1 - p) * 8}px)`,
                marginRight: "0.25em",
              }}
            >
              {w}
            </span>
          );
        })}
      </div>
    </div>
  );
};

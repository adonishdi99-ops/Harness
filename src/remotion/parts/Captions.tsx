/** Captions — burned-in phrase captions from scene.captions, in their validated boxes. */
import React from "react";
import { useCurrentFrame } from "remotion";
import { BRAND } from "../../brand.ts";
import type { Scene } from "../../scene.schema.ts";
import { fontFamily } from "../fonts.ts";
import { enter } from "../motion.ts";

export const Captions: React.FC<{ captions: Scene["captions"] }> = ({ captions }) => {
  const frame = useCurrentFrame();
  const active = captions.filter((c) => frame >= c.from && frame < c.to);
  return (
    <>
      {active.map((c, i) => {
        const p = enter(frame, c.from, 4);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: c.box.x,
              top: c.box.y,
              width: c.box.w,
              height: c.box.h,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            <span
              style={{
                fontFamily: fontFamily("display"),
                fontWeight: 800,
                fontSize: 58,
                lineHeight: 1.1,
                color: BRAND.colors.ink,
                background: BRAND.colors.surface,
                padding: "10px 22px",
                borderRadius: 14,
                textAlign: "center",
                opacity: p,
                transform: `translateY(${(1 - p) * 16}px)`,
              }}
            >
              {c.text}
            </span>
          </div>
        );
      })}
    </>
  );
};

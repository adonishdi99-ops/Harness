/**
 * EndCard — the last ~2 s of every video (brand sheet): Kobi waving, wordmark, handle, "Follow for more".
 * Starts at `from` seconds; slides up over whatever was on screen.
 */
import React from "react";
import { spring } from "remotion";
import { BRAND, PALETTE, WARDROBE, type Look } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot } from "../mascot/Mascot.tsx";

/** "kobi.explains" with the dot in the accent. */
export const Wordmark: React.FC<{ size: number; color: string; dot: string }> = ({ size, color, dot }) => (
  <div style={{ fontFamily: fontFamily("display"), fontWeight: 800, fontSize: size, letterSpacing: -size / 28, lineHeight: 0.95, color }}>
    kobi<span style={{ color: dot }}>.</span>explains
  </div>
);

export const EndCard: React.FC<{ frame: number; fps: number; from: number; look: Look }> = ({ frame, fps, from, look }) => {
  const f = frame - from * fps;
  if (f < 0) return null;
  const s = spring({ frame: f, fps, config: { damping: 16, stiffness: 150 } });
  const s2 = spring({ frame: f - 6, fps, config: { damping: 14, stiffness: 160 } });
  // the end card is always the dark version: charcoal ground, light accent
  const bg = PALETTE.charcoal, accent = PALETTE.terminalLight;
  return (
    <div style={{ position: "absolute", inset: 0, background: bg, transform: `translateY(${(1 - s) * 1920}px)` }}>
      <Mascot frame={f} fps={fps} poses={[[0, "wave"]]} looks={[[0, [540, 1500]]]} mouthCues={[]} env={[]}
        place={{ left: 230, width: 620, top: 300 }} theme={WARDROBE[look.outfit]} />
      {/* a panel Kobi stands behind, so his body doesn't end in mid-air */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 985, bottom: 0, background: "#26292B", borderTop: `6px solid ${accent}` }} />
      <div style={{ position: "absolute", top: 1120, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 30,
        opacity: Math.min(1, s2 * 1.4), transform: `translateY(${(1 - s2) * 60}px)` }}>
        <Wordmark size={120} color={PALETTE.paper} dot={accent} />
        <div style={{ fontFamily: fontFamily("mono"), fontWeight: 700, fontSize: 44, color: accent }}>{BRAND.handle}</div>
        <div style={{ fontFamily: fontFamily("display"), fontWeight: 800, fontSize: 52, color: bg, background: accent, padding: "22px 48px", borderRadius: 999, marginTop: 20 }}>
          Follow for more
        </div>
      </div>
    </div>
  );
};

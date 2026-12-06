/**
 * Outro — the signature sign-off (replaces the old end card). Hard cut to Kobi leaning right into a
 * "doorbell camera": his face fills the frame, cool doorbell light, a slow push-in and a little
 * handheld wobble. He says "Kobi here." (one recording reused in every video, so it's identical
 * each time) and "Follow for more" + the handle appear on the same shot.
 *
 * Pre-rendered (6 Dec, Phase 5): Chrome draws the lens filter wrongly on some frames when it renders several at
 * once (smeared strips of hair, ~1 frame in 4 on the outro; one tab = every frame clean). So the picture is
 * rendered ONCE per outfit, one tab at a time (`npx tsx scripts/outro-clips.ts`, composition "OutroClip"), into
 * public/_fx/outro-<outfit>.mp4, and every video plays that clip. assets/voice/outro-clips.json holds a
 * fingerprint of everything the picture depends on; a test fails when one changes and the clips weren't redone.
 */
import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { BRAND, PALETTE, WARDROBE, type Look, type Outfit } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot } from "../mascot/Mascot.tsx";

export type OutroData = { audio: string; duration: number; text: string; mouthCues: { start: number; end: number; value: string }[]; provider: string };
/** Seconds the shot holds after the line ends. */
/** Seconds Kobi keeps looking into the lens after "Kobi here." (Adonis: about a second longer). */
export const OUTRO_HOLD = 1.9;
export const outroSeconds = (o: OutroData) => o.duration + OUTRO_HOLD;

// Close-up framing: eyes centred at (540, 700); the lens bulge is centred between his eyes.
const S = 5.6, PLACE = { left: 540 - 160 * S, top: 700 - 125 * S, width: 320 * S };

/** Frames in a pre-rendered clip: the outro's length plus one spare frame. */
export const outroClipFrames = (o: OutroData, fps: number) => Math.ceil(outroSeconds(o) * fps) + 1;
export const outroClipFile = (outfit: Outfit) => `_fx/outro-${outfit}.mp4`;

/** In a video: the "Kobi here." line + the pre-rendered picture for this outfit, from `from` seconds. */
export const Outro: React.FC<{ frame: number; fps: number; from: number; look: Look; outro: OutroData }> = ({ frame, fps, from, look, outro }) => {
  if (frame < Math.round(from * fps)) return null;
  return (
    <Sequence from={Math.round(from * fps)} durationInFrames={outroClipFrames(outro, fps)} layout="none">
      <Audio src={staticFile(outro.audio)} />
      <AbsoluteFill style={{ background: PALETTE.charcoal }}>
        <OffthreadVideo src={staticFile(outroClipFile(look.outfit))} muted style={{ width: "100%", height: "100%" }} />
      </AbsoluteFill>
    </Sequence>
  );
};

/** Composition "OutroClip": only the picture, for scripts/outro-clips.ts to render once per outfit. */
export const OutroClip: React.FC<{ outfit: Outfit; outro: OutroData }> = ({ outfit, outro }) => {
  const frame = useCurrentFrame(), { fps } = useVideoConfig();
  return <OutroPicture f={frame} fps={fps} outfit={outfit} outro={outro} />;
};

function OutroPicture({ f, fps, outfit, outro }: { f: number; fps: number; outfit: Outfit; outro: OutroData }) {
  const t = f / fps;
  const push = 1 + Math.min(t, 2) * 0.03; // slow push-in; the tilt makes his forehead nearer the lens, like leaning over a doorbell
  // handheld drift, slow (Phase 5: the old 6–13 Hz shake read as jitter in the last seconds)
  const wobX = Math.sin(t * 2.1) * 3 + Math.sin(t * 3.7) * 1.2, wobY = Math.cos(t * 1.7) * 2.4;
  const txt = spring({ frame: f - Math.round(0.35 * fps), fps, config: { damping: 15, stiffness: 170 } });
  const accent = PALETTE.terminalLight;
  return (
    <div style={{ position: "absolute", inset: 0, background: PALETTE.charcoal, overflow: "hidden" }}>
      {/* ultra-wide lens: a barrel bulge (scripts/make_fisheye.py) so his nose and eyes balloon toward
          the camera and his ears and hood bend away, like a 0.5x phone camera held right at his face */}
      <svg width="0" height="0" style={{ position: "absolute" }}>
        <filter id="kobi-fisheye" filterUnits="userSpaceOnUse" x="0" y="0" width="1080" height="1920" colorInterpolationFilters="sRGB">
          <feImage href={staticFile("_fx/fisheye.png")} x="0" y="0" width="1080" height="1920" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="520" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <Img src={staticFile("_fx/fisheye.png")} style={{ display: "none" }} />
      <div style={{ position: "absolute", inset: 0, filter: "url(#kobi-fisheye)" }}>
        <div style={{ position: "absolute", inset: 0, transform: `translate(${wobX}px, ${wobY}px) scale(${push})`, transformOrigin: "50% 37%" }}>
          <Mascot frame={f} fps={fps} poses={[[0, "neutral"]]} looks={[[0, [540, 700]]]} mouthCues={outro.mouthCues} env={[]}
            place={PLACE} theme={WARDROBE[outfit]} />
        </div>
      </div>
      {/* doorbell light: a cool wash from the device's screen, plus a dark frame like a small lens */}
      <div style={{ position: "absolute", inset: 0, background: "#BFD6EA", opacity: 0.1, mixBlendMode: "screen" }} />
      <div style={{ position: "absolute", inset: 0, boxShadow: "inset 0 0 0 26px #0E1012", borderRadius: 64 }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 210, display: "flex", flexDirection: "column", alignItems: "center", gap: 22,
        opacity: Math.min(1, txt * 1.4), transform: `translateY(${(1 - txt) * 50}px)` }}>
        <div style={{ fontFamily: fontFamily("display"), fontWeight: 800, fontSize: 64, color: PALETTE.charcoal, background: accent, padding: "20px 46px", borderRadius: 999 }}>
          Follow for more
        </div>
        <div style={{ fontFamily: fontFamily("mono"), fontWeight: 700, fontSize: 44, color: PALETTE.paper, background: "#0E1012", padding: "8px 20px", borderRadius: 12 }}>{BRAND.handle}</div>
      </div>
    </div>
  );
}

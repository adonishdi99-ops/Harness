/**
 * Promo — turns one validated scene into a video: segments → templates, then the
 * global layers (captions, grain), music and per-line voice audio.
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import type { Scene } from "../scene.schema.ts";
import { Captions } from "./parts/Captions.tsx";
import { Grain } from "./parts/Grain.tsx";
import { dbToGain } from "./motion.ts";
import { ARollCaptioned } from "./templates/ARollCaptioned.tsx";
import { BeforeAfter } from "./templates/BeforeAfter.tsx";
import { CTAEnd } from "./templates/CTAEnd.tsx";
import { HookCard } from "./templates/HookCard.tsx";
import { ScreenDemo } from "./templates/ScreenDemo.tsx";
import { StatCard } from "./templates/StatCard.tsx";
import type { TemplateProps } from "./templates/types.ts";

const TEMPLATES: Record<Scene["segments"][number]["template"], React.FC<TemplateProps>> = {
  HookCard,
  ScreenDemo,
  ARollCaptioned,
  BeforeAfter,
  StatCard,
  CTAEnd,
};

export const Promo: React.FC<Scene> = (scene) => (
  <AbsoluteFill>
    {scene.segments.map((seg, i) => {
      const T = TEMPLATES[seg.template];
      return (
        <Sequence key={i} from={seg.from} durationInFrames={seg.durationInFrames} name={`${i} ${seg.template}`}>
          <T seg={seg} />
        </Sequence>
      );
    })}
    <Captions captions={scene.captions} />
    <Grain />
    {scene.music && <Audio src={staticFile(scene.music.file)} volume={dbToGain(scene.music.gainDb)} loop />}
    {scene.voice
      .filter((v) => v.audio)
      .map((v) => (
        <Sequence key={v.id} from={v.from} durationInFrames={v.to - v.from + 15} name={`voice ${v.id}`}>
          <Audio src={staticFile(v.audio!)} />
        </Sequence>
      ))}
  </AbsoluteFill>
);

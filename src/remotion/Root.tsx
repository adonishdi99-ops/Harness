/**
 * Root — "Promo" (scene-driven promo videos), "MascotTest" (voice + mascot test) and "Explainer" (Kobi explainers). Props = a scene JSON. The scene is re-validated with
 * the same zod schema at render time, so an invalid scene can never render.
 * (Policy checks H4–H12 still run before this, in validate_scene.)
 */
import React from "react";
import { PurpleWebsite, sampleSeconds, type SampleProps } from "./samples/PurpleWebsite.tsx";
import { Composition, Still } from "remotion";
import { Pfp } from "./Pfp.tsx";
import example from "../../fixtures/good.scene.json";
import { FPS, HEIGHT, SceneSchema, WIDTH, type Scene } from "../scene.schema.ts";
import "./fonts.ts";
import { Promo } from "./Promo.tsx";
import { MascotTest, totalSeconds, type MascotTestProps } from "./MascotTest.tsx";
import outroAsset from "../../assets/voice/outro.json";
import { OutroClip, outroClipFrames, type OutroData } from "./parts/Outro.tsx";
import voiceFixture from "../../fixtures/voice/voice.json";
import { Explainer, explainerSeconds } from "./explainer/Explainer.tsx";
import type { ExplainerScene } from "../harness/explainer.ts";
import explainerFixture from "../../fixtures/explainer/preview.scene.json";

export const Root: React.FC = () => (
  <>
  <Composition
    id="Promo"
    component={Promo as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={example.durationInFrames}
    defaultProps={example as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => {
      const scene: Scene = SceneSchema.parse(props);
      return { durationInFrames: scene.durationInFrames, props: scene as unknown as Record<string, unknown> };
    }}
  />
  <Composition
    id="MascotTest"
    component={MascotTest as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={Math.ceil(totalSeconds({ voice: voiceFixture, outro: outroAsset } as unknown as MascotTestProps) * FPS)}
    defaultProps={{ voice: voiceFixture, audio: "_voice/fixture.wav", outro: outroAsset } as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(totalSeconds(props as unknown as MascotTestProps) * FPS) })}
  />
  <Composition
    id="Explainer"
    component={Explainer as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={Math.ceil(explainerSeconds(explainerFixture as unknown as ExplainerScene) * FPS)}
    defaultProps={explainerFixture as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(explainerSeconds(props as unknown as ExplainerScene) * FPS) })}
  />
  {/* Hand-built sample of the new style (26 Dec); not used by the harness */}
  <Composition
    id="PurpleWebsite"
    component={PurpleWebsite as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={900}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(sampleSeconds(props as unknown as SampleProps) * FPS) })}
  />
  <Composition
    id="OutroClip"
    component={OutroClip as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={outroClipFrames(outroAsset as unknown as OutroData, FPS)}
    defaultProps={{ outfit: "charcoal", outro: outroAsset } as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => ({ durationInFrames: outroClipFrames((props as unknown as { outro: OutroData }).outro, FPS) })}
  />
  <Still id="Pfp" component={Pfp} width={1080} height={1080} />
  </>
);

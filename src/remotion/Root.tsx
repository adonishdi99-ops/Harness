/**
 * Root — "Promo" (scene-driven promo videos) and "MascotTest" (voice + mascot test scene). Props = a scene JSON. The scene is re-validated with
 * the same zod schema at render time, so an invalid scene can never render.
 * (Policy checks H4–H12 still run before this, in validate_scene.)
 */
import React from "react";
import { Composition } from "remotion";
import example from "../../fixtures/good.scene.json";
import { FPS, HEIGHT, SceneSchema, WIDTH, type Scene } from "../scene.schema.ts";
import "./fonts.ts";
import { Promo } from "./Promo.tsx";
import { MascotTest, totalSeconds, type MascotTestProps } from "./MascotTest.tsx";
import outroAsset from "../../assets/voice/outro.json";
import voiceFixture from "../../fixtures/voice/voice.json";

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
  </>
);

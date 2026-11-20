/**
 * scene.schema.ts — the contract between the free worker LLMs and the Remotion templates.
 *
 * Workers output ONE JSON object matching `SceneSchema`. They never write React.
 * The same schema is imported by the Remotion templates, so "valid scene" and
 * "renderable scene" mean the same thing.
 *
 * Shape checks (types, enums, ranges, timeline consistency) live here.
 * Policy checks (safe zone, claims, keyword, licences…) live in validate_scene.ts.
 */
import { z } from "zod";
import { COLOR_KEYS, FONT_KEYS } from "./brand.ts";

export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
export const MAX_SECONDS = 140; // X non-Premium limit is 2:20
export const MAX_FRAMES = MAX_SECONDS * FPS;

/** House safe zone in px (playbook §2.1). Text must stay inside x 60–940, y 220–1500. */
export const SAFE_ZONE = { top: 220, bottom: 420, right: 140, left: 60 } as const;

export const TEMPLATES = [
  "HookCard",
  "ScreenDemo",
  "ARollCaptioned",
  "BeforeAfter",
  "StatCard",
  "CTAEnd",
] as const;
export const HOOK_TEMPLATES = ["HookCard", "ARollCaptioned"] as const;

export const PILLARS = ["demo", "breakdown", "before-after", "build-in-public", "opinion"] as const;
export const HOOK_ARCHETYPES = ["result-first", "problem", "contrarian", "curiosity", "process-tease"] as const;

/** Where a media file came from. Anything downloaded from a platform is not allowed (H11). */
export const ASSET_ORIGINS = ["own-recording", "own-screen-capture", "remotion-render", "licensed-stock"] as const;

const Frame = z.number().int().nonnegative();
const Duration = z.number().int().positive();

export const BoxSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
  })
  .strict();

export const TextBlockSchema = z
  .object({
    content: z.string().trim().min(1),
    role: z.enum(["body", "key"]),
    font: z.enum(FONT_KEYS),
    color: z.enum(COLOR_KEYS),
    fontSize: z.number().int().positive(),
    box: BoxSchema,
    /** Frame offset relative to the start of the video (not the segment). */
    from: Frame,
    durationInFrames: Duration,
  })
  .strict();

/** Templates that show media and therefore need `asset` (BeforeAfter also needs `assetAfter`). */
export const MEDIA_TEMPLATES = ["ScreenDemo", "ARollCaptioned", "BeforeAfter"] as const;

export const AssetSchema = z
  .object({
    /** Path inside the Remotion `public/` folder, e.g. "recordings/stockvize-order.mp4". */
    path: z.string().min(1),
    origin: z.enum(ASSET_ORIGINS),
    /** Skip this many frames at the start of the clip (trim dead setup frames). */
    trimStartFrames: Frame.default(0),
  })
  .strict();

export const SegmentSchema = z
  .object({
    template: z.enum(TEMPLATES),
    from: Frame,
    durationInFrames: Duration,
    background: z.enum(COLOR_KEYS).default("bg"),
    texts: z.array(TextBlockSchema).default([]),
    asset: AssetSchema.optional(),
    /** BeforeAfter only: the "after" media. `asset` is the "before". */
    assetAfter: AssetSchema.optional(),
  })
  .strict()
  .superRefine((seg, ctx) => {
    if ((MEDIA_TEMPLATES as readonly string[]).includes(seg.template) && !seg.asset)
      ctx.addIssue({ code: "custom", path: ["asset"], message: `${seg.template} needs an asset` });
    if (seg.template === "BeforeAfter" && !seg.assetAfter)
      ctx.addIssue({ code: "custom", path: ["assetAfter"], message: "BeforeAfter needs assetAfter" });
    if (seg.template !== "BeforeAfter" && seg.assetAfter)
      ctx.addIssue({ code: "custom", path: ["assetAfter"], message: "assetAfter is only for BeforeAfter" });
  });

export const VoiceLineSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().trim().min(1),
    from: Frame,
    to: Frame,
    /**
     * Audio file for this line in `public/` (TTS output or a VO recording).
     * Omit when the speech is inside an A-roll clip (the clip's own audio plays).
     */
    audio: z.string().min(1).optional(),
  })
  .strict()
  .refine((v) => v.to > v.from, { message: "voice line must end after it starts" });

export const CaptionSchema = z
  .object({
    voiceId: z.string().min(1),
    text: z.string().trim().min(1),
    from: Frame,
    to: Frame,
    box: BoxSchema,
  })
  .strict()
  .refine((c) => c.to > c.from, { message: "caption must end after it starts" });

export const SceneSchema = z
  .object({
    version: z.literal(1),
    id: z.string().regex(/^vid_\d{4,}$/, "id must look like vid_0042"),
    source: z.literal("remotion"),
    pillar: z.enum(PILLARS),
    /** Plain-language search keyword, e.g. "AI WhatsApp agent". */
    keyword: z.string().trim().min(3),
    fps: z.literal(FPS),
    width: z.literal(WIDTH),
    height: z.literal(HEIGHT),
    durationInFrames: Duration.max(MAX_FRAMES),
    hook: z
      .object({
        archetype: z.enum(HOOK_ARCHETYPES),
        /** Exactly 3 on-screen hook variants; the judge picks one. */
        variants: z.tuple([z.string().trim().min(1), z.string().trim().min(1), z.string().trim().min(1)]),
        chosen: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        /** The spoken hook line (or the first line Adonis says on camera). */
        spoken: z.string().trim().min(1),
      })
      .strict(),
    segments: z.array(SegmentSchema).min(1),
    voice: z.array(VoiceLineSchema).default([]),
    captions: z.array(CaptionSchema).default([]),
    music: z
      .object({
        file: z.string().min(1),
        gainDb: z.number().max(0),
      })
      .strict()
      .nullable()
      .default(null),
    /** True if any voice is TTS (e.g. Kokoro) → TikTok AI label required. */
    aiVoice: z.boolean(),
    cta: z.string().trim().min(1),
    posts: z
      .object({
        tiktok: z.string().trim().min(1),
        instagram: z.string().trim().min(1),
        x: z.string().trim().min(1),
      })
      .strict(),
  })
  .strict()
  .superRefine((s, ctx) => {
    // Timeline consistency: segments ordered, no gaps/overlaps, cover the whole video.
    let cursor = 0;
    s.segments.forEach((seg, i) => {
      if (seg.from !== cursor) {
        ctx.addIssue({
          code: "custom",
          path: ["segments", i, "from"],
          message: `segment ${i} starts at frame ${seg.from}, expected ${cursor} (no gaps or overlaps)`,
        });
      }
      cursor = seg.from + seg.durationInFrames;
      seg.texts.forEach((t, j) => {
        if (t.from < seg.from || t.from + t.durationInFrames > seg.from + seg.durationInFrames) {
          ctx.addIssue({
            code: "custom",
            path: ["segments", i, "texts", j],
            message: `text "${t.content}" runs outside its segment (frames ${seg.from}–${seg.from + seg.durationInFrames})`,
          });
        }
      });
    });
    if (cursor !== s.durationInFrames) {
      ctx.addIssue({
        code: "custom",
        path: ["durationInFrames"],
        message: `segments end at frame ${cursor} but durationInFrames is ${s.durationInFrames}`,
      });
    }
    const ids = new Set<string>();
    s.voice.forEach((v, i) => {
      if (ids.has(v.id)) ctx.addIssue({ code: "custom", path: ["voice", i, "id"], message: `duplicate voice id ${v.id}` });
      ids.add(v.id);
      if (v.to > s.durationInFrames)
        ctx.addIssue({ code: "custom", path: ["voice", i, "to"], message: "voice line runs past the end of the video" });
    });
  });

export type Scene = z.infer<typeof SceneSchema>;
export type TextBlock = z.infer<typeof TextBlockSchema>;

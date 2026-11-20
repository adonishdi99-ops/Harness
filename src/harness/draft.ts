/**
 * draft.ts — what YOU give the harness (a Brief) and what a worker LLM writes back (a Draft).
 *
 * Brief: your real project, the angle, and the recordings that exist. Workers can only use
 * assets listed here, so they can't invent footage. Briefs live in content/briefs.json and can be
 * added from the GitHub web editor on your phone.
 *
 * Draft: the small creative part (hook, beats, words, timing in seconds). No frames, pixels or
 * colours. Free models are bad at arithmetic, so compile.ts does that part deterministically.
 */
import { z } from "zod";
import { ASSET_ORIGINS, HOOK_ARCHETYPES, PILLARS, TEMPLATES } from "../scene.schema.ts";

export const BriefAssetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, "asset id: lowercase, digits, dashes"),
    /** Path inside public/, e.g. "recordings/stockvize-order.mp4". */
    path: z.string().min(1),
    kind: z.enum(["screen", "aroll", "image"]),
    origin: z.enum(ASSET_ORIGINS),
    /** What's visible/heard. Workers pick assets by this, so be specific. */
    description: z.string().min(5),
    seconds: z.number().positive(),
    /** A-roll only: exactly what you say in the clip (becomes captions). */
    transcript: z.string().optional(),
    trimStartSeconds: z.number().nonnegative().default(0),
  })
  .strict()
  .refine((a) => a.kind !== "aroll" || !!a.transcript, { message: "aroll assets need a transcript" });

export const BriefSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    status: z.enum(["queued", "produced", "skipped"]).default("queued"),
    project: z.string().min(2),
    pillar: z.enum(PILLARS),
    keyword: z.string().min(3),
    angle: z.string().min(10),
    audience: z.string().default("small business owners and founders who might hire Adonis"),
    assets: z.array(BriefAssetSchema).min(1),
    /** Reasons from your `redo` replies get appended here and shown to the worker next time. */
    notes: z.array(z.string()).default([]),
  })
  .strict();

export const BriefsFileSchema = z.object({ briefs: z.array(BriefSchema) }).strict();

export type Brief = z.infer<typeof BriefSchema>;
export type BriefAsset = z.infer<typeof BriefAssetSchema>;

export const DraftBeatSchema = z
  .object({
    template: z.enum(TEMPLATES),
    seconds: z.number().min(1).max(12),
    /** On-screen text (≤ 7 words). Required for HookCard, StatCard, CTAEnd. */
    text: z.string().trim().min(1).optional(),
    /** true = big key text, false = smaller body text. */
    emphasis: z.boolean().default(false),
    /** Voice-over line for this beat (ignored for ARollCaptioned: the transcript is used). */
    say: z.string().trim().min(1).optional(),
    /** Asset id from the brief (ScreenDemo, ARollCaptioned, BeforeAfter). */
    asset: z.string().optional(),
    /** BeforeAfter only: the "after" asset id. */
    assetAfter: z.string().optional(),
  })
  .strict();

export const DraftSchema = z
  .object({
    hook: z
      .object({
        archetype: z.enum(HOOK_ARCHETYPES),
        variants: z.tuple([z.string().trim().min(1), z.string().trim().min(1), z.string().trim().min(1)]),
        chosen: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        spoken: z.string().trim().min(1),
      })
      .strict(),
    beats: z.array(DraftBeatSchema).min(3).max(12),
    cta: z.string().trim().min(1),
    posts: z
      .object({
        tiktok: z.string().trim().min(1),
        instagram: z.string().trim().min(1),
        x: z.string().trim().min(1),
      })
      .strict(),
  })
  .strict();

export type Draft = z.infer<typeof DraftSchema>;
export type DraftBeat = z.infer<typeof DraftBeatSchema>;

/** The JSON shape shown to workers in the prompt (kept next to the schema so they can't drift). */
export const DRAFT_EXAMPLE: Draft = {
  hook: {
    archetype: "result-first",
    variants: ["My AI WhatsApp agent takes orders", "This AI WhatsApp agent never sleeps", "Your shop needs an AI WhatsApp agent"],
    chosen: 0,
    spoken: "This AI WhatsApp agent takes orders for you",
  },
  beats: [
    { template: "HookCard", seconds: 2.5, emphasis: true },
    { template: "HookCard", seconds: 2.5, text: "Built for small Nigerian shops", emphasis: false },
    { template: "ScreenDemo", seconds: 3, text: "Customer orders on WhatsApp", emphasis: false, asset: "order-flow" },
    { template: "ARollCaptioned", seconds: 4, emphasis: false, asset: "adonis-why" },
    { template: "StatCard", seconds: 3, text: "Orders logged in seconds", emphasis: true },
    { template: "CTAEnd", seconds: 3, text: "DM me AGENT", emphasis: true },
  ],
  cta: "Need an AI agent for your business? DM me 'AGENT'.",
  posts: {
    tiktok: "AI WhatsApp agent that takes shop orders for you\nOrders and stock in one chat. DM me AGENT.\n#aiagent #whatsappbusiness",
    instagram: "AI WhatsApp agent for small shops: orders + stock, handled\nDM me AGENT if you want one.",
    x: "AI WhatsApp agent I built for small shops. Orders come in, stock updates itself.\nDM me if you want one.",
  },
};

/**
 * compile.ts — Draft + Brief → full Scene JSON (deterministic, no LLM).
 *
 * Does everything free models get wrong: frame maths, layout boxes inside the safe zone,
 * font sizes, colours per template, captions split and timed from the voice lines, asset paths.
 * Problems a worker CAN fix (unknown asset id, missing text, wrong asset kind) come back as
 * readable errors that go into the retry prompt.
 */
import type { Scene } from "../scene.schema.ts";
import type { Brief, BriefAsset, Draft, DraftBeat } from "./draft.ts";

const FPS = 30;
const CAPTION_BOX = { x: 60, y: 1280, w: 880, h: 200 };
const WORDS_PER_SECOND = 2.6; // calm speaking pace
const MAX_CAPTION_WORDS = 6;

type Layout = { box: { x: number; y: number; w: number; h: number }; font: "display" | "mono"; key: number; body: number };
const LAYOUT: Record<DraftBeat["template"], Layout> = {
  HookCard: { box: { x: 80, y: 640, w: 860, h: 360 }, font: "display", key: 104, body: 72 },
  ScreenDemo: { box: { x: 80, y: 260, w: 860, h: 120 }, font: "mono", key: 72, body: 64 },
  ARollCaptioned: { box: { x: 80, y: 260, w: 860, h: 160 }, font: "display", key: 96, body: 64 },
  BeforeAfter: { box: { x: 330, y: 340, w: 610, h: 80 }, font: "mono", key: 64, body: 64 },
  StatCard: { box: { x: 80, y: 700, w: 860, h: 300 }, font: "display", key: 96, body: 72 },
  CTAEnd: { box: { x: 80, y: 760, w: 860, h: 200 }, font: "display", key: 120, body: 80 },
};

export class CompileError extends Error {
  constructor(public problems: string[]) {
    super(problems.join("; "));
  }
}

const wordsOf = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** Split a line into ≤ 6-word caption chunks timed in proportion to their word counts. */
function captionChunks(voiceId: string, text: string, from: number, to: number): Scene["captions"] {
  const words = wordsOf(text);
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += MAX_CAPTION_WORDS) chunks.push(words.slice(i, i + MAX_CAPTION_WORDS));
  const total = words.length;
  let cursor = from;
  return chunks.map((c, i) => {
    const end = i === chunks.length - 1 ? to : Math.round(from + ((to - from) * words.slice(0, (i + 1) * MAX_CAPTION_WORDS).length) / total);
    const cap = { voiceId, text: c.join(" "), from: cursor, to: Math.max(end, cursor + 1), box: { ...CAPTION_BOX } };
    cursor = cap.to;
    return cap;
  });
}

function colorFor(template: DraftBeat["template"], index: number, emphasis: boolean): Scene["segments"][number]["texts"][number]["color"] {
  if (template === "StatCard") return "accent";
  if (template === "HookCard" && index > 0 && !emphasis) return "accent";
  return "ink";
}

export function compileDraft(draft: Draft, brief: Brief, opts: { id: string; music: { file: string; gainDb: number } | null }): Scene {
  const problems: string[] = [];
  const assets = new Map(brief.assets.map((a) => [a.id, a]));
  const ids = [...assets.keys()].join(", ");

  const segments: Scene["segments"] = [];
  const voice: Scene["voice"] = [];
  const captions: Scene["captions"] = [];
  let cursor = 0;

  const getAsset = (beatNo: number, id: string | undefined, want: BriefAsset["kind"][], field: string) => {
    if (!id) {
      problems.push(`beat ${beatNo}: ${field} is required (one of: ${ids})`);
      return undefined;
    }
    const a = assets.get(id);
    if (!a) {
      problems.push(`beat ${beatNo}: ${field} "${id}" is not in the brief (use one of: ${ids})`);
      return undefined;
    }
    if (!want.includes(a.kind)) {
      problems.push(`beat ${beatNo}: ${field} "${id}" is a ${a.kind} asset; this template needs ${want.join(" or ")}`);
      return undefined;
    }
    return { path: a.path, origin: a.origin, trimStartFrames: Math.round(a.trimStartSeconds * FPS) };
  };

  draft.beats.forEach((beat, i) => {
    const n = i + 1;
    const dur = Math.max(30, Math.round(beat.seconds * FPS));
    const from = cursor;
    const seg: Scene["segments"][number] = { template: beat.template, from, durationInFrames: dur, background: "bg", texts: [] };

    // Media
    if (beat.template === "ScreenDemo") seg.asset = getAsset(n, beat.asset, ["screen", "image"], "asset");
    if (beat.template === "ARollCaptioned") seg.asset = getAsset(n, beat.asset, ["aroll"], "asset");
    if (beat.template === "BeforeAfter") {
      seg.asset = getAsset(n, beat.asset, ["screen", "image"], "asset");
      seg.assetAfter = getAsset(n, beat.assetAfter, ["screen", "image"], "assetAfter");
    }

    // On-screen text. The first beat always shows the chosen hook (H6 needs it on screen by frame 3).
    const text = i === 0 ? draft.hook.variants[draft.hook.chosen] : beat.text;
    if (!text && ["HookCard", "StatCard", "CTAEnd"].includes(beat.template))
      problems.push(`beat ${n}: ${beat.template} needs "text"`);
    if (text) {
      const lay = LAYOUT[beat.template];
      const emphasis = i === 0 || beat.emphasis;
      seg.texts.push({
        content: text,
        role: emphasis ? "key" : "body",
        font: lay.font,
        color: colorFor(beat.template, i, emphasis),
        fontSize: emphasis ? lay.key : lay.body,
        box: { ...lay.box },
        from,
        durationInFrames: dur,
      });
    }

    // Voice: hook beat says hook.spoken; A-roll uses its real transcript; others use `say`.
    let line: string | undefined = beat.say;
    if (i === 0) line = draft.hook.spoken;
    if (beat.template === "ARollCaptioned" && seg.asset) line = assets.get(beat.asset!)?.transcript;
    if (line) {
      const id = `v${n}`;
      const start = i === 0 ? 0 : from + 3;
      const spoken = Math.round((wordsOf(line).length / WORDS_PER_SECOND) * FPS);
      const end = Math.min(from + dur - 3, start + Math.max(spoken, 20));
      if (end <= start) problems.push(`beat ${n}: too short (${beat.seconds}s) for its voice line`);
      else {
        voice.push({ id, text: line, from: start, to: end });
        captions.push(...captionChunks(id, line, start, end));
      }
    }

    segments.push(seg);
    cursor += dur;
  });

  if (draft.beats[0] && !["HookCard", "ARollCaptioned"].includes(draft.beats[0].template))
    problems.push(`beat 1 must be HookCard or ARollCaptioned (the hook)`);
  if (draft.beats.at(-1)?.template !== "CTAEnd") problems.push(`the last beat must be CTAEnd`);
  if (problems.length) throw new CompileError(problems);

  return {
    version: 1,
    id: opts.id,
    source: "remotion",
    pillar: brief.pillar,
    keyword: brief.keyword,
    fps: 30,
    width: 1080,
    height: 1920,
    durationInFrames: cursor,
    hook: draft.hook,
    segments,
    voice,
    captions,
    music: opts.music,
    aiVoice: false, // no TTS step yet: voice lines without audio are caption-only
    cta: draft.cta,
    posts: draft.posts,
  };
}

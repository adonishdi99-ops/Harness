/**
 * explainer.schema.ts — the contract for Kobi explainer videos, shared by the worker prompt,
 * the compiler (src/harness/explainer.ts), the checks and the Remotion template
 * (src/remotion/explainer/). Same idea as scene.schema.ts for promos, but voice-first:
 *
 *   worker writes ExplainerDraft (words + which card to show)  →  one voice request for the whole
 *   script  →  word timestamps decide exactly when each card appears  →  ExplainerScene  →  render.
 *
 * Workers never give times, pixels or colours. Card fields have hard length limits so text always
 * fits the layout (the template never has to shrink text).
 */
import { z } from "zod";

export const EXPLAINER_MAX_SECONDS = 100; // voice length cap (target 55–75 s); the outro adds ~2 s
export const EXPLAINER_TARGET = { min: 55, max: 75 } as const; // Adonis: aim for ~1 minute
/** Adonis 2026-11-30: of the day's videos, one ~1 min ("long") and one 30–45 s ("short"). Words ≈ 2.7 per second.
 *  words = what check E10 accepts (a little slack around the target), seconds = the E6 timing target. */
export const LENGTHS = {
  long: { seconds: { min: 55, max: 75 }, words: { min: 135, max: 210 }, say: "145–200 words (about 55–75 seconds; aim for ~1 minute)" },
  short: { seconds: { min: 30, max: 45 }, words: { min: 75, max: 125 }, say: "85–115 words (about 30–45 seconds): one idea, fewer beats, no recap beat" },
} as const;
export type VideoLength = keyof typeof LENGTHS;
/** "save this" list videos: how many pick cards (check E7). */
export const LIST_PICKS = { min: 3, max: 5 } as const;
export const BEAT_SECONDS = { min: 1.5, max: 14 } as const;
/**
 * Most words one beat (one card) may say, checked BEFORE the voice is made (E10). Kobi's voice averages ~2.6 words/s,
 * but punchy lines with pauses run ~2.2 words/s: 33 words held one card 15 s and failed E6 after the voice was
 * already spent, twice (vid_0020, vid_0021). 28 × 1/2.2 ≈ 12.7 s stays under BEAT_SECONDS.max.
 */
export const BEAT_MAX_WORDS = 28;

const S = (max: number) => z.string().trim().min(1).max(max);

/** Code/terminal lines: monospace at 34 chars per line is the widest that fits the card. */
const CodeLine = z.string().max(34);

export const HookCard = z.object({
  kind: z.literal("hook"),
  /** Big title, ≤ 6 words. */
  title: S(40),
  /** Small line above the title, e.g. "Vibe coders, check this". */
  kicker: S(32).optional(),
  /** 22 Dec: the hook SHOWS the problem (a failing terminal, a chat, a broken line of code, a page) under the title,
   *  instead of being a text card for 5 seconds (all of the last 25 videos opened on the same text card). */
  show: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("terminal"), lines: z.array(CodeLine.min(1)).min(1).max(3) }).strict(),
    z.object({ kind: z.literal("code"), file: S(28), lines: z.array(CodeLine).min(1).max(4), highlight: z.number().int().min(1).optional() }).strict(),
    z.object({ kind: z.literal("chat"), app: S(16), messages: z.array(z.object({ from: z.enum(["you", "ai"]), text: S(56) }).strict()).min(1).max(2) }).strict(),
    z.object({ kind: z.literal("browser"), url: z.string().trim().min(1).max(44).regex(/^[a-z0-9][a-z0-9.-]*(:\d+)?(\/[^\s]*)?$/i), title: S(28), lines: z.array(S(34)).min(1).max(2) }).strict(),
  ]).optional(),
}).strict();

export const CodeCard = z.object({
  kind: z.literal("code"),
  file: S(28),
  lines: z.array(CodeLine).min(1).max(8),
  /** 1-based line to highlight (the bad or important line). */
  highlight: z.number().int().min(1).optional(),
  /** Small pill in the header, e.g. "runs in the browser". */
  badge: S(22).optional(),
}).strict();

export const TerminalCard = z.object({
  kind: z.literal("terminal"),
  /** Lines starting with "$ " are typed commands; the rest are output. A line starting with two spaces right after a
   *  command continues that command (3 Dec: a long SQL command split into two "$ " lines read as two broken ones). */
  lines: z.array(CodeLine.min(1)).min(1).max(7),
}).strict();

export const ChatCard = z.object({
  kind: z.literal("chat"),
  /** The AI's name as plain text, e.g. "Claude", "ChatGPT". No logos. */
  app: S(16),
  messages: z.array(z.object({ from: z.enum(["you", "ai"]), text: S(110) }).strict()).min(1).max(3),
}).strict();

export const PostCard = z.object({
  kind: z.literal("post"),
  /** Generic author only: never a real person. The card always shows an "example" tag. */
  author: z.enum(["a dev", "a founder", "a user", "you"]),
  text: S(140),
}).strict();

export const ListCard = z.object({
  kind: z.enum(["checklist", "steps"]),
  title: S(30),
  items: z.array(S(30)).min(2).max(5),
}).strict();

export const CompareCard = z.object({
  kind: z.literal("compare"),
  bad: S(56),
  good: S(56),
  badLabel: S(12).default("Don't"),
  goodLabel: S(12).default("Do"),
}).strict();

export const StatCard = z.object({
  kind: z.literal("stat"),
  /** Must be listed in knowledge/facts.md "Allowed numbers" (checked). */
  value: S(10),
  label: S(44),
  /** Where the number comes from, shown small under it. */
  source: S(48),
}).strict();

export const ScreenshotCard = z.object({
  kind: z.literal("screenshot"),
  /** A real capture Adonis adds to public/shots/ (no downloads from platforms). */
  asset: z.string().regex(/^shots\/[a-z0-9-]+\.(png|jpe?g|webp)$/, "asset must be shots/<name>.png|jpg|webp"),
  caption: S(36).optional(),
}).strict();

/** V2.2 picture cards. Icons are a fixed set (line icons drawn in code, never brand logos). */
export const ICONS = ["lock", "unlock", "key", "warning", "check", "cross", "file", "code-file", "folder", "server", "cloud", "bug",
  "shield", "shield-ok", "user", "users", "database", "terminal", "branch", "commit", "bot", "eye", "hidden", "clock", "money",
  "bolt", "globe", "phone", "laptop", "code", "package", "mail", "search", "bell", "refresh", "trash", "upload", "download",
  "sparkles", "brain", "chat", "wrench", "gauge", "fire", "blocked", "link"] as const;
const Icon = z.enum(ICONS);

/** A short chain of steps, drawn as icons joined by arrows, e.g. .env → commit → GitHub → anyone. */
export const FlowCard = z.object({
  kind: z.literal("flow"),
  title: S(30).optional(),
  nodes: z.array(z.object({ icon: Icon, label: S(14) }).strict()).min(2).max(4),
  /** 1-based node where it goes wrong: it gets a ✗ and a shake. */
  bad: z.number().int().min(1).max(4).optional(),
}).strict();

/** One idea as a picture: a big icon and one or two words, e.g. [unlock] "PUBLIC". */
export const ConceptCard = z.object({
  kind: z.literal("concept"),
  icon: Icon,
  word: S(16),
  sub: S(40).optional(),
  tone: z.enum(["good", "bad", "neutral"]).default("neutral"),
}).strict();

/** Short items that each get a ✓ or ✗ as they pop in. */
export const VerdictCard = z.object({
  kind: z.literal("verdict"),
  title: S(30),
  items: z.array(z.object({ text: S(26), ok: z.boolean() }).strict()).min(2).max(4),
}).strict();

/**
 * One item of a "save this" list: a named tool or step, numbered by the template in the order the pick
 * cards appear ("1 of 4"). The name must appear in the topic's source pages (check E7): no invented tools.
 */
export const PickCard = z.object({
  kind: z.literal("pick"),
  /** The tool, skill, command or step, exactly as the source names it, e.g. "frontend-design", "/clear". */
  name: S(24),
  /** What it makes happen, plainly: "Claude picks fonts on purpose", "Starts a fresh chat". */
  does: S(48),
  icon: Icon,
  /** Small tag; only when the source says so (the fact-check reads it as a claim). */
  tag: z.enum(["free", "open source", "built in", "paid"]).optional(),
}).strict();

/** Engagement ask, always the last beat: a question to answer in the comments, save, or share. */
export const CtaCard = z.object({
  kind: z.literal("cta"),
  /** "follow" only on Part 1 of a two-part video ("Part 2: the fix. Follow so you don't miss it"); checked by E9. */
  action: z.enum(["comment", "save", "share", "follow"]),
  /** Big line on the card, e.g. "Ever leaked a key?" (for "comment" it must be a question). */
  text: S(40),
}).strict();

/**
 * Phase 2c (7 Dec): real-looking objects. Drawn in our house style with real UI detail (tab strip, padlock,
 * branch chips, diff gutters, switches) but no product's logo or look. No counts anywhere (no "+12 −3",
 * no PR numbers): those would be invented numbers.
 */
/** A browser window: the URL types in, then the page loads line by line as Kobi says each line.
 *  url: a placeholder (yoursite.com, localhost, example.com) or a site the topic's sources name (E13). */
export const BrowserCard = z.object({
  kind: z.literal("browser"),
  url: z.string().trim().min(1).max(44).regex(/^[a-z0-9][a-z0-9.-]*(:\d+)?(\/[^\s]*)?$/i, "url: host/path without https://, e.g. yoursite.com/.well-known/security.txt"),
  /** The tab's title. */
  title: S(28),
  lines: z.array(S(34)).min(1).max(4),
  /** 1-based line that gets marked. */
  highlight: z.number().int().min(1).max(4).optional(),
}).strict();

/** A pull request: status pill, title, branch, and 1–4 diff lines (+ added, - removed) landing as Kobi says them.
 *  status "merged" starts as open and flips to merged after the last diff line. */
export const PrCard = z.object({
  kind: z.literal("pr"),
  title: S(44),
  status: z.enum(["open", "merged", "changes"]),
  /** The branch it comes from, e.g. "fix/leaked-key". */
  branch: z.string().trim().min(1).max(24).regex(/^[a-z0-9._\/-]+$/i, "branch: letters, digits, . _ / - only"),
  file: S(28),
  diff: z.array(z.object({ op: z.enum(["+", "-"]), text: z.string().max(34) }).strict()).min(1).max(4),
}).strict();

/** A settings screen: 2–4 rows with switches. `flip` (1-based row) starts the other way and flips to its `on`
 *  value when Kobi says that row's words (the one thing that changes). */
export const SettingsCard = z.object({
  kind: z.literal("settings"),
  title: S(24),
  rows: z.array(z.object({ label: S(26), hint: S(36).optional(), on: z.boolean() }).strict()).min(2).max(4),
  flip: z.number().int().min(1).max(4).optional(),
}).strict();

/** 22 Dec: a small app screen, drawn by code, shown broken first and then fixed (the judge kept failing scripts because
 *  "the card only shows an icon and a word"). Fixed set: the writer picks WHICH problem, never what is drawn. */
export const DEMOS = ["contrast", "tap-target", "loading", "error-message"] as const;
export const DemoCard = z.object({ kind: z.literal("demo"), what: z.enum(DEMOS), before: S(18).default("Before"), after: S(18).default("After") }).strict();

/** 22 Dec: 1–3 bars that fill (or drain) while Kobi talks: a context window, a bill, a limit. Levels are words, never
 *  numbers, and the card says "illustration", so it can't invent a measurement. */
export const LEVELS = ["empty", "low", "half", "high", "full"] as const;
export const MeterCard = z.object({
  kind: z.literal("meter"),
  title: S(30),
  rows: z.array(z.object({ label: S(26), from: z.enum(LEVELS), to: z.enum(LEVELS), bad: z.boolean().default(false) }).strict()).min(1).max(3),
}).strict();

export const CardSchema = z.discriminatedUnion("kind", [HookCard, CodeCard, TerminalCard, ChatCard, PostCard, ListCard, CompareCard, StatCard, ScreenshotCard, CtaCard, FlowCard, ConceptCard, VerdictCard, PickCard, BrowserCard, PrCard, SettingsCard, DemoCard, MeterCard]);
export type Card = z.infer<typeof CardSchema>;
export const CARD_KINDS = ["hook", "code", "terminal", "chat", "post", "checklist", "steps", "compare", "stat", "screenshot", "cta", "flow", "concept", "verdict", "pick", "browser", "pr", "settings", "demo", "meter"] as const;

/**
 * Phase 2 (3 Dec): one thing that CHANGES on the card when the beat's second sentence starts, so a card never
 * sits still for the whole beat. Pick one:
 *  - stamp: a tilted stamp slapped on the card's corner, e.g. "NOT FOR CLIENTS" (the catch, the verdict).
 *  - chips: 1–3 small tags that pile up under the card one by one, e.g. ["AGPL app", "weights: non-commercial"].
 * The template decides when (the second sentence, or the words it names) and where; never on the hook or the CTA (E2).
 */
export const ThenSchema = z.union([
  z.object({ stamp: S(16) }).strict(),
  z.object({ chips: z.array(S(18)).min(1).max(3) }).strict(),
]);
export type Then = z.infer<typeof ThenSchema>;

/** What Kobi does during a beat. "auto" = picked by code from the card kind and the video's structure
 *  (timing.ts pickActs). Phase 4 added shrug, handsOnHead ("oh no") and thumbsUp. */
export const KOBI_MOVES = ["auto", "wave", "point", "think", "shocked", "neutral", "shrug", "handsOnHead", "thumbsUp"] as const;

export const BeatSchema = z.object({
  /** What Kobi says while this card is on screen (one or two sentences). */
  say: S(240),
  card: CardSchema,
  kobi: z.enum(KOBI_MOVES).default("auto"),
  /** Up to 4 words from `say` that get the accent style in the captions. */
  keys: z.array(z.string().trim().min(1)).max(4).default([]),
  /** V2.2: starts a new section, shown in the top tracker, e.g. "THE LEAK", "WHY IT MATTERS", "THE FIX". */
  chapter: S(18).optional(),
  /** Phase 2: optional second move on the card (stamp or chips), landing on the second sentence. */
  then: ThenSchema.optional(),
  /** Phase 3: this beat is one of the things the corner counter counts (needs the draft's `counter`). */
  count: z.boolean().optional(),
}).strict();
export type Beat = z.infer<typeof BeatSchema>;

/**
 * Phase 3 (7 Dec): the corner counter, e.g. "MISTAKES 2" or "TIPS LEFT 1". The writer gives only the label and the
 * direction and marks the beats that count (`count: true`); code works out every number from those marks, so the
 * counter never claims anything the video doesn't show. "up": 1, 2, 3 … "left": how many are still to come after
 * this one, "LAST ONE" on the last. List videos get one automatically from their pick cards (E12).
 */
export const CounterSchema = z.object({ label: S(14), mode: z.enum(["up", "left"]) }).strict();
export type Counter = z.infer<typeof CounterSchema>;

export const ExplainerDraftSchema = z.object({
  topic: S(80),
  /** Plain search phrase; must appear in the first beat's words and the first line of every post. */
  keyword: S(40),
  beats: z.array(BeatSchema).min(3).max(14),
  posts: z.object({ tiktok: S(500), instagram: S(800), x: S(280) }).strict(),
  counter: CounterSchema.optional(),
}).strict();
export type ExplainerDraft = z.infer<typeof ExplainerDraftSchema>;

/** A beat after the voice exists: t0/t1 in seconds, w0/w1 = its word range in voice.words. */
export type TimedBeat = Beat & { t0: number; t1: number; w0: number; w1: number };

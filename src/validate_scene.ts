/**
 * validate_scene.ts — hard checks H4–H12 on a worker's scene JSON, BEFORE rendering.
 *
 * Why before rendering: a render costs ~5–10 CI minutes; a scene check costs milliseconds.
 * H1–H3 (spec, duration, loudness) need the MP4 and live in check_render.py.
 *
 *   H0  schema + timeline consistency (zod)       H8   music licence on file
 *   H4  every text/caption box inside SAFE_ZONE   H9   no banned / unverifiable claims
 *   H5  every voice line has a matching caption   H10  keyword in spoken hook, early on-screen text, post captions
 *   H6  hook on screen by frame 3, ≤7 / ≤10 words H11  clean source: Remotion + own/licensed assets only
 *   H7  brand lock + type scale + ≤2 lines        H12  no URLs in post text (X charges $0.20 per link post)
 *
 * Warnings (W*) never fail the scene; they are fed to the LLM judge and the human gate.
 *
 * CLI:
 *   npx tsx src/validate_scene.ts scene.json --facts knowledge/facts.md --licenses assets/music/LICENSES.md [--json]
 * Exit: 0 = pass, 1 = a hard check failed, 2 = could not run (bad args / unreadable files).
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND } from "./brand.ts";
import { FPS, HEIGHT, HOOK_TEMPLATES, SAFE_ZONE, SceneSchema, WIDTH, type Scene } from "./scene.schema.ts";

export type CheckResult = { id: string; pass: boolean; details: string[] };
export type Warning = { id: string; detail: string };
export type Report = {
  pass: boolean;
  sceneId: string | null;
  checks: CheckResult[];
  warnings: Warning[];
  /** Things a human or the poster must do (e.g. turn on the TikTok AI label). */
  actions: string[];
};

export type Facts = {
  allowedNumbers: Set<string>;
  clients: string[];
  bannedPhrases: string[];
};

/** Always banned, even if facts.md forgets them (playbook §0 truth rule). */
export const DEFAULT_BANNED = [
  "production-ready",
  "production ready",
  "100% secure",
  "fully secure",
  "bank-grade security",
  "#1",
  "number one",
  "guaranteed",
  "unhackable",
  "bug-free",
  "enterprise-grade",
];

// ---------- parsing helpers ----------

/** Parse knowledge/facts.md: "## Allowed numbers", "## Clients", "## Banned phrases" bullet lists. */
export function parseFacts(md: string): Facts {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      current = h[1].trim().toLowerCase();
      sections.set(current, []);
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item && current) {
      // Everything after " (" or " — " is a note for humans, not part of the value.
      const value = item[1].split(/\s+\(|\s+—\s+|\s+--\s+/)[0].trim();
      if (value && !/^\(?none/i.test(value)) sections.get(current)!.push(value);
    }
  }
  const get = (k: string) => sections.get(k) ?? [];
  return {
    allowedNumbers: new Set(get("allowed numbers").map(normNumber)),
    clients: get("clients"),
    bannedPhrases: get("banned phrases").map((p) => p.toLowerCase()),
  };
}

/**
 * Parse assets/music/LICENSES.md. Expected markdown table:
 * | file | source | license | commercial (tiktok/ig/x) | date |
 * Returns file → row, only for rows with "yes" in the commercial column.
 */
export function parseLicenses(md: string): Map<string, { license: string; commercial: boolean }> {
  const out = new Map<string, { license: string; commercial: boolean }>();
  for (const line of md.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 4 || /^-+$/.test(cells[0].replace(/:/g, "")) || cells[0].toLowerCase() === "file") continue;
    const [file, , license, commercial] = cells;
    out.set(file.replace(/`/g, ""), { license, commercial: /^yes\b/i.test(commercial) });
  }
  return out;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
export function normNumber(n: string): string {
  return n.toLowerCase().replace(/,/g, "").replace(/\s+/g, "");
}
/** Numbers as claims: 500, 1,200, 3.5, 99%, 10x, 2k. */
export const NUMBER_RE = /(?<![\p{L}\d])(\d[\d,]*(?:\.\d+)?)(\s?(?:%|x|k|m))?(?![\p{L}\d])/giu;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|io|dev|app|ai|co|net|org|ng|xyz|me|vercel\.app)\b/i;
const TESTIMONIAL_RE = /["“][^"”]{8,}["”]\s*[—–-]\s*\p{Lu}/u;
const CLIENT_CLAIM_RE = /\b(?:my|our)\s+clients?\b|\bclients?\s+(?:like|such as|include)\b|\btrusted by\b|\bused by\b|\bcustomers?\s+(?:love|say)\b/i;
const PLATFORM_DOWNLOAD_RE = /(tiktok|snaptik|ssstik|savefrom|igram|reels?[-_]?download|instagram[-_]?download|twitter[-_]?video)/i;

/** Every human-readable string in the scene, labelled with where it came from. */
function allTexts(s: Scene): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  s.hook.variants.forEach((v, i) => out.push({ where: `hook.variants[${i}]`, text: v }));
  out.push({ where: "hook.spoken", text: s.hook.spoken });
  out.push({ where: "cta", text: s.cta });
  s.segments.forEach((seg, i) => seg.texts.forEach((t, j) => out.push({ where: `segments[${i}].texts[${j}]`, text: t.content })));
  s.voice.forEach((v) => out.push({ where: `voice[${v.id}]`, text: v.text }));
  s.captions.forEach((c, i) => out.push({ where: `captions[${i}]`, text: c.text }));
  (Object.keys(s.posts) as (keyof Scene["posts"])[]).forEach((p) => out.push({ where: `posts.${p}`, text: s.posts[p] }));
  return out;
}

// ---------- the checks ----------

function h4SafeZone(s: Scene): CheckResult {
  const minX = SAFE_ZONE.left;
  const maxX = WIDTH - SAFE_ZONE.right;
  const minY = SAFE_ZONE.top;
  const maxY = HEIGHT - SAFE_ZONE.bottom;
  const details: string[] = [];
  const test = (where: string, label: string, b: { x: number; y: number; w: number; h: number }) => {
    if (b.x < minX || b.y < minY || b.x + b.w > maxX || b.y + b.h > maxY) {
      details.push(
        `${where} "${label}" box x${b.x}–${b.x + b.w}, y${b.y}–${b.y + b.h} is outside x${minX}–${maxX}, y${minY}–${maxY}`,
      );
    }
  };
  s.segments.forEach((seg, i) => seg.texts.forEach((t, j) => test(`segments[${i}].texts[${j}]`, t.content, t.box)));
  s.captions.forEach((c, i) => test(`captions[${i}]`, c.text, c.box));
  return { id: "H4", pass: details.length === 0, details };
}

function h5Captions(s: Scene): CheckResult {
  const details: string[] = [];
  const TOL = 3; // frames
  const voiceIds = new Set(s.voice.map((v) => v.id));
  for (const v of s.voice) {
    const caps = s.captions.filter((c) => c.voiceId === v.id);
    if (caps.length === 0) {
      details.push(`voice[${v.id}] "${v.text}" has no caption (sound-off viewers miss it)`);
      continue;
    }
    const joined = norm(caps.map((c) => c.text).join(" "));
    if (joined !== norm(v.text)) details.push(`voice[${v.id}] caption text "${joined}" ≠ spoken "${norm(v.text)}"`);
    const first = Math.min(...caps.map((c) => c.from));
    const last = Math.max(...caps.map((c) => c.to));
    if (first > v.from + TOL || last < v.to - TOL)
      details.push(`voice[${v.id}] captions cover frames ${first}–${last} but speech is ${v.from}–${v.to}`);
  }
  s.captions.forEach((c, i) => {
    if (!voiceIds.has(c.voiceId)) details.push(`captions[${i}] points to unknown voiceId "${c.voiceId}"`);
  });
  return { id: "H5", pass: details.length === 0, details };
}

function h6Hook(s: Scene): CheckResult {
  const details: string[] = [];
  const first = s.segments[0];
  if (!(HOOK_TEMPLATES as readonly string[]).includes(first.template))
    details.push(`first segment is ${first.template}; the hook must be ${HOOK_TEMPLATES.join(" or ")}`);
  const chosen = s.hook.variants[s.hook.chosen];
  const onScreen = first.texts.find((t) => norm(t.content) === norm(chosen));
  if (!onScreen) details.push(`chosen hook "${chosen}" is not a text block in the first segment`);
  else if (onScreen.from > 3) details.push(`hook appears at frame ${onScreen.from}; it must be on screen by frame 3`);
  s.hook.variants.forEach((v, i) => {
    if (words(v).length > 7) details.push(`hook.variants[${i}] has ${words(v).length} words (max 7 on screen)`);
  });
  if (words(s.hook.spoken).length > 10) details.push(`hook.spoken has ${words(s.hook.spoken).length} words (max 10)`);
  if (new Set(s.hook.variants.map(norm)).size < 3) details.push("the 3 hook variants must be different");
  return { id: "H6", pass: details.length === 0, details };
}

function h7Brand(s: Scene): CheckResult {
  // Colour/font keys are already enforced by the schema enums; this adds the type scale and line limits.
  const details: string[] = [];
  s.segments.forEach((seg, i) =>
    seg.texts.forEach((t, j) => {
      const min = t.role === "key" ? BRAND.type.keyMin : BRAND.type.bodyMin;
      if (t.fontSize < min) details.push(`segments[${i}].texts[${j}] ${t.role} text is ${t.fontSize}px (min ${min}px)`);
      const lines = t.content.split("\n").length;
      if (lines > 2) details.push(`segments[${i}].texts[${j}] has ${lines} lines (max 2)`);
      if (words(t.content).length > 7 && seg.template !== "ARollCaptioned")
        details.push(`segments[${i}].texts[${j}] has ${words(t.content).length} words (max 7 per card)`);
    }),
  );
  return { id: "H7", pass: details.length === 0, details };
}

function h8Music(s: Scene, licenses: Map<string, { license: string; commercial: boolean }> | null): CheckResult {
  if (!s.music) return { id: "H8", pass: true, details: ["no music"] };
  if (!licenses) return { id: "H8", pass: false, details: ["scene has music but no LICENSES.md was given (--licenses)"] };
  const row = licenses.get(s.music.file) ?? licenses.get(basename(s.music.file));
  if (!row) return { id: "H8", pass: false, details: [`${s.music.file} has no row in LICENSES.md`] };
  if (!row.commercial)
    return { id: "H8", pass: false, details: [`${s.music.file} licence "${row.license}" is not marked commercial for TikTok/IG/X`] };
  return { id: "H8", pass: true, details: [`${s.music.file}: ${row.license}`] };
}

function h9Claims(s: Scene, facts: Facts): CheckResult {
  const details: string[] = [];
  const banned = [...new Set([...DEFAULT_BANNED, ...facts.bannedPhrases])];
  for (const { where, text } of allTexts(s)) {
    const lower = text.toLowerCase();
    for (const p of banned) if (lower.includes(p)) details.push(`${where}: banned phrase "${p}"`);
    for (const m of text.matchAll(NUMBER_RE)) {
      const token = normNumber(m[0]);
      const bare = normNumber(m[1]);
      if (!facts.allowedNumbers.has(token) && !facts.allowedNumbers.has(bare))
        details.push(`${where}: number "${m[0].trim()}" is not in facts.md "Allowed numbers"`);
    }
    if (TESTIMONIAL_RE.test(text)) details.push(`${where}: looks like a quoted testimonial ("…" — Name); not allowed`);
    if (CLIENT_CLAIM_RE.test(text)) {
      const named = facts.clients.some((c) => lower.includes(c.toLowerCase()));
      if (!named) details.push(`${where}: client/user claim without a client listed in facts.md "Clients"`);
    }
  }
  return { id: "H9", pass: details.length === 0, details };
}

function h10Keyword(s: Scene): CheckResult {
  const details: string[] = [];
  const kw = norm(s.keyword);
  if (!norm(s.hook.spoken).includes(kw)) details.push(`spoken hook does not contain keyword "${s.keyword}"`);
  const early = s.segments.flatMap((seg) => seg.texts).filter((t) => t.from < 3 * FPS);
  if (!early.some((t) => norm(t.content).includes(kw)))
    details.push(`no on-screen text in the first 3 s contains keyword "${s.keyword}"`);
  (Object.keys(s.posts) as (keyof Scene["posts"])[]).forEach((p) => {
    const firstLine = s.posts[p].split(/\r?\n/)[0];
    if (!norm(firstLine).includes(kw)) details.push(`posts.${p} first line does not contain keyword "${s.keyword}"`);
  });
  return { id: "H10", pass: details.length === 0, details };
}

function h11Source(s: Scene): CheckResult {
  const details: string[] = [];
  s.segments.forEach((seg, i) => {
    for (const [key, asset] of [["asset", seg.asset], ["assetAfter", seg.assetAfter]] as const)
      if (asset && PLATFORM_DOWNLOAD_RE.test(asset.path))
        details.push(`segments[${i}].${key} ${asset.path} looks like a platform download (watermark/originality risk)`);
  });
  if (s.music && PLATFORM_DOWNLOAD_RE.test(s.music.file)) details.push(`music ${s.music.file} looks like a platform download`);
  s.voice.forEach((v) => {
    if (v.audio && PLATFORM_DOWNLOAD_RE.test(v.audio)) details.push(`voice[${v.id}].audio ${v.audio} looks like a platform download`);
  });
  return { id: "H11", pass: details.length === 0, details };
}

function h12NoLinks(s: Scene): CheckResult {
  const details: string[] = [];
  (Object.keys(s.posts) as (keyof Scene["posts"])[]).forEach((p) => {
    const m = URL_RE.exec(s.posts[p]);
    if (m) details.push(`posts.${p} contains a link "${m[0]}" (links go in the bio; X bills $0.20 per link post)`);
  });
  return { id: "H12", pass: details.length === 0, details };
}

function warnings(s: Scene): Warning[] {
  const out: Warning[] = [];
  s.segments.forEach((seg, i) => {
    const limit = seg.template === "ARollCaptioned" ? 4 * FPS : 3 * FPS;
    if (seg.durationInFrames > limit)
      out.push({
        id: "W1",
        detail: `segments[${i}] ${seg.template} holds ${(seg.durationInFrames / FPS).toFixed(1)}s with no cut (aim ≤ ${limit / FPS}s)`,
      });
    seg.texts.forEach((t, j) => {
      const need = Math.max(1.2, 0.3 * words(t.content).length + 0.5) * FPS;
      if (t.durationInFrames < need)
        out.push({
          id: "W2",
          detail: `segments[${i}].texts[${j}] "${t.content}" is on screen ${(t.durationInFrames / FPS).toFixed(2)}s; needs ~${(need / FPS).toFixed(2)}s to read`,
        });
    });
  });
  const seconds = s.durationInFrames / FPS;
  if (seconds > 90) out.push({ id: "W3", detail: `${seconds.toFixed(0)}s is over the 90 s Reels sweet spot` });
  if (s.music && s.music.gainDb > -14 && s.voice.length > 0)
    out.push({ id: "W4", detail: `music gain ${s.music.gainDb} dB may fight the voice (house rule ~-20 dB under voice)` });
  return out;
}

// ---------- entry points ----------

export function validateScene(
  input: unknown,
  opts: { facts: Facts; licenses: Map<string, { license: string; commercial: boolean }> | null },
): Report {
  const parsed = SceneSchema.safeParse(input);
  if (!parsed.success) {
    return {
      pass: false,
      sceneId: typeof (input as { id?: unknown })?.id === "string" ? (input as { id: string }).id : null,
      checks: [
        {
          id: "H0",
          pass: false,
          details: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
        },
      ],
      warnings: [],
      actions: [],
    };
  }
  const s = parsed.data;
  const checks = [
    { id: "H0", pass: true, details: ["schema + timeline ok"] },
    h4SafeZone(s),
    h5Captions(s),
    h6Hook(s),
    h7Brand(s),
    h8Music(s, opts.licenses),
    h9Claims(s, opts.facts),
    h10Keyword(s),
    h11Source(s),
    h12NoLinks(s),
  ];
  const actions: string[] = [];
  if (s.aiVoice) actions.push("TikTok: turn on the 'AI-generated content' label (TTS voice)");
  return { pass: checks.every((c) => c.pass), sceneId: s.id, checks, warnings: warnings(s), actions };
}

function main(argv: string[]): number {
  const args = argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const json = args.includes("--json");
  const scenePath = args.find((a, i) => !a.startsWith("--") && !["--facts", "--licenses"].includes(args[i - 1]));
  const factsPath = flag("--facts");
  if (!scenePath || !factsPath) {
    console.error("usage: validate_scene.ts <scene.json> --facts <facts.md> [--licenses <LICENSES.md>] [--json]");
    return 2;
  }
  let input: unknown, facts: Facts, licenses: ReturnType<typeof parseLicenses> | null = null;
  try {
    input = JSON.parse(readFileSync(scenePath, "utf8"));
    facts = parseFacts(readFileSync(factsPath, "utf8"));
    const lic = flag("--licenses");
    if (lic) licenses = parseLicenses(readFileSync(lic, "utf8"));
  } catch (e) {
    console.error(`could not read inputs: ${(e as Error).message}`);
    return 2;
  }
  const report = validateScene(input, { facts, licenses });
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    for (const c of report.checks) {
      console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.id}`);
      if (!c.pass) c.details.forEach((d) => console.log(`        - ${d}`));
    }
    report.warnings.forEach((w) => console.log(`WARN  ${w.id}  ${w.detail}`));
    report.actions.forEach((a) => console.log(`TODO  ${a}`));
    console.log(report.pass ? "ALL PASS" : "FAILED");
  }
  return report.pass ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv));
}

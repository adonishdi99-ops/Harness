/**
 * kobi.ts — one Kobi Explains video, start to finish, with no human in the loop until review:
 *
 *   topic (evergreen list or trending scout) → worker writes the draft → checks E1–E5 → errors back
 *   to the worker (retries) → judge scores it (one rewrite if weak) → voice (1 Gemini request) →
 *   beat timing + E6 → render + H1–H3 → runs/<id>/ with status "awaiting-review".
 *
 * Nothing is posted from here. Adonis's "post" decision comes first (review step).
 */
import { LOOKS, lookForRun } from "../brand.ts";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { LENGTHS, type ExplainerDraft, type VideoLength } from "../explainer.schema.ts";
import { NUMBER_RE, normNumber, parseFacts, type CheckResult, type Facts } from "../validate_scene.ts";
import { checkDraft, checkTiming, explainerScript, previewVoice, timeBeats, type ExplainerScene } from "./explainer.ts";
import { AllProvidersFailedError, extractJson, fitBySource, LlmBudgetError, LlmClient, type ChatMessage, type HarnessConfig } from "./llm.ts";
import { renderScene } from "./render.ts";
import { videoLink } from "./idle.ts";
import { Store } from "./store.ts";
import { fetchSourceText, lengthOf, Topics, type Topic } from "./topics.ts";
import { seriesMembers } from "./series.ts";
import { makeVoice, type VoiceData } from "./voice.ts";
import { notify, sendVideo, messageId, type WaConfig } from "./whatsapp.ts";
import { extractCommands, factCheck, runCommandLab, type FactCheck, type LabResult } from "./factcheck.ts";

export type KobiConfig = { trendingEvery: number; minAccuracy?: number; requireSource?: boolean };

// ---------------------------------------------------------------- render (shared with `cli explainer`)

export type BuiltVideo = { voice: VoiceData; scene: ExplainerScene; checks: CheckResult[]; warnings: string[]; pass: boolean; files: string[] };

/** Draft → voice → timing → (render). `preview` = silent fake voice, layout only. */
export async function buildExplainer(opts: {
  root: string; draft: ExplainerDraft; out: string; id: string; preview?: boolean; render?: boolean; look?: string;
  env?: Record<string, string | undefined>; fetchImpl?: typeof fetch;
  /** Reuse a recording whose words match this script exactly (no new Gemini request). */
  reuse?: { voice: VoiceData; wavPath: string };
  part?: { n: number; of: number }; countdown?: boolean; length?: import("../explainer.schema.ts").VideoLength;
}): Promise<BuiltVideo> {
  const { root, draft, out } = opts, script = explainerScript(draft);
  mkdirSync(join(root, out), { recursive: true });
  writeFileSync(join(root, out, "script.txt"), script + "\n");
  let voice: VoiceData;
  if (opts.reuse) {
    if (opts.reuse.voice.text.trim() !== script.trim()) throw new Error("reuse: the recording's words don't match this script");
    voice = opts.reuse.voice;
    copyFileSync(opts.reuse.wavPath, join(root, out, "voice.wav"));
    writeFileSync(join(root, out, "voice.json"), JSON.stringify(voice));
  } else if (opts.preview) {
    const p = previewVoice(script);
    voice = p.voice;
    writeFileSync(join(root, out, "voice.wav"), p.wav);
  } else {
    const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
    const t = Date.now();
    voice = await makeVoice({ root, text: script, outDir: out, cfg: cfg.voice, env: opts.env, fetchImpl: opts.fetchImpl });
    if (process.env.GITHUB_ACTIONS) console.error(`[voice] ${voice.provider}, ${voice.duration.toFixed(1)} s of audio (${Math.round((Date.now() - t) / 1000)} s)`);
  }
  const beats = timeBeats(draft, voice), timing = checkTiming(beats, voice, opts.length ? LENGTHS[opts.length].seconds : undefined);
  mkdirSync(join(root, "public/_voice"), { recursive: true });
  copyFileSync(join(root, out, "voice.wav"), join(root, "public/_voice/explainer.wav"));
  const scene: ExplainerScene = { version: 1, id: opts.id, topic: draft.topic, look: opts.look, audio: "_voice/explainer.wav", voice,
    outro: JSON.parse(readFileSync(join(root, "assets/voice/outro.json"), "utf8")), beats,
    ...(opts.part ? { part: { n: opts.part.n, of: opts.part.of } } : {}), ...(opts.countdown ? { countdown: true } : {}),
    ...(draft.counter ? { counter: draft.counter } : {}) };
  writeFileSync(join(root, out, "scene.json"), JSON.stringify(scene));
  const checks: CheckResult[] = [...voice.checks.map((c) => ({ id: c.id, pass: c.pass, details: c.pass ? [] : [c.detail] })), timing.check];
  let files: string[] = [];
  if (checks.every((c) => c.pass) && opts.render) {
    const t = Date.now();
    if (process.env.GITHUB_ACTIONS) console.error(`[render] ${opts.id} starting`);
    const r = await renderScene({ root, scenePath: join(out, "scene.json"), outDir: out, minSeconds: 0, maxSeconds: 600,
      chrome: process.env.CHROME || undefined, composition: "Explainer" });
    checks.push(...r.check.checks.map((c) => ({ id: c.id, pass: c.pass, details: c.pass ? [] : [c.detail] })));
    files = [r.video, r.preview, r.thumbnail];
    if (process.env.GITHUB_ACTIONS) console.error(`[render] done (${Math.round((Date.now() - t) / 1000)} s)`);
  }
  return { voice, scene, checks, warnings: timing.warnings, pass: checks.every((c) => c.pass), files };
}

// ---------------------------------------------------------------- worker + judge

/** For sourced topics (trending and evergreen), numbers that appear in the source pages count as allowed facts. */
export function factsFor(base: Facts, topic: Topic): Facts {
  if (!topic.source) return base;
  const allowed = new Set(base.allowedNumbers);
  for (const m of topic.source.text.matchAll(NUMBER_RE)) { allowed.add(normNumber(m[0])); allowed.add(normNumber(m[1])); }
  return { ...base, allowedNumbers: allowed };
}

/** Topics a ready-made demo shows exactly. Told to the writer AND the judge: vid_0099 was about grey text and still used
 *  a settings card, because the demo was one line in a long list of cards. */
const DEMO_FOR: [RegExp, string][] = [
  [/\bcontrast\b|gr[ea]y text|faint text/i, "contrast"], [/tap target|touch target|small buttons?/i, "tap-target"],
  [/loading state|double[- ](click|submit)|spinner/i, "loading"], [/error messages?|stack trace/i, "error-message"],
];
export const demoFor = (t: Pick<Topic, "title" | "angle">) => DEMO_FOR.find(([re]) => re.test(`${t.title} ${t.angle}`))?.[1];

export function topicBrief(t: Topic): string {
  const lines = [`TOPIC: ${t.title}`, `ANGLE: ${t.angle}`, `KIND: ${t.kind}${t.pillar ? ` (pillar: ${t.pillar})` : ""}`];
  const demo = demoFor(t);
  if (demo) lines.push(`SHOW IT: this topic has its own picture. Use one {"kind":"demo","what":"${demo}"} card for the problem and the fix.`);
  if (t.length) lines.push(`LENGTH: the ${t.length === "long" ? "~1 minute" : "SHORT 30–45 second"} video of the day: ${LENGTHS[t.length].say}.`);
  if (t.format === "list") lines.push(
    `FORMAT: "save this" list. Use 3–5 "pick" cards, one per tool or step, in the order you talk about them. Every pick's ` +
    `"name" must be written exactly as a source page names it (checked by code). Only tag "free"/"open source"/"built in"/"paid" when a source says so.`);
  if (t.format === "countdown") lines.push(
    `FORMAT: COUNTDOWN list ("wait till the end"). 3–5 "pick" cards counted DOWN: the cards show 5, 4, 3… automatically. ` +
    `Order them from good to BEST: the last pick must honestly be the most useful or most surprising one, because the hook ` +
    `promises it ("the last one is the one most people miss"); a judge checks the payoff. Say "Five.", "Four.", … and for ` +
    `the last: "And the last one:" (never "number one"). Pick names exactly as a source writes them (checked by code).`);
  if (t.part) {
    const { n, of } = t.part;
    lines.push(n < of
      ? `FORMAT: PART ${n} OF ${of} (a "PART ${n} OF ${of}" badge is drawn for you). Cover the problem, why it matters and the first ` +
        `half; it must be worth watching on its own. End with a "follow" cta card (text like "Part ${n + 1}: the fix. Follow!") and a ` +
        `last spoken line that says what part ${n + 1} shows ("In part ${n + 1}, I'll show you …"). Never a fake cliffhanger: ` +
        `Part ${n + 1} must deliver exactly that. Captions: add "(Part ${n})" at the end of the first line.`
      : `FORMAT: PART ${n} OF ${of}, the payoff. Open with a ONE-line recap that connects to part ${n - 1} ("In part ${n - 1}, we saw …; ` +
        `here's the fix."), then deliver what part ${n - 1} promised. Don't repeat part ${n - 1}. Normal cta (comment, save or share). ` +
        `Captions: add "(Part ${n})" at the end of the first line.`);
    if (t.part.previous?.length) lines.push(`PART ${n - 1} SAID (already made; continue from it, don't repeat it):\n${t.part.previous.map((s) => `- ${s}`).join("\n")}`);
  }
  if (t.source) {
    lines.push(`The ANGLE says what to cover, it is NOT a source: if the page below doesn't back a detail in it, leave that detail out.`);
    const many = (t.sources?.length ?? 1) > 1;
    lines.push(
      many ? `SOURCES (${t.sources!.length} official pages, each marked "=== SOURCE n: url ==="):\n${t.sources!.map((x) => `- ${x.url}`).join("\n")}`
        : `SOURCE (${t.source.site}): ${t.source.title} — ${t.source.url}`,
      `Use ONLY facts from this source text for anything about the topic; if it doesn't say it, don't claim it:\n"""${t.source.text}"""`,
    );
  }
  return lines.join("\n");
}

export type WriteAttempt = { n: number; provider: string; model: string; errors: string[] };

export async function writeExplainer(opts: {
  llm: LlmClient; store: Store; system: string; topic: Topic; facts: Facts; factsMd: string; example: unknown;
  maxAttempts: number; feedback?: string;
  /** Waiting before the one retry after a temporary overload (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
  /** Rewrite mode: the version the reviewers just read. Without it (until 22 Dec) every "rewrite" was a brand-new script:
   *  it lost what was already good and brought new mistakes (47 of the first 97 runs failed, half of them here). */
  previous?: ExplainerDraft;
  /** Edit mode: revise this exact draft as Adonis's note says, keep everything else. */
  edit?: { draft: ExplainerDraft; note: string };
}): Promise<{ draft: ExplainerDraft; provider: string; model: string; attempts: WriteAttempt[] }> {
  const exampleBlock = `EXAMPLE DRAFT (a different topic; copy the shape and the quality, not the words or the topic):\n${JSON.stringify(opts.example)}`;
  const messages: ChatMessage[] = [
    { role: "system", content: opts.system },
    { role: "user", content: [
      topicBrief(opts.topic),
      `FACTS (the only numbers and claims allowed besides the source):\n${opts.factsMd.trim()}`,
      opts.store.readText("knowledge/hashtags.md").trim() ? `HASHTAGS (rules + lists, checked by code as E8):\n${opts.store.readText("knowledge/hashtags.md").trim()}` : "",
      opts.store.recentLessons() ? `LESSONS FROM ADONIS'S PAST REVIEWS (follow these):\n${opts.store.recentLessons()}` : "",
      opts.store.topMistakes() ? `MOST COMMON AUTOMATIC REJECTIONS SO FAR (avoid these):\n${opts.store.topMistakes()}` : "",
      // not on a rewrite: that one already gets its own script's feedback, and its "no" is in this list by now
      !opts.feedback && opts.store.topRejections() ? `WHY REVIEWERS TURNED DOWN RECENT SCRIPTS (other topics; don't repeat these, never reuse their facts):\n${opts.store.topRejections()}` : "",
      opts.feedback ? `EDITOR FEEDBACK ON YOUR LAST VERSION (fix all of it):\n${opts.feedback}` : "",
      opts.edit
        ? `CURRENT DRAFT (Adonis reviewed this video):\n${JSON.stringify(opts.edit.draft, null, 2)}\n\nADONIS'S EDIT NOTE (in his own words; do exactly what it asks, and change NOTHING else: keep every other beat's words, cards and order identical):\n${opts.edit.note}`
        : opts.previous
          ? `YOUR LAST VERSION (the one the feedback is about):\n${JSON.stringify(opts.previous)}\n\nRevise THIS draft: fix every point of the feedback, keep the beats, lines and cards nobody complained about, and don't add new claims.`
          : exampleBlock,
      opts.edit ? `Return the full revised draft JSON now.` : `Return the draft JSON for this topic now.`,
    ].filter(Boolean).join("\n\n") },
  ];
  const attempts: WriteAttempt[] = [];
  for (let n = 1; n <= opts.maxAttempts; n++) {
    // fit: Groq's free tier takes ~8k prompt tokens. There, a retry drops the example draft (the model's own draft
    // shows the shape) and older rejected drafts (only the latest + its errors matter), then cuts the source to fit.
    // maxTokens 8192: Gemini's thinking counts against it, and 4000 cut every draft off (vid_0016); small free
    // tiers cap it lower in config (maxOutputTokens)
    const ask = () => opts.llm.complete({ role: "worker", messages, temperature: n === 1 ? 0.8 : 0.4, maxTokens: 8192,
      fit: fitBySource(messages, opts.topic.source?.text, { drop: n > 1 ? [exampleBlock, ...messages.slice(2, -2).map((m) => m.content)] : [] }) });
    let c;
    try { c = await ask(); }
    catch (e) {
      // 30 Nov: Gemini "high demand" 503 + timeout while the others refused → the whole video failed. A temporary
      // overload passes: wait once and ask again before giving up.
      if (!(e instanceof AllProvidersFailedError) || !/\b(503|429)\b|timeout|high demand|overloaded/i.test(e.message)) throw e;
      console.warn("writer: every model busy or overloaded; waiting 90 s, then one more try");
      await (opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))))(90_000);
      c = await ask();
    }
    let errors: string[];
    let draft: ExplainerDraft | undefined;
    try {
      const r = checkDraft(extractJson(c.text), { facts: opts.facts, root: opts.store.root, topic: opts.topic });
      draft = r.draft;
      errors = r.checks.filter((x) => !x.pass).flatMap((x) => x.details.map((d) => `${x.id}: ${d}`));
    } catch (e) {
      errors = [`json: ${(e as Error).message}`];
    }
    attempts.push({ n, provider: c.provider, model: c.model, errors });
    if (!errors.length && draft) return { draft, provider: c.provider, model: c.model, attempts };
    opts.store.recordMistakes(errors);
    messages.push({ role: "assistant", content: c.text });
    messages.push({ role: "user", content: `That draft was rejected by the automatic checks. Fix every problem below and return the FULL corrected JSON only.\n${errors.slice(0, 15).map((e, i) => `${i + 1}. ${e}`).join("\n")}` });
  }
  throw new Error(`worker failed after ${attempts.length} attempts; last errors: ${attempts.at(-1)?.errors.slice(0, 5).join(" | ")}`);
}

const Score = z.number().min(1).max(5);
const VerdictSchema = z.object({
  // save: would a viewer save this to come back to? (the 2026-11-28 overhaul: practical, save-worthy videos)
  scores: z.object({ hook: Score, clarity: Score, accuracy: Score, voice: Score, visuals: Score, cta: Score, save: Score }),
  issues: z.array(z.string()).default([]),
});
export type ExplainerJudge =
  | { status: "scored"; pass: boolean; average: number; scores: z.infer<typeof VerdictSchema>["scores"]; issues: string[]; provider: string; model: string }
  | { status: "unavailable"; reason: string };

export async function judgeExplainer(opts: { llm: LlmClient; system: string; topic: Topic; draft: ExplainerDraft; avoidProvider: string; minAverage: number; minEach: number; minAccuracy?: number }): Promise<ExplainerJudge> {
  const user = `${topicBrief(opts.topic)}\n\nDRAFT:\n${JSON.stringify(opts.draft, null, 2)}\n\nReturn the JSON verdict.`;
  for (let i = 0; i < 2; i++) {
    let c;
    try {
      // roomToThink 4096 (3 Dec, vid_0029/vid_0031: every NVIDIA/OpenRouter judge answered nothing at 1200): the
      // verdict is short JSON, the rest is room for thinking models to finish. Groq's small window keeps 1200.
      c = await opts.llm.complete({ role: "judge", avoid: [opts.avoidProvider], temperature: 0.2, maxTokens: 1200, roomToThink: 4096,
        messages: [{ role: "system", content: opts.system }, { role: "user", content: user }] });
    } catch (e) {
      if (e instanceof AllProvidersFailedError || e instanceof LlmBudgetError) return { status: "unavailable", reason: e.message };
      throw e;
    }
    try {
      const v = VerdictSchema.parse(extractJson(c.text)), vals = Object.values(v.scores);
      const average = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
      // wrong tech advice is worse than a weak hook: accuracy has its own, higher bar
      const pass = average >= opts.minAverage && Math.min(...vals) >= opts.minEach && v.scores.accuracy >= (opts.minAccuracy ?? opts.minEach);
      return { status: "scored", pass, average, scores: v.scores, issues: v.issues, provider: c.provider, model: c.model };
    } catch { /* one more try */ }
  }
  return { status: "unavailable", reason: "judge returned malformed verdicts twice" };
}

// ---------------------------------------------------------------- hooks

export type HookPick = { options: string[]; picked: number; why: string; provider: string };
const HookOption = z.object({ say: z.string(), card: z.unknown(), keys: z.array(z.string()).default([]) });
const HookSet = z.object({ hooks: z.array(z.unknown()).min(1) });
const HookVote = z.object({ best: z.number().int(), why: z.string().default("") });
/**
 * 22 Dec: viewers left after 7–17 s, so the opening gets its own round. A model writes 3 other versions of beat 1, code drops
 * the ones that break a rule (same checks as any draft), and a different model picks the best, the writer's own included.
 * It runs BEFORE the judge and the fact-check, so the winner is held to the same bar. Two calls; any problem = keep the
 * original: a better hook is a bonus, never a reason to lose the video.
 */
export async function pickHook(opts: { llm: LlmClient; store: Store; topic: Topic; draft: ExplainerDraft; facts: Facts; writer: string }): Promise<{ draft: ExplainerDraft; pick?: HookPick }> {
  const { llm, store, topic, draft } = opts, brief = topicBrief(topic);
  try {
    const ask = [{ role: "system" as const, content: store.readText("prompts/explainer-hooks.md") },
      { role: "user" as const, content: `${brief}\n\nKEYWORD: ${draft.keyword}\n\nSCRIPT (beat 1 is the one to beat):\n${JSON.stringify(draft.beats)}\n\nReturn the 3 openings.` }];
    // 22 Dec (vid_0100): the first real reply was broken JSON, so the round was lost. A broken reply is asked for once
    // more, and each opening is read on its own: one bad one doesn't throw the other two away.
    const openings = async () => {
      const w = await llm.complete({ role: "worker", messages: ask, temperature: 0.9, maxTokens: 3000, roomToThink: 6000, fit: fitBySource(ask, topic.source?.text) });
      return { w, hooks: HookSet.parse(extractJson(w.text)).hooks.slice(0, 3).flatMap((h) => { const r = HookOption.safeParse(h); return r.success ? [r.data] : []; }) };
    };
    const { w, hooks } = await openings().catch((e: Error) => { console.warn(`hooks: asking again (${e.message.slice(0, 160)})`); return openings(); });
    const tried = hooks
      .map((h) => ({ ...draft, beats: [{ ...draft.beats[0], say: h.say, card: h.card, keys: h.keys }, ...draft.beats.slice(1)] }))
      .map((d) => checkDraft(d, { facts: opts.facts, root: store.root, topic }));
    const valid = tried.filter((r) => r.draft && r.checks.every((c) => c.pass)).map((r) => r.draft!);
    console.log(`hooks: ${hooks.length} readable, ${valid.length} passed the checks${tried.flatMap((r) => r.checks.filter((c) => !c.pass).map((c) => ` | ${c.id} ${c.details[0] ?? ""}`)).join("").slice(0, 500)}`);
    if (!valid.length) return { draft };
    const all = [draft, ...valid];
    const v = await llm.complete({ role: "judge", avoid: [w.provider], temperature: 0.2, maxTokens: 800, roomToThink: 4096, messages: [
      { role: "system", content: store.readText("prompts/explainer-hook-judge.md") },
      { role: "user", content: `TOPIC: ${topic.title}\n\nREST OF THE SCRIPT:\n${draft.beats.slice(1).map((b) => b.say).join(" ")}\n\nOPENINGS:\n${all.map((d, i) => `${i + 1}. ${JSON.stringify({ say: d.beats[0].say, card: d.beats[0].card })}`).join("\n")}` }] });
    const vote = HookVote.parse(extractJson(v.text)), i = vote.best - 1;
    if (!all[i]) return { draft };
    return { draft: all[i], pick: { options: all.map((d) => d.beats[0].say), picked: i, why: vote.why.slice(0, 300), provider: v.provider } };
  } catch (e) { console.warn(`hooks: keeping the writer's own (${(e as Error).message.slice(0, 160)})`); return { draft }; }
}

// ---------------------------------------------------------------- one video

export type KobiReport = {
  id: string; briefId: string; project: "kobi"; pillar: Topic["kind"]; createdAt: string;
  status: "awaiting-review" | "failed" | "approved" | "redo" | "killed" | "edited";
  topic: { id: string; title: string; kind: Topic["kind"]; pillar?: string; format?: Topic["format"]; source?: { url: string; title: string; site: string }; sources?: { url: string; site: string }[] };
  worker?: { provider: string; model: string; attempts: WriteAttempt[] };
  judge?: ExplainerJudge; rewrites: number;
  /** The openings that competed for beat 1 and which one won (0 = the writer's own). */
  hook?: HookPick;
  voice?: { provider: string; voice: string; fallbackReason?: string; duration: number; transcriptMatch: number; transcript: string };
  checks?: CheckResult[]; warnings?: string[]; files?: string[];
  failure?: string; llmCalls: number; llmLog: LlmClient["log"];
  decision?: { decision: "post" | "redo" | "kill"; reason: string; at: string };
  whatsapp?: string;
  /** Stage 2 accuracy checks: commands really run + claims checked against the source. */
  lab?: LabResult;
  factCheck?: FactCheck;
  /** Ids of the WhatsApp messages about this video: a swipe-reply to any of them means "this video". */
  whatsappMessageIds?: string[];
  /** Meta said this video's alert was not delivered (saved by the wa-delivery workflow, see wa-delivery.ts). */
  whatsappFailed?: { at: string; messageId: string; code?: number; reason: string };
  /** GitHub Actions run that produced it (its artifact holds video + voice). */
  actionsRunId?: string;
  /** Set on an edited version: the run it was made from and Adonis's note. */
  editOf?: { runId: string; note: string; voiceReused: boolean };
  /** V2.3: the colour look this video was rendered in (alternates dark/light; a restyle picks one). */
  look?: string;
  /** V2.3: a same-audio re-render of another run in a different look (no rewrite, no new voice). */
  restyleOf?: string;
  /** "long" (~1 min) or "short" (30–45 s): the day's slot decided it; edits and restyles keep it. */
  length?: import("../explainer.schema.ts").VideoLength;
  /** Two-part videos: which group and part this is (edits keep it; series.ts finds the current run of each part). */
  series?: import("./series.ts").SeriesInfo;
  /** After "post": what was queued on Buffer per platform, status, links, metrics (publish.ts). */
  publish?: import("./publish.ts").PublishState;
};

const summary = (md: string) => { const f = process.env.GITHUB_STEP_SUMMARY; if (f) appendFileSync(f, md + "\n"); };

type Ctx = {
  root: string; store: Store; topics: Topics; cfg: HarnessConfig & { kobi: KobiConfig; whatsapp?: WaConfig };
  env: Record<string, string | undefined>; fetchImpl?: typeof fetch; now: Date; render: boolean; preview?: boolean; sleep?: (ms: number) => Promise<void>;
};

function context(opts: { root: string; render: boolean; preview?: boolean; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date; sleep?: (ms: number) => Promise<void> }): Ctx {
  const store = new Store(opts.root);
  return { root: opts.root, store, topics: new Topics(opts.root), cfg: store.readJson("config/harness.json"), env: opts.env ?? process.env,
    fetchImpl: opts.fetchImpl, now: (opts.now ?? (() => new Date()))(), render: opts.render, preview: opts.preview, sleep: opts.sleep };
}

/** Draft (new or edited) → judge (one rewrite if weak) → voice (or reuse) → render → report + WhatsApp. */
async function runVideo(c: Ctx, topic: Topic, o: {
  edit?: { runId: string; draft: ExplainerDraft; note: string; voice?: { voice: VoiceData; wavPath: string } };
  /** Same draft + same recording, rendered in another look. Skips the writer and review (that exact draft
   *  already passed them in the original run) but never the deterministic checks before render. */
  restyle?: { look: string; from: KobiReport };
  /** Part of a two-part video (new run or an edit/restyle of one). */
  series?: import("./series.ts").SeriesInfo;
}): Promise<KobiReport> {
  const { store, topics, cfg, env, now } = c;
  const runUrl = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : "(local run)";
  const sent = { messageIds: [] as string[] };
  const tell = async (what: string, details: string, link = runUrl) =>
    notify(cfg.whatsapp, { token: env.WHATSAPP_TOKEN, to: env.WHATSAPP_TO }, [what, details, link], c.fetchImpl ?? fetch, sent);
  /** The preview itself, so Adonis can watch in WhatsApp and reply to it. Best-effort, like every alert. */
  const sendPreview = async (caption: string): Promise<string> => {
    if (!cfg.whatsapp || !env.WHATSAPP_TOKEN || !env.WHATSAPP_TO) return "";
    const file = store.p(`${out}/preview.mp4`);
    if (!existsSync(file)) return " · no preview file to send";
    try {
      const r = await sendVideo(cfg.whatsapp, { token: env.WHATSAPP_TOKEN, to: env.WHATSAPP_TO }, { bytes: readFileSync(file), name: `${id}.mp4` }, caption, c.fetchImpl ?? fetch);
      const mid = messageId(r); if (mid) sent.messageIds.push(mid);
      return " · preview video sent";
    } catch (e) { return ` · preview video not sent (${(e as Error).message.slice(0, 120)})`; }
  };
  const llm = new LlmClient(cfg, env, c.fetchImpl ?? fetch, c.sleep);
  const factsMd = store.readText("knowledge/facts.md"), facts = factsFor(parseFacts(factsMd), topic);
  const system = store.readText("prompts/explainer.md"), judgeSystem = store.readText("prompts/explainer-judge.md");
  const factSystem = store.readText("prompts/fact-check.md");
  const example = JSON.parse(store.readText("fixtures/explainer/api-key.draft.json"));
  const id = store.nextRunId(), out = `runs/${id}`,
    label = o.restyle ? `Restyled Kobi video (${id}, ${o.restyle.look} look of ${o.edit!.runId}, same audio)` : o.edit ? `Edited Kobi video (${id}, edit of ${o.edit.runId})` : `New Kobi video (${id})`;
  const report: KobiReport = {
    id, briefId: topic.id, project: "kobi", pillar: topic.kind, createdAt: now.toISOString(), status: "failed",
    topic: { id: topic.id, title: topic.title, kind: topic.kind, ...(topic.pillar ? { pillar: topic.pillar } : {}), ...(topic.format ? { format: topic.format } : {}),
      source: topic.source && { url: topic.source.url, title: topic.source.title, site: topic.source.site }, ...(topic.sources ? { sources: topic.sources } : {}) },
    rewrites: 0, llmCalls: 0, llmLog: [], actionsRunId: env.GITHUB_RUN_ID,
    editOf: o.edit && { runId: o.edit.runId, note: o.edit.note, voiceReused: false },
    ...(o.series ? { series: o.series } : {}), ...(topic.length ? { length: topic.length } : {}),
  };
  const save = () => { report.llmCalls = llm.calls; report.llmLog = llm.log; store.writeJson(`${out}/report.json`, report); };
  const write = (feedback?: string, previous?: ExplainerDraft) => writeExplainer({ llm, store, system, topic, facts, factsMd, example, maxAttempts: cfg.limits.workerAttempts, feedback, previous, sleep: c.sleep,
    edit: o.edit && { draft: o.edit.draft, note: o.edit.note } });
  // Free tiers limit per minute: if every judge was rate-limited, wait for the window and try once more.
  const judge = async (d: ExplainerDraft, avoid: string) => {
    const go = () => judgeExplainer({ llm, system: judgeSystem, topic, draft: d, avoidProvider: avoid, ...cfg.judge, minAccuracy: cfg.kobi.minAccuracy });
    const j = await go();
    if (j.status !== "unavailable" || !/\b429\b|rate limit/i.test(j.reason)) return j;
    console.warn("judge: rate-limited everywhere; waiting 65 s for the per-minute limit to reset");
    await (c.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))))(65_000);
    return go();
  };
  // One full review of a draft: judge (craft) + command lab + fact-check (truth).
  const review = async (d: ExplainerDraft, writer: string) => {
    const j = await judge(d, writer);
    const lab = runCommandLab(extractCommands(d));
    const fc = await factCheck({ llm, system: factSystem, topic, draft: d, lab, avoidProvider: writer });
    const judgeOk = j.status === "scored" && j.pass; // unjudged = not ok (vid_0008 shipped unjudged once)
    // Remember every "no", also the ones a rewrite fixes: until 26 Dec these reasons only reached the rewrite of the same
    // script, so the next video could make the same mistake (32 of the first 60 failures ended at one of these two).
    const no = { at: now.toISOString(), run: id, topic: topic.id };
    if (fc.status === "checked" && !fc.pass)
      store.recordRejection({ ...no, by: "fact-check", why: [...new Set(fc.problems.map((x) => (x.startsWith("WRONG") ? "wrong" : "unsupported")))], notes: fc.problems });
    if (j.status === "scored" && !j.pass)
      store.recordRejection({ ...no, by: "judge", why: Object.entries(j.scores).filter(([, v]) => v < cfg.judge.minAverage).map(([k]) => k), notes: j.issues });
    return { j, lab, fc, ok: judgeOk && fc.pass };
  };
  topics.record(topic, id, "in-progress", now);
  try {
    if (o.restyle && !o.edit?.voice) throw new Error(`restyle needs ${o.edit?.runId}'s original recording (same audio); it wasn't found in the earlier runs' artifacts`);
    let w = o.restyle ? { draft: o.edit!.draft, provider: "none", model: "restyle", attempts: [] as Awaited<ReturnType<typeof write>>["attempts"] } : await write();
    // a new script only: an edit keeps what Adonis saw, and Part 2 has to open by connecting to Part 1
    if (!o.restyle && !o.edit && (topic.part?.n ?? 1) === 1) {
      const h = await pickHook({ llm, store, topic, draft: w.draft, facts, writer: w.provider });
      w = { ...w, draft: h.draft };
      if (h.pick) report.hook = h.pick;
    }
    let r = o.restyle
      ? { j: o.restyle.from.judge ?? ({ status: "unavailable", reason: "restyle of an approved draft" } as never), lab: o.restyle.from.lab ?? { steps: [] },
          fc: o.restyle.from.factCheck ?? ({ status: "unavailable", pass: false, reason: "restyle" } as never), ok: true }
      : await review(w.draft, w.provider);
    // Up to `judgeRewrites` rewrites, each fed the latest review's problems; keep the best draft seen.
    const score = (x: typeof r) => (x.ok ? 100 : 0) + (x.fc.pass ? 10 : 0) + (x.j.status === "scored" ? x.j.average : 0);
    for (let n = 1; !o.restyle && !r.ok && n <= cfg.limits.judgeRewrites; n++) {
      report.rewrites = n;
      // fact problems first: a wrong command matters more than a weak hook
      const feedback = [...(r.fc.status === "checked" ? r.fc.problems : []), ...(r.j.status === "scored" && !r.j.pass ? r.j.issues : [])]
        .map((x) => `- ${x}`).join("\n") || "- make the hook stronger and the language more natural";
      try {
        const w2 = await write(feedback, w.draft), r2 = await review(w2.draft, w2.provider);
        if (score(r2) >= score(r)) { w = w2; r = r2; }
      } catch (e) { console.warn(`rewrite ${n} failed, keeping the best draft so far: ${(e as Error).message}`); break; }
    }
    const j = r.j;
    report.lab = r.lab; report.factCheck = r.fc;
    if (j.status === "scored") report.judge = j; // kept on failed runs too, so the scores behind a "no" can be looked at later
    // The script behind a failure is kept (22 Dec: failed scripts were thrown away, so nobody could see what went wrong)
    if (!o.restyle && !r.ok) store.writeJson(`${out}/rejected-draft.json`, w.draft);
    // Hard gates. Never weaken these to get a video out: fix the writer prompt, the source or the topic.
    // a restyle of a run made before the fact-check existed (e.g. vid_0007) has no fact-check record: the draft
    // itself is unchanged and was already reviewed, so only new drafts are held to this gate
    // No unjudged videos (Adonis, 2026-11-28): if no model could judge, the run fails instead of shipping.
    if (!o.restyle && j.status !== "scored") throw new Error(`judge unavailable (${j.reason.slice(0, 160)}); not shipping an unjudged video`);
    if (!o.restyle && r.fc.status !== "checked") throw new Error(`fact-check unavailable (${r.fc.reason}); not shipping unchecked facts`);
    if (r.fc.status === "checked" && !r.fc.pass) throw new Error(`fact-check after rewrite: ${r.fc.problems.join("; ")}`);
    if (j.status === "scored" && cfg.kobi.minAccuracy && j.scores.accuracy < cfg.kobi.minAccuracy)
      throw new Error(`judge: accuracy ${j.scores.accuracy}/5 after rewrite: ${j.issues.join("; ")}`);
    if (j.status === "scored" && !j.pass) {
      // say which bar failed: an average over the bar with one low score read as "4.29 is under the 4 bar" (vid_0019)
      const low = Object.entries(j.scores).filter(([, v]) => v < cfg.judge.minEach).map(([k, v]) => `${k} ${v}`);
      const why = j.average < cfg.judge.minAverage ? `average ${j.average}/5 is under the ${cfg.judge.minAverage} bar` : `${low.join(", ")} under the minimum ${cfg.judge.minEach} (average ${j.average})`;
      throw new Error(`judge after rewrite: ${why}: ${j.issues.join("; ")}`);
    }
    report.worker = { provider: w.provider, model: w.model, attempts: w.attempts };
    report.judge = j; // also covers a restyle, which carries the old verdict
    store.writeJson(`${out}/draft.json`, w.draft);
    // Same words as the reviewed version → reuse its Mako recording (no Gemini request).
    const reuse = o.edit?.voice && o.edit.voice.voice.text.trim() === explainerScript(w.draft).trim() ? o.edit.voice : undefined;
    if (report.editOf) report.editOf.voiceReused = !!reuse;
    report.look = o.restyle?.look ?? lookForRun(id).name;
    const built = await buildExplainer({ root: c.root, draft: w.draft, out, id, preview: c.preview && !reuse, render: c.render, env, fetchImpl: c.fetchImpl, reuse, look: report.look,
      part: topic.part && { n: topic.part.n, of: topic.part.of }, countdown: topic.format === "countdown", length: topic.length });
    const v = built.voice;
    report.voice = { provider: v.provider, voice: v.voice, fallbackReason: v.fallbackReason, duration: v.duration, transcriptMatch: v.transcriptMatch, transcript: v.transcript };
    report.checks = built.checks; report.warnings = built.warnings; report.files = built.files;
    if (!built.pass) throw new Error(`checks failed: ${built.checks.filter((x) => !x.pass).map((x) => `${x.id} ${x.details.join("; ")}`).join(" | ")}`);
    report.status = "awaiting-review";
    topics.record(topic, id, "awaiting-review", now);
    report.whatsapp = await tell(`${label} ready: ${topic.title}${topic.part ? ` (Part ${topic.part.n} of ${topic.part.of})` : ""}`, [
      j.status === "scored" ? `Judge ${j.average}/5` : "Judge unavailable",
      r.fc.status === "checked" ? `${r.fc.claims.length} claims checked${r.fc.hasSource ? " against the source" : ""}` : "",
      r.lab.steps.length ? `${r.lab.steps.filter((x) => x.ran).length}/${r.lab.steps.length} commands really run` : "",
      `voice ${reuse ? "reused (no Gemini)" : v.provider === "gemini" ? "Mako" : `${v.provider} fallback`} · ${v.duration.toFixed(0)} s`,
      topic.sources && topic.sources.length > 1 ? `sources: ${topic.sources.map((x) => x.url).join(" ")}` : topic.source ? `source: ${topic.source.url}` : "",
      `reply on WhatsApp with post, redo, kill or what to change (${id})`,
    ].filter(Boolean).join(" · "), videoLink(id, env.GITHUB_REPOSITORY) ?? runUrl); // the video itself: the preview below only arrives within 24 h of his last message
    report.whatsapp += await sendPreview(`${id}: ${topic.title}\n\nReply to this with "post", "redo: why", "kill: why", or just tell me what to change.`);
    report.whatsappMessageIds = sent.messageIds;
    save();
    summary([
      `## 🎬 ${label}: ${topic.title} (${topic.kind})`,
      o.edit ? `**Your note:** ${o.edit.note}` : "",
      topic.sources && topic.sources.length > 1 ? `**Sources:** ${topic.sources.map((x) => `[${x.site}](${x.url})`).join(" · ")}`
        : topic.source ? `**Source:** [${topic.source.title}](${topic.source.url}) (${topic.source.site})` : "",
      topic.pillar ? `**Pillar:** ${topic.pillar}${topic.format === "list" ? " (save-this list)" : topic.format === "countdown" ? " (countdown)" : ""}${topic.part ? ` · Part ${topic.part.n} of ${topic.part.of}` : ""}` : "",
      `**Worker:** ${w.provider}/${w.model} · ${w.attempts.length} draft(s), ${report.rewrites} rewrite(s)`,
      j.status === "scored" ? `**Judge:** ${j.average}/5 via ${j.provider}${j.issues.length ? `\n${j.issues.map((x) => `- ${x}`).join("\n")}` : ""}` : `**Judge:** unavailable`,
      `**Voice:** ${reuse ? "reused from the reviewed version (no Gemini request)" : `${v.provider}/${v.voice}${v.fallbackReason ? ` (fallback: ${v.fallbackReason})` : ""}`} · ${v.duration.toFixed(0)} s`,
      `**Posts**\n- TikTok: ${w.draft.posts.tiktok.split("\n")[0]}\n- X: ${w.draft.posts.x.split("\n")[0]}`,
      `**WhatsApp:** ${report.whatsapp}`,
      `**Review:** download the artifact, then Actions → **review** (or **kobi-edit**) with run_id \`${id}\`.`,
    ].filter(Boolean).join("\n\n"));
    return report;
  } catch (e) {
    report.failure = (e as Error).message;
    topics.record(topic, id, "failed", now);
    report.whatsapp = await tell(`${label} FAILED: ${topic.title}`, report.failure.slice(0, 300));
    report.whatsappMessageIds = sent.messageIds;
    save();
    summary(`### ❌ ${label} failed (${topic.title})\n${report.failure}`);
    return report;
  }
}

/** New videos made today in the schedule's timezone (edits, restyles and failed runs don't count). */
export function madeToday(root: string, now = new Date()): { made: number } {
  const store = new Store(root);
  const s = store.readJson<{ kobi: { schedule?: { timezone?: string } } }>("config/harness.json").kobi.schedule;
  const tz = s?.timezone ?? "Africa/Lagos", day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
  const today = day(now);
  let made = 0;
  const dir = store.p("runs");
  for (const n of existsSync(dir) ? readdirSync(dir) : []) {
    if (!/^vid_\d+$/.test(n) || !existsSync(store.p(`runs/${n}/report.json`))) continue;
    const r = store.readJson<KobiReport>(`runs/${n}/report.json`);
    if (r.project !== "kobi" || r.editOf || r.restyleOf || r.status === "failed" || !r.createdAt) continue;
    if (day(new Date(r.createdAt)) === today) made++;
  }
  return { made };
}

/** Is a scheduled video due? (config kobi.schedule: enabled + perDay, counted in its timezone; edits/restyles and
 *  failed runs don't count, so a later wake-up retries). Manual runs ("make", Run workflow) don't ask this. */
export function scheduleDue(root: string, now = new Date()): { due: boolean; why: string } {
  const store = new Store(root);
  const s = store.readJson<{ kobi: { schedule?: { enabled?: boolean; perDay?: number; timezone?: string } } }>("config/harness.json").kobi.schedule;
  if (!s?.enabled) return { due: false, why: "schedule is off (config/harness.json → kobi.schedule.enabled)" };
  const { made } = madeToday(root, now);
  const per = s.perDay ?? 1;
  return made < per ? { due: true, why: `${made} of ${per} videos made today` } : { due: false, why: `today's ${per} video${per > 1 ? "s are" : " is"} made` };
}

export async function makeKobiVideo(opts: { root: string; render: boolean; preview?: boolean; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date; sleep?: (ms: number) => Promise<void>;
  /** remake this evergreen topic instead of the next one (WhatsApp "redo" on a failed video) */ topicId?: string;
  /** If the script fails its reviews (no voice spent yet), try ONE other topic in the same run instead of leaving the
   *  slot empty until the next wake-up, hours later (22 Dec: the morning slot failed and nothing ran until 14:23). */
  nextOnFail?: boolean }): Promise<KobiReport | null> {
  const c = context(opts);
  // a remake whose topic got made meanwhile (the next wake-up picked the same failed topic, 2 Dec) is not an error
  if (opts.topicId && c.topics.usedIds(c.now).has(opts.topicId)) {
    summary(`### Nothing to do\nTopic \`${opts.topicId}\` already has a video (made, waiting for review or killed); not making a duplicate.`);
    console.log(`kobi: nothing to do, topic ${opts.topicId} already has a video or one is being made`);
    return null;
  }
  // the day's slots (default: 1st ~1 min, 2nd 30–45 s) are a PREFERENCE now: the picker looks for a topic of that
  // length, and each topic keeps its own length (lengthOf: countdowns ~1 min, one-point topics short, | long/| short)
  const lengths = (c.cfg.kobi as { schedule?: { lengths?: VideoLength[] } }).schedule?.lengths ?? ["long", "short"];
  const nth = madeToday(c.root, c.now).made, slotLength = lengths[nth % lengths.length] ?? "long";
  const topic = await c.topics.pick({ trendingEvery: c.cfg.kobi.trendingEvery, fetchImpl: c.fetchImpl, now: c.now, requireSource: c.cfg.kobi.requireSource, topicId: opts.topicId, wantLength: slotLength });
  if (!topic) {
    summary("### Nothing to do\nEvery evergreen topic has been made and no trending story fit. Add topics to `knowledge/topics/evergreen.md`.");
    return null;
  }
  const length = topic.kind === "evergreen" ? lengthOf({ ...topic, sourceUrls: topic.sources?.map((x) => x.url) }) : slotLength;
  if (topic.format !== "parts") {
    const began = Date.now(), r = await runVideo(c, { ...topic, length }, {});
    // 20 minutes: the workflow is stopped at 55, and a video that passes needs ~25 more
    if (!opts.nextOnFail || opts.topicId || r.status !== "failed" || r.voice || Date.now() - began > 20 * 60_000) return r;
    const other = await c.topics.pick({ trendingEvery: 0, fetchImpl: c.fetchImpl, now: c.now, requireSource: c.cfg.kobi.requireSource, wantLength: slotLength, skip: [topic.id] });
    if (!other || other.format === "parts") return r;
    console.log(`kobi: ${r.id} (${topic.id}) failed before the voice; trying ${other.id} in the same run`);
    return runVideo(c, { ...other, length: other.kind === "evergreen" ? lengthOf({ ...other, sourceUrls: other.sources?.map((x) => x.url) }) : slotLength }, {});
  }
  topic.length = "long";
  // One topic, two videos, made in one run: Part 2's writer sees what Part 1 said. Nothing posts until both are approved.
  const group = `${topic.id}@${c.now.toISOString()}`;
  const r1 = await runVideo(c, { ...topic, part: { n: 1, of: 2 } }, { series: { group, part: 1, of: 2 } }); // length "long" set above
  if (r1.status !== "awaiting-review") return r1;
  const previous = c.store.readJson<ExplainerDraft>(`runs/${r1.id}/draft.json`).beats.map((b) => b.say);
  return runVideo(c, { ...topic, part: { n: 2, of: 2, previous } }, { series: { group, part: 2, of: 2 } });
}

/** An edit or restyle of a part keeps its place in the series (and Part 2 again sees what Part 1 said). */
function withPart(c: Ctx, old: KobiReport, t: Topic): Topic {
  if (!old.series) return t;
  const { part, of, group } = old.series;
  let previous: string[] | undefined;
  if (part > 1) {
    const prev = seriesMembers(c.store, group).get(part - 1);
    try { if (prev) previous = c.store.readJson<ExplainerDraft>(`runs/${prev.id}/draft.json`).beats.map((b) => b.say); } catch { /* no draft */ }
  }
  return { ...t, ...(t.format ? {} : { format: "parts" as const }), part: { n: part, of, ...(previous ? { previous } : {}) } };
}

/** V2.3: re-render a reviewed video in another look with its original recording, for comparing looks.
 *  No writer, no new voice. The original keeps its status; the restyle is its own run to review. */
export async function restyleKobiVideo(opts: { root: string; runId: string; look: string; voiceDir?: string; render: boolean; preview?: boolean;
  env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date }): Promise<KobiReport> {
  const c = context(opts);
  if (!/^vid_\d{4,}$/.test(opts.runId)) throw new Error(`run id must look like vid_0002 (got "${opts.runId}")`);
  if (!LOOKS.some((l) => l.name === opts.look)) throw new Error(`unknown look "${opts.look}" (${LOOKS.map((l) => l.name).join(", ")})`);
  const old = c.store.readJson<KobiReport>(`runs/${opts.runId}/report.json`);
  if (old.project !== "kobi" || old.status === "failed") throw new Error(`${opts.runId} has no finished Kobi video to restyle`);
  let voice: { voice: VoiceData; wavPath: string } | undefined;
  if (opts.voiceDir) {
    try { voice = { voice: JSON.parse(readFileSync(join(opts.voiceDir, "voice.json"), "utf8")) as VoiceData, wavPath: join(opts.voiceDir, "voice.wav") }; readFileSync(voice.wavPath); }
    catch { voice = undefined; }
  }
  const topic = { ...withPart(c, old, await topicOf(c, old)), ...(old.length ? { length: old.length } : {}) };
  const r = await runVideo(c, topic, { series: old.series, edit: { runId: opts.runId, draft: c.store.readJson<ExplainerDraft>(`runs/${opts.runId}/draft.json`), note: `restyle: ${opts.look}`, voice },
    restyle: { look: opts.look, from: old } });
  r.restyleOf = opts.runId;
  c.store.writeJson(`runs/${r.id}/report.json`, r);
  return r;
}

/**
 * A failed later part of a two-parter (3 Dec: vid_0027, Part 2 blocked by the fact-check while Part 1 vid_0026 was
 * good): write ONLY that part again, from what the live Part 1 says. Before this, "redo" either remade both parts
 * (new voice, Part 1 lost) or refused because the topic "already has a video".
 */
export async function remakeKobiPart(opts: { root: string; runId: string; render: boolean; preview?: boolean;
  env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date; sleep?: (ms: number) => Promise<void> }): Promise<KobiReport> {
  const c = context(opts);
  if (!/^vid_\d{4,}$/.test(opts.runId)) throw new Error(`run id must look like vid_0002 (got "${opts.runId}")`);
  const old = c.store.readJson<KobiReport>(`runs/${opts.runId}/report.json`);
  if (old.project !== "kobi" || old.status !== "failed" || !old.series || old.series.part < 2)
    throw new Error(`${opts.runId} is not a failed Part 2 of a two-part video`);
  const m = seriesMembers(c.store, old.series.group);
  if (m.has(old.series.part)) throw new Error(`Part ${old.series.part} already has a live video (${m.get(old.series.part)!.id})`);
  for (let p = 1; p < old.series.part; p++) if (!m.has(p)) throw new Error(`Part ${p} has no live video to continue from; redo the whole topic instead`);
  const topic = { ...withPart(c, old, await topicOf(c, old)), length: old.length ?? ("long" as const) };
  return runVideo(c, topic, { series: old.series });
}

/** Lines starting with "lesson:" become rules for every future video; the rest is this video's edit. */
export function splitNote(note: string): { edit: string; lessons: string[] } {
  const lessons: string[] = [], edit: string[] = [];
  for (const line of note.split(/\n|(?<=\.)\s+(?=lesson:)/i)) {
    const m = /^\s*lesson:\s*(.+)$/i.exec(line);
    if (m) lessons.push(m[1].trim()); else if (line.trim()) edit.push(line.trim());
  }
  return { edit: edit.join("\n"), lessons };
}

/** The topic a past run was about, with its sources re-read (docs/articles can change). */
async function topicOf(c: Ctx, r: KobiReport): Promise<Topic> {
  const ever = c.topics.evergreen().find((t) => t.id === r.topic.id);
  // Still in the topic list: load it the way a new run would (all its pages, its pillar and format).
  // A topic made before it had a source (e.g. vid_0002) picks up the links added to evergreen.md since.
  if (ever?.sourceUrl) return { ...(await c.topics.load(ever, c.fetchImpl, c.now)), title: r.topic.title };
  const base: Topic = { id: r.topic.id, title: r.topic.title, kind: r.topic.kind, ...(ever?.pillar ? { pillar: ever.pillar } : {}),
    angle: ever?.angle ?? "Explain what happened and what it means for people building apps, using only the source." };
  const src = r.topic.source;
  if (!src) return base;
  const text = await fetchSourceText(src.url, c.fetchImpl);
  return { ...base, source: { ...src, points: 0, text }, sources: [{ url: src.url, site: src.site }] };
}

/**
 * Adonis's edit, in plain words, on a video he reviewed: the worker revises that exact draft, then
 * it goes through the same checks/judge/render as a new version. If the spoken words didn't change,
 * the old Mako recording is reused (voiceDir = the original run's downloaded artifact, if available).
 */
export async function editKobiVideo(opts: { root: string; runId: string; note: string; voiceDir?: string; render: boolean; preview?: boolean;
  env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date }): Promise<KobiReport> {
  const c = context(opts);
  if (!/^vid_\d{4,}$/.test(opts.runId)) throw new Error(`run id must look like vid_0002 (got "${opts.runId}")`);
  const old = c.store.readJson<KobiReport>(`runs/${opts.runId}/report.json`);
  if (old.project !== "kobi") throw new Error(`${opts.runId} is not a Kobi video`);
  if (old.status === "failed") throw new Error(`${opts.runId} failed, so there's no video to edit; use redo instead`);
  const { edit, lessons } = splitNote(opts.note);
  if (!edit && !lessons.length) throw new Error("the edit note is empty");
  for (const l of lessons) c.store.appendLesson({ date: c.now.toISOString().slice(0, 10), runId: opts.runId, pillar: "kobi", status: "lesson", reason: l });
  let voice: { voice: VoiceData; wavPath: string } | undefined;
  if (opts.voiceDir) {
    const vj = join(opts.voiceDir, "voice.json"), vw = join(opts.voiceDir, "voice.wav");
    try { voice = { voice: JSON.parse(readFileSync(vj, "utf8")) as VoiceData, wavPath: vw }; readFileSync(vw); } catch { voice = undefined; }
  }
  const topic = { ...withPart(c, old, await topicOf(c, old)), ...(old.length ? { length: old.length } : {}) };
  const r = await runVideo(c, topic, { series: old.series, edit: { runId: opts.runId, draft: c.store.readJson<ExplainerDraft>(`runs/${opts.runId}/draft.json`), note: edit || "(no changes to this video; lessons only)", voice } });
  if (r.status === "awaiting-review") {
    old.status = "edited";
    c.store.writeJson(`runs/${opts.runId}/report.json`, old);
    c.topics.setStatus(opts.runId, "edited");
  }
  return r;
}

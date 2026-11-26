/**
 * kobi.ts — one Kobi Explains video, start to finish, with no human in the loop until review:
 *
 *   topic (evergreen list or trending scout) → worker writes the draft → checks E1–E5 → errors back
 *   to the worker (retries) → judge scores it (one rewrite if weak) → voice (1 Gemini request) →
 *   beat timing + E6 → render + H1–H3 → runs/<id>/ with status "awaiting-review".
 *
 * Nothing is posted from here. Adonis's "post" decision comes first (review step).
 */
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ExplainerDraft } from "../explainer.schema.ts";
import { NUMBER_RE, normNumber, parseFacts, type CheckResult, type Facts } from "../validate_scene.ts";
import { checkDraft, checkTiming, explainerScript, previewVoice, timeBeats, type ExplainerScene } from "./explainer.ts";
import { AllProvidersFailedError, extractJson, LlmBudgetError, LlmClient, type ChatMessage, type HarnessConfig } from "./llm.ts";
import { renderScene } from "./render.ts";
import { Store } from "./store.ts";
import { Topics, type Topic } from "./topics.ts";
import { makeVoice, type VoiceData } from "./voice.ts";
import { notify, type WaConfig } from "./whatsapp.ts";

export type KobiConfig = { trendingEvery: number; minAccuracy?: number };

// ---------------------------------------------------------------- render (shared with `cli explainer`)

export type BuiltVideo = { voice: VoiceData; scene: ExplainerScene; checks: CheckResult[]; warnings: string[]; pass: boolean; files: string[] };

/** Draft → voice → timing → (render). `preview` = silent fake voice, layout only. */
export async function buildExplainer(opts: {
  root: string; draft: ExplainerDraft; out: string; id: string; preview?: boolean; render?: boolean; look?: string;
  env?: Record<string, string | undefined>; fetchImpl?: typeof fetch;
}): Promise<BuiltVideo> {
  const { root, draft, out } = opts, script = explainerScript(draft);
  mkdirSync(join(root, out), { recursive: true });
  writeFileSync(join(root, out, "script.txt"), script + "\n");
  let voice: VoiceData;
  if (opts.preview) {
    const p = previewVoice(script);
    voice = p.voice;
    writeFileSync(join(root, out, "voice.wav"), p.wav);
  } else {
    const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
    voice = await makeVoice({ root, text: script, outDir: out, cfg: cfg.voice, env: opts.env, fetchImpl: opts.fetchImpl });
  }
  const beats = timeBeats(draft, voice), timing = checkTiming(beats, voice);
  mkdirSync(join(root, "public/_voice"), { recursive: true });
  copyFileSync(join(root, out, "voice.wav"), join(root, "public/_voice/explainer.wav"));
  const scene: ExplainerScene = { version: 1, id: opts.id, topic: draft.topic, look: opts.look, audio: "_voice/explainer.wav", voice,
    outro: JSON.parse(readFileSync(join(root, "assets/voice/outro.json"), "utf8")), beats };
  writeFileSync(join(root, out, "scene.json"), JSON.stringify(scene));
  const checks: CheckResult[] = [...voice.checks.map((c) => ({ id: c.id, pass: c.pass, details: c.pass ? [] : [c.detail] })), timing.check];
  let files: string[] = [];
  if (checks.every((c) => c.pass) && opts.render) {
    const r = await renderScene({ root, scenePath: join(out, "scene.json"), outDir: out, minSeconds: 0, maxSeconds: 600,
      chrome: process.env.CHROME || undefined, composition: "Explainer" });
    checks.push(...r.check.checks.map((c) => ({ id: c.id, pass: c.pass, details: c.pass ? [] : [c.detail] })));
    files = [r.video, r.preview, r.thumbnail];
  }
  return { voice, scene, checks, warnings: timing.warnings, pass: checks.every((c) => c.pass), files };
}

// ---------------------------------------------------------------- worker + judge

/** For trending topics, numbers that appear in the source article count as allowed facts. */
export function factsFor(base: Facts, topic: Topic): Facts {
  if (!topic.source) return base;
  const allowed = new Set(base.allowedNumbers);
  for (const m of topic.source.text.matchAll(NUMBER_RE)) { allowed.add(normNumber(m[0])); allowed.add(normNumber(m[1])); }
  return { ...base, allowedNumbers: allowed };
}

export function topicBrief(t: Topic): string {
  const lines = [`TOPIC: ${t.title}`, `ANGLE: ${t.angle}`, `KIND: ${t.kind}`];
  if (t.source) lines.push(
    `SOURCE (${t.source.site}): ${t.source.title} — ${t.source.url}`,
    `Use ONLY facts from this source text for anything about the story; if it doesn't say it, don't claim it:\n"""${t.source.text}"""`,
  );
  return lines.join("\n");
}

export type WriteAttempt = { n: number; provider: string; model: string; errors: string[] };

export async function writeExplainer(opts: {
  llm: LlmClient; store: Store; system: string; topic: Topic; facts: Facts; factsMd: string; example: unknown;
  maxAttempts: number; feedback?: string;
}): Promise<{ draft: ExplainerDraft; provider: string; model: string; attempts: WriteAttempt[] }> {
  const messages: ChatMessage[] = [
    { role: "system", content: opts.system },
    { role: "user", content: [
      topicBrief(opts.topic),
      `FACTS (the only numbers and claims allowed besides the source):\n${opts.factsMd.trim()}`,
      opts.store.recentLessons() ? `LESSONS FROM ADONIS'S PAST REVIEWS (follow these):\n${opts.store.recentLessons()}` : "",
      opts.store.topMistakes() ? `MOST COMMON AUTOMATIC REJECTIONS SO FAR (avoid these):\n${opts.store.topMistakes()}` : "",
      opts.feedback ? `EDITOR FEEDBACK ON YOUR LAST VERSION (fix all of it):\n${opts.feedback}` : "",
      `EXAMPLE DRAFT (a different topic; copy the shape and the quality, not the words or the topic):\n${JSON.stringify(opts.example, null, 2)}`,
      `Return the draft JSON for this topic now.`,
    ].filter(Boolean).join("\n\n") },
  ];
  const attempts: WriteAttempt[] = [];
  for (let n = 1; n <= opts.maxAttempts; n++) {
    const c = await opts.llm.complete({ role: "worker", messages, temperature: n === 1 ? 0.8 : 0.4 });
    let errors: string[];
    let draft: ExplainerDraft | undefined;
    try {
      const r = checkDraft(extractJson(c.text), { facts: opts.facts, root: opts.store.root });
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
  scores: z.object({ hook: Score, clarity: Score, accuracy: Score, voice: Score, visuals: Score, cta: Score }),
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
      c = await opts.llm.complete({ role: "judge", avoid: [opts.avoidProvider], temperature: 0.2, maxTokens: 1200,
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

// ---------------------------------------------------------------- one video

export type KobiReport = {
  id: string; briefId: string; project: "kobi"; pillar: Topic["kind"]; createdAt: string;
  status: "awaiting-review" | "failed" | "approved" | "redo" | "killed";
  topic: { id: string; title: string; kind: Topic["kind"]; source?: { url: string; title: string; site: string } };
  worker?: { provider: string; model: string; attempts: WriteAttempt[] };
  judge?: ExplainerJudge; rewrites: number;
  voice?: { provider: string; voice: string; fallbackReason?: string; duration: number; transcriptMatch: number; transcript: string };
  checks?: CheckResult[]; warnings?: string[]; files?: string[];
  failure?: string; llmCalls: number; llmLog: LlmClient["log"];
  decision?: { decision: "post" | "redo" | "kill"; reason: string; at: string };
  whatsapp?: string;
};

const summary = (md: string) => { const f = process.env.GITHUB_STEP_SUMMARY; if (f) appendFileSync(f, md + "\n"); };

export async function makeKobiVideo(opts: { root: string; render: boolean; preview?: boolean; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => Date }): Promise<KobiReport | null> {
  const store = new Store(opts.root), topics = new Topics(opts.root), now = (opts.now ?? (() => new Date()))();
  const cfg = store.readJson<HarnessConfig & { kobi: KobiConfig; whatsapp?: WaConfig }>("config/harness.json");
  const env = opts.env ?? process.env;
  const runUrl = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : "(local run)";
  const tell = async (what: string, details: string) =>
    notify(cfg.whatsapp, { token: env.WHATSAPP_TOKEN, to: env.WHATSAPP_TO }, [what, details, runUrl], opts.fetchImpl ?? fetch);
  const topic = await topics.pick({ trendingEvery: cfg.kobi.trendingEvery, fetchImpl: opts.fetchImpl, now });
  if (!topic) {
    summary("### Nothing to do\nEvery evergreen topic has been made and no trending story fit. Add topics to `knowledge/topics/evergreen.md`.");
    return null;
  }
  const llm = new LlmClient(cfg, opts.env ?? process.env, opts.fetchImpl ?? fetch);
  const factsMd = store.readText("knowledge/facts.md"), facts = factsFor(parseFacts(factsMd), topic);
  const system = store.readText("prompts/explainer.md"), judgeSystem = store.readText("prompts/explainer-judge.md");
  const example = JSON.parse(store.readText("fixtures/explainer/api-key.draft.json"));
  const id = store.nextRunId(), out = `runs/${id}`;
  const report: KobiReport = {
    id, briefId: topic.id, project: "kobi", pillar: topic.kind, createdAt: now.toISOString(), status: "failed",
    topic: { id: topic.id, title: topic.title, kind: topic.kind, source: topic.source && { url: topic.source.url, title: topic.source.title, site: topic.source.site } },
    rewrites: 0, llmCalls: 0, llmLog: [],
  };
  const save = () => { report.llmCalls = llm.calls; report.llmLog = llm.log; store.writeJson(`${out}/report.json`, report); };
  topics.record(topic, id, "in-progress", now);
  try {
    let w = await writeExplainer({ llm, store, system, topic, facts, factsMd, example, maxAttempts: cfg.limits.workerAttempts });
    let j = await judgeExplainer({ llm, system: judgeSystem, topic, draft: w.draft, avoidProvider: w.provider, ...cfg.judge, minAccuracy: cfg.kobi.minAccuracy });
    if (j.status === "scored" && !j.pass && cfg.limits.judgeRewrites > 0) {
      report.rewrites = 1;
      const feedback = j.issues.map((x) => `- ${x}`).join("\n") || "- make the hook stronger and the language more natural";
      try {
        const w2 = await writeExplainer({ llm, store, system, topic, facts, factsMd, example, maxAttempts: cfg.limits.workerAttempts, feedback });
        const j2 = await judgeExplainer({ llm, system: judgeSystem, topic, draft: w2.draft, avoidProvider: w2.provider, ...cfg.judge, minAccuracy: cfg.kobi.minAccuracy });
        if (j2.status !== "scored" || j.status !== "scored" || j2.average >= j.average) { w = w2; j = j2; }
      } catch (e) { console.warn(`rewrite failed, keeping the first draft: ${(e as Error).message}`); }
    }
    if (j.status === "scored" && cfg.kobi.minAccuracy && j.scores.accuracy < cfg.kobi.minAccuracy)
      throw new Error(`judge: accuracy ${j.scores.accuracy}/5 after rewrite: ${j.issues.join("; ")}`);
    report.worker = { provider: w.provider, model: w.model, attempts: w.attempts };
    report.judge = j;
    store.writeJson(`${out}/draft.json`, w.draft);
    const built = await buildExplainer({ root: opts.root, draft: w.draft, out, id, preview: opts.preview, render: opts.render, env: opts.env, fetchImpl: opts.fetchImpl });
    const v = built.voice;
    report.voice = { provider: v.provider, voice: v.voice, fallbackReason: v.fallbackReason, duration: v.duration, transcriptMatch: v.transcriptMatch, transcript: v.transcript };
    report.checks = built.checks; report.warnings = built.warnings; report.files = built.files;
    if (!built.pass) throw new Error(`checks failed: ${built.checks.filter((c) => !c.pass).map((c) => `${c.id} ${c.details.join("; ")}`).join(" | ")}`);
    report.status = "awaiting-review";
    topics.record(topic, id, "awaiting-review", now);
    report.whatsapp = await tell(`New Kobi video ready (${id}): ${topic.title}`, [
      j.status === "scored" ? `Judge ${j.average}/5` : "Judge unavailable",
      `voice ${v.provider === "gemini" ? "Mako" : `${v.provider} fallback`} · ${v.duration.toFixed(0)} s`,
      topic.source ? `source: ${topic.source.url}` : "",
    ].filter(Boolean).join(" · "));
    save();
    summary([
      `## 🎬 ${id}: ${topic.title} (${topic.kind})`,
      topic.source ? `**Source:** [${topic.source.title}](${topic.source.url}) (${topic.source.site})` : "",
      `**Worker:** ${w.provider}/${w.model} · ${w.attempts.length} draft(s), ${report.rewrites} rewrite(s)`,
      j.status === "scored" ? `**Judge:** ${j.average}/5 via ${j.provider}${j.issues.length ? `\n${j.issues.map((x) => `- ${x}`).join("\n")}` : ""}` : `**Judge:** unavailable`,
      `**Voice:** ${v.provider}/${v.voice}${v.fallbackReason ? ` (fallback: ${v.fallbackReason})` : ""} · ${v.duration.toFixed(0)} s`,
      `**Posts**\n- TikTok: ${w.draft.posts.tiktok.split("\n")[0]}\n- X: ${w.draft.posts.x.split("\n")[0]}`,
      `**WhatsApp:** ${report.whatsapp}`,
      `**Review:** download the \`${id}\` artifact, then Actions → **review** → run_id \`${id}\`.`,
    ].filter(Boolean).join("\n\n"));
    return report;
  } catch (e) {
    report.failure = (e as Error).message;
    topics.record(topic, id, "failed", now);
    report.whatsapp = await tell(`Kobi video FAILED (${id}): ${topic.title}`, report.failure.slice(0, 300));
    save();
    summary(`### ❌ ${id} failed (${topic.title})\n${report.failure}`);
    return report;
  }
}


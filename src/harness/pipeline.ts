/**
 * pipeline.ts — one production run and one review decision.
 *
 * produce(): next queued brief → worker loop (write/check/fix) → judge (one rewrite if weak)
 *            → render + master + check → runs/<id>/report.json, status "awaiting-review".
 * review():  your decision on a run: post | redo: reason | kill: reason → lessons + brief status.
 *
 * Nothing is ever posted from here. Posting comes after your "post" decision (next phase).
 */
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { parseFacts, parseLicenses } from "../validate_scene.ts";
import type { Brief } from "./draft.ts";
import { judgeDraft, type JudgeResult } from "./judge.ts";
import { AllProvidersFailedError, LlmBudgetError, LlmClient, type HarnessConfig } from "./llm.ts";
import { renderScene, type RenderResult } from "./render.ts";
import { Store } from "./store.ts";
import { Topics } from "./topics.ts";
import { WorkerFailed, writeScene, type WorkerResult } from "./worker.ts";

export type RunStatus = "awaiting-review" | "failed" | "approved" | "redo" | "killed";

export type RunReport = {
  id: string;
  briefId: string;
  project: string;
  pillar: string;
  createdAt: string;
  status: RunStatus;
  worker?: { provider: string; model: string; attempts: WorkerResult["attempts"] };
  judge?: JudgeResult;
  rewrites: number;
  render?: { check: RenderResult["check"]; files: string[] } | { skipped: true };
  failure?: string;
  llmCalls: number;
  llmLog: LlmClient["log"];
  decision?: { decision: "post" | "redo" | "kill"; reason: string; at: string };
};

export type ProduceOptions = {
  root: string;
  render: boolean;
  chrome?: string;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: () => Date;
};

function summary(md: string) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) appendFileSync(f, md + "\n");
}

export async function produce(opts: ProduceOptions): Promise<RunReport | null> {
  const store = new Store(opts.root);
  const cfg = store.readJson<HarnessConfig>("config/harness.json");
  const brief = store.nextBrief();
  if (!brief) {
    console.log("No queued briefs. Add one to content/briefs.json (status: queued). No LLM calls made.");
    summary("### Nothing to do\nNo queued briefs in `content/briefs.json`. No LLM requests were used.");
    return null;
  }

  const llm = new LlmClient(cfg, opts.env ?? process.env, opts.fetchImpl ?? fetch);
  if (llm.available("worker").length === 0) throw new Error("No worker API keys set (OPENROUTER_API_KEY / GROQ_API_KEY / GEMINI_API_KEY).");

  const id = store.nextRunId();
  const now = (opts.now ?? (() => new Date()))();
  const factsMd = store.readText("knowledge/facts.md");
  const facts = parseFacts(factsMd);
  const licensesPath = store.p("assets/music/LICENSES.md");
  const licenses = existsSync(licensesPath) ? parseLicenses(readFileSync(licensesPath, "utf8")) : null;
  const musicFile = cfg.music.default && existsSync(store.p("public", cfg.music.default)) ? cfg.music.default : null;
  const music = musicFile ? { file: musicFile, gainDb: cfg.music.gainDb } : null;
  const workerPrompt = store.readText("prompts/worker.md");
  const judgePrompt = store.readText("prompts/judge.md");

  const report: RunReport = {
    id,
    briefId: brief.id,
    project: brief.project,
    pillar: brief.pillar,
    createdAt: now.toISOString(),
    status: "failed",
    rewrites: 0,
    llmCalls: 0,
    llmLog: [],
  };
  const save = () => {
    report.llmCalls = llm.calls;
    report.llmLog = llm.log;
    store.writeJson(`runs/${id}/report.json`, report);
  };

  try {
    let result = await writeScene({
      llm, store, systemPrompt: workerPrompt, brief, facts, factsMd, licenses, id, music,
      maxAttempts: cfg.limits.workerAttempts,
      feedback: brief.notes.length ? brief.notes.map((n) => `- ${n}`).join("\n") : undefined,
    });
    const allAttempts = [...result.attempts];
    let judge = await judgeDraft({ llm, systemPrompt: judgePrompt, brief, draft: result.draft, avoidProvider: result.provider, ...cfg.judge });

    while (judge.status === "scored" && !judge.pass && report.rewrites < cfg.limits.judgeRewrites) {
      report.rewrites++;
      const feedback = [`Previous draft:\n${JSON.stringify(result.draft)}`, `Scores: ${JSON.stringify(judge.scores)}`, ...judge.issues.map((i) => `- ${i}`)].join("\n");
      try {
        result = await writeScene({ llm, store, systemPrompt: workerPrompt, brief, facts, factsMd, licenses, id, music, maxAttempts: cfg.limits.workerAttempts, feedback });
        allAttempts.push(...result.attempts.map((a) => ({ ...a, n: allAttempts.length + a.n })));
      } catch (e) {
        if (e instanceof WorkerFailed || e instanceof LlmBudgetError || e instanceof AllProvidersFailedError) break; // keep the earlier valid draft
        throw e;
      }
      judge = await judgeDraft({ llm, systemPrompt: judgePrompt, brief, draft: result.draft, avoidProvider: result.provider, ...cfg.judge });
    }

    report.worker = { provider: result.provider, model: result.model, attempts: allAttempts };
    report.judge = judge;
    store.writeJson(`runs/${id}/draft.json`, result.draft);
    store.writeJson(`runs/${id}/scene.json`, result.scene);

    if (opts.render) {
      const r = await renderScene({
        root: opts.root, scenePath: `runs/${id}/scene.json`, outDir: `runs/${id}`,
        minSeconds: cfg.render.minSeconds, maxSeconds: cfg.render.maxSeconds, chrome: opts.chrome,
      });
      report.render = { check: r.check, files: [r.video, r.preview, r.thumbnail] };
      if (!r.check.pass) {
        report.failure = `render checks failed: ${r.check.checks.filter((c) => !c.pass).map((c) => `${c.id} ${c.detail}`).join("; ")}`;
        save();
        return report;
      }
    } else report.render = { skipped: true };

    report.status = "awaiting-review";
    store.updateBrief(brief.id, (b) => (b.status = "produced"));
    save();
    writeSummary(report, result.draft, brief);
    return report;
  } catch (e) {
    report.failure = (e as Error).message;
    save();
    summary(`### ❌ ${id} failed\n${report.failure}`);
    return report;
  }
}

function writeSummary(r: RunReport, draft: WorkerResult["draft"], brief: Brief) {
  const j = r.judge;
  const judgeLine = j?.status === "scored" ? `**Judge** ${j.average}/5 via ${j.provider} (${j.pass ? "pass" : "below threshold"})` : `**Judge** unavailable`;
  summary(
    [
      `## 🎬 ${r.id}: ${brief.project} (${r.pillar})`,
      `**Hook:** ${draft.hook.variants[draft.hook.chosen]}  ·  **Worker:** ${r.worker?.provider}/${r.worker?.model} · ${r.worker?.attempts.length} draft(s), ${r.rewrites} judge rewrite(s)`,
      judgeLine,
      j?.status === "scored" && j.issues.length ? `Judge notes:\n${j.issues.map((i) => `- ${i}`).join("\n")}` : "",
      `**Posts**\n- TikTok: ${draft.posts.tiktok.split("\n")[0]}\n- IG: ${draft.posts.instagram.split("\n")[0]}\n- X: ${draft.posts.x.split("\n")[0]}`,
      `**Review:** download the \`${r.id}\` artifact below, then Actions → **review** → Run workflow → run_id \`${r.id}\`.`,
    ].filter(Boolean).join("\n\n"),
  );
}

export function review(opts: { root: string; runId: string; decision: "post" | "redo" | "kill"; reason: string; now?: () => Date }) {
  const store = new Store(opts.root);
  const rel = `runs/${opts.runId}/report.json`;
  if (!existsSync(store.p(rel))) throw new Error(`run ${opts.runId} not found`);
  const r = store.readJson<RunReport>(rel);
  if (r.status !== "awaiting-review") throw new Error(`run ${opts.runId} is "${r.status}", not awaiting review`);
  if (opts.decision !== "post" && !opts.reason.trim()) throw new Error(`a ${opts.decision} needs a reason (it becomes a lesson)`);
  const at = (opts.now ?? (() => new Date()))().toISOString();

  r.decision = { decision: opts.decision, reason: opts.reason.trim(), at };
  r.status = opts.decision === "post" ? "approved" : opts.decision === "redo" ? "redo" : "killed";
  store.writeJson(rel, r);

  if (opts.decision !== "post") {
    store.appendLesson({ date: at.slice(0, 10), runId: r.id, pillar: r.pillar, status: opts.decision, reason: opts.reason.trim() });
  }
  if ((r as { project: string }).project === "kobi") {
    // Kobi videos come from topics, not briefs: a redo frees the topic so it gets made again.
    new Topics(opts.root).setStatus(r.id, r.status);
  } else if (opts.decision === "redo") {
    store.updateBrief(r.briefId, (b) => {
      b.status = "queued";
      b.notes.push(`${r.id} was rejected: ${opts.reason.trim()}`);
    });
  }
  summary(`### ${r.id} → ${r.status}\n${opts.reason ? `Reason: ${opts.reason}` : ""}`);
  return r;
}

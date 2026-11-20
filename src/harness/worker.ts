/**
 * worker.ts — the write → check → fix loop.
 *
 * One conversation per video. Each round: the worker returns a draft → we parse it, compile it
 * into a scene and run validate_scene. Any failure goes back as a numbered error list and the
 * worker tries again (up to limits.workerAttempts). Every failure is also tallied in
 * memory/mistakes.json, so future prompts warn about the most common ones.
 */
import { z } from "zod";
import type { Scene } from "../scene.schema.ts";
import { validateScene, type Facts, type Report } from "../validate_scene.ts";
import { CompileError, compileDraft } from "./compile.ts";
import { DRAFT_EXAMPLE, DraftSchema, type Brief, type Draft } from "./draft.ts";
import { extractJson, type ChatMessage, type LlmClient } from "./llm.ts";
import type { Store } from "./store.ts";

export type WorkerResult = {
  draft: Draft;
  scene: Scene;
  report: Report;
  provider: string;
  model: string;
  attempts: { n: number; provider: string; model: string; errors: string[] }[];
};

export class WorkerFailed extends Error {
  constructor(public attempts: WorkerResult["attempts"]) {
    super(`worker failed after ${attempts.length} attempts; last errors: ${attempts.at(-1)?.errors.slice(0, 5).join(" | ")}`);
  }
}

export function buildWorkerPrompt(opts: {
  brief: Brief;
  factsMd: string;
  lessons: string;
  mistakes: string;
  feedback?: string;
}): string {
  const { status: _s, ...brief } = opts.brief;
  return [
    `KEYWORD: "${brief.keyword}"`,
    `BRIEF:\n${JSON.stringify(brief, null, 2)}`,
    `FACTS (the only claims allowed):\n${opts.factsMd.trim()}`,
    opts.lessons ? `LESSONS FROM ADONIS'S PAST REVIEWS (follow these):\n${opts.lessons}` : "",
    opts.mistakes ? `MOST COMMON AUTOMATIC REJECTIONS SO FAR (avoid these):\n${opts.mistakes}` : "",
    opts.feedback ? `EDITOR FEEDBACK ON YOUR LAST VERSION (fix all of it):\n${opts.feedback}` : "",
    `DRAFT SHAPE (an example for a different brief; copy the structure, not the words):\n${JSON.stringify(DRAFT_EXAMPLE, null, 2)}`,
    `Return the draft JSON for this brief now.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const zodErrors = (e: z.ZodError) => e.issues.map((i) => `schema: ${i.path.join(".") || "(root)"}: ${i.message}`);

export async function writeScene(opts: {
  llm: LlmClient;
  store: Store;
  systemPrompt: string;
  brief: Brief;
  facts: Facts;
  factsMd: string;
  licenses: Parameters<typeof validateScene>[1]["licenses"];
  id: string;
  music: { file: string; gainDb: number } | null;
  maxAttempts: number;
  feedback?: string;
}): Promise<WorkerResult> {
  const messages: ChatMessage[] = [
    { role: "system", content: opts.systemPrompt },
    {
      role: "user",
      content: buildWorkerPrompt({
        brief: opts.brief,
        factsMd: opts.factsMd,
        lessons: opts.store.recentLessons(),
        mistakes: opts.store.topMistakes(),
        feedback: opts.feedback,
      }),
    },
  ];
  const attempts: WorkerResult["attempts"] = [];

  for (let n = 1; n <= opts.maxAttempts; n++) {
    const c = await opts.llm.complete({ role: "worker", messages, temperature: n === 1 ? 0.8 : 0.4 });
    let errors: string[] = [];
    let draft: Draft | undefined;
    let scene: Scene | undefined;
    let report: Report | undefined;

    try {
      const parsed = DraftSchema.safeParse(extractJson(c.text));
      if (!parsed.success) errors = zodErrors(parsed.error);
      else draft = parsed.data;
    } catch (e) {
      errors = [`json: ${(e as Error).message}`];
    }
    if (draft) {
      try {
        scene = compileDraft(draft, opts.brief, { id: opts.id, music: opts.music });
      } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        errors = e.problems.map((p) => `compile: ${p}`);
      }
    }
    if (scene) {
      report = validateScene(scene, { facts: opts.facts, licenses: opts.licenses });
      if (!report.pass) errors = report.checks.filter((x) => !x.pass).flatMap((x) => x.details.map((d) => `${x.id}: ${d}`));
    }

    attempts.push({ n, provider: c.provider, model: c.model, errors });
    if (!errors.length && draft && scene && report) {
      return { draft, scene, report, provider: c.provider, model: c.model, attempts };
    }
    opts.store.recordMistakes(errors);
    messages.push({ role: "assistant", content: c.text });
    messages.push({
      role: "user",
      content: `That draft was rejected by the automatic checks. Fix every problem below and return the FULL corrected JSON only.\n${errors
        .slice(0, 15)
        .map((e, i) => `${i + 1}. ${e}`)
        .join("\n")}`,
    });
  }
  throw new WorkerFailed(attempts);
}

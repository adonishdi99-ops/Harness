/**
 * judge.ts — a second model (preferably a different provider) scores the draft on the six
 * rubric points code can't check. Below threshold → its issues go back to the worker once.
 * If no judge model is reachable the run continues: your WhatsApp/GitHub review is the final gate.
 */
import { z } from "zod";
import type { Brief, Draft } from "./draft.ts";
import { AllProvidersFailedError, extractJson, LlmBudgetError, type LlmClient } from "./llm.ts";

const Score = z.number().min(1).max(5);
export const JudgeSchema = z.object({
  scores: z.object({ hook: Score, clarity: Score, clientRelevance: Score, pacing: Score, style: Score, cta: Score }),
  issues: z.array(z.string()).default([]),
  bestHookVariant: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
});

export type JudgeResult =
  | { status: "scored"; pass: boolean; average: number; scores: z.infer<typeof JudgeSchema>["scores"]; issues: string[]; bestHookVariant?: 0 | 1 | 2; provider: string; model: string }
  | { status: "unavailable"; reason: string };

export async function judgeDraft(opts: {
  llm: LlmClient;
  systemPrompt: string;
  brief: Brief;
  draft: Draft;
  avoidProvider: string;
  minAverage: number;
  minEach: number;
}): Promise<JudgeResult> {
  const { status: _s, notes: _n, ...brief } = opts.brief;
  const user = `BRIEF:\n${JSON.stringify(brief, null, 2)}\n\nDRAFT:\n${JSON.stringify(opts.draft, null, 2)}\n\nReturn the JSON verdict.`;
  // Two tries: a malformed verdict gets one more chance before we give up on judging.
  for (let i = 0; i < 2; i++) {
    let c;
    try {
      c = await opts.llm.complete({
        role: "judge",
        avoid: [opts.avoidProvider],
        temperature: 0.2,
        maxTokens: 1200,
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: user },
        ],
      });
    } catch (e) {
      if (e instanceof AllProvidersFailedError || e instanceof LlmBudgetError) return { status: "unavailable", reason: e.message };
      throw e;
    }
    try {
      const v = JudgeSchema.parse(extractJson(c.text));
      const vals = Object.values(v.scores);
      const average = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
      const pass = average >= opts.minAverage && Math.min(...vals) >= opts.minEach;
      return { status: "scored", pass, average, scores: v.scores, issues: v.issues, bestHookVariant: v.bestHookVariant, provider: c.provider, model: c.model };
    } catch {
      /* try again */
    }
  }
  return { status: "unavailable", reason: "judge returned malformed verdicts twice" };
}

/**
 * Harness tests. LLM calls use fake.ts (scripted replies, NOT real models), so these prove the
 * plumbing: fallback, retry-with-errors, compile, judge rewrite, files written, review decisions.
 * Real-model behaviour is only proven by a live run in GitHub Actions.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileDraft, CompileError } from "../src/harness/compile.ts";
import { DRAFT_EXAMPLE, BriefSchema, DraftSchema } from "../src/harness/draft.ts";
import { extractJson, LlmClient, AllProvidersFailedError, type HarnessConfig } from "../src/harness/llm.ts";
import { fakeFetch } from "../src/harness/fake.ts";
import { produce, review, type RunReport } from "../src/harness/pipeline.ts";
import { parseFacts, parseLicenses, validateScene } from "../src/validate_scene.ts";

const repo = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(repo, p), "utf8");
const cfg = JSON.parse(read("config/harness.json")) as HarnessConfig;
const brief = BriefSchema.parse(JSON.parse(read("fixtures/harness/briefs.json")).briefs[0]);
const script = JSON.parse(read("fixtures/harness/fake-llm.json"));
const goodDraft = DraftSchema.parse(script.worker[1]);
const KEYS = { OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", GEMINI_API_KEY: "k" };

/** A throwaway copy of the repo's config/prompt/knowledge files with the fixture brief queued. */
function sandbox(): string {
  const dir = mkdtempSync(join(tmpdir(), "harness-"));
  for (const p of ["config", "prompts", "assets"]) cpSync(join(repo, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, "knowledge"), { recursive: true });
  cpSync(join(repo, "fixtures/knowledge/facts.md"), join(dir, "knowledge/facts.md"));
  mkdirSync(join(dir, "content"), { recursive: true });
  cpSync(join(repo, "fixtures/harness/briefs.json"), join(dir, "content/briefs.json"));
  return dir;
}

test("extractJson handles fences, chatter and braces inside strings", () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":"x}y","b":{"c":1}}\n```\nbye'), { a: "x}y", b: { c: 1 } });
  assert.deepEqual(extractJson('{"a":1} trailing'), { a: 1 });
  assert.throws(() => extractJson("no json here"));
});

test("LLM client falls back past 429 to the next model/provider and logs it", async () => {
  const llm = new LlmClient(cfg, KEYS, fakeFetch({ worker: [{ ok: true }], judge: [], failFirst: [429] }));
  const c = await llm.complete({ role: "worker", messages: [{ role: "system", content: "x" }, { role: "user", content: "y" }] });
  assert.equal(llm.log[0].status.startsWith("HTTP 429"), true);
  // worker order is gemini → groq → openrouter: the first Gemini model 429s → the next Gemini model answers
  assert.equal(c.provider, "gemini");
  assert.equal(llm.log[0].provider, "gemini");
  assert.equal(llm.calls, 2);
});

test("LLM client skips providers without keys and errors clearly with none", async () => {
  const only = new LlmClient(cfg, { GEMINI_API_KEY: "k" }, fakeFetch({ worker: [{ ok: 1 }], judge: [] }));
  assert.deepEqual(only.available("worker"), ["gemini"]);
  const none = new LlmClient(cfg, {}, fakeFetch({ worker: [], judge: [] }));
  await assert.rejects(none.complete({ role: "worker", messages: [] }), AllProvidersFailedError);
});

test("Mistral and GitHub Models: after Groq, before OpenRouter; right URLs and keys", async () => {
  const seen: { url: string; auth: string; model: string }[] = [];
  const f = (async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ url: String(url), auth: (init?.headers as Record<string, string>).Authorization, model: body.model });
    if (String(url).includes("mistral")) return new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  // GitHub Models is configured but out of the roles until it answers (see config _comment); test it as if it were in
  const withGithub = { ...cfg, roles: { worker: ["gemini", "groq", "mistral", "github", "openrouter"], judge: cfg.roles.judge } } as HarnessConfig;
  const llm = new LlmClient(withGithub, { MISTRAL_API_KEY: "m-key", GITHUB_MODELS_TOKEN: "gh-token", OPENROUTER_API_KEY: "o" }, f);
  assert.deepEqual(llm.available("worker"), ["mistral", "github", "openrouter"]);
  const c = await llm.complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  assert.equal(c.provider, "github");
  assert.deepEqual(seen.map((x) => [x.url, x.auth, x.model]), [
    ["https://api.mistral.ai/v1/chat/completions", "Bearer m-key", "mistral-medium-latest"],
    ["https://api.mistral.ai/v1/chat/completions", "Bearer m-key", "mistral-small-latest"],
    ["https://models.github.ai/inference/chat/completions", "Bearer gh-token", "openai/gpt-4.1"],
  ]);
});

test("compiled example draft passes every validator check", () => {
  const scene = compileDraft(goodDraft, brief, { id: "vid_0001", music: null });
  const facts = parseFacts(read("fixtures/knowledge/facts.md"));
  const r = validateScene(scene, { facts, licenses: parseLicenses(read("fixtures/assets/music/LICENSES.md")) });
  assert.equal(r.pass, true, JSON.stringify(r.checks.filter((c) => !c.pass)));
  // A-roll captions come from the real transcript, not the model
  assert.ok(scene.voice.some((v) => v.text === brief.assets[2].transcript));
});

test("compile rejects unknown or wrong-kind assets and a missing CTA with fixable messages", () => {
  const d = structuredClone(goodDraft);
  d.beats[2].asset = "nope";
  d.beats[4].asset = "order-flow"; // screen asset in an A-roll beat
  d.beats.pop(); // no CTAEnd
  assert.throws(() => compileDraft(d, brief, { id: "vid_0001", music: null }), (e: CompileError) => {
    const msg = e.problems.join(" | ");
    return /"nope" is not in the brief/.test(msg) && /is a screen asset/.test(msg) && /last beat must be CTAEnd/.test(msg);
  });
});

test("DRAFT_EXAMPLE shown to workers is itself a valid draft", () => {
  assert.equal(DraftSchema.safeParse(DRAFT_EXAMPLE).success, true);
});

test("produce: retries after check failures, rewrites after a weak judge score, writes run files", async () => {
  const root = sandbox();
  const r = (await produce({ root, render: false, fetchImpl: fakeFetch(script), env: KEYS, now: () => new Date("2026-11-21T10:00:00Z") }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.rewrites, 1);
  // all rounds are recorded: rejected draft (H10/H12), accepted draft, rewrite after the judge
  assert.equal(r.worker?.attempts.length, 3);
  assert.ok(r.worker?.attempts[0].errors.some((e) => e.startsWith("H10")));
  assert.deepEqual(r.worker?.attempts.slice(1).map((a) => a.errors.length), [0, 0]);
  assert.equal(r.judge?.status === "scored" && r.judge.pass, true);
  // first worker attempt failed H10/H12 and was retried
  const first = JSON.parse(readFileSync(join(root, "runs/vid_0001/report.json"), "utf8")) as RunReport;
  assert.ok(first.llmLog.length >= 5);
  assert.ok(existsSync(join(root, "runs/vid_0001/scene.json")));
  const mistakes = JSON.parse(readFileSync(join(root, "memory/mistakes.json"), "utf8"));
  assert.ok(mistakes.H10 && mistakes.H12, JSON.stringify(mistakes));
  // judge never used the worker's provider
  if (r.judge?.status === "scored") assert.notEqual(r.judge.provider, r.worker?.provider);
  const briefs = JSON.parse(readFileSync(join(root, "content/briefs.json"), "utf8")).briefs;
  assert.equal(briefs[0].status, "produced");
});

test("produce with no queued briefs makes zero LLM calls", async () => {
  const root = sandbox();
  cpSync(join(repo, "fixtures/harness/briefs.json"), join(root, "content/briefs.json"));
  const b = JSON.parse(readFileSync(join(root, "content/briefs.json"), "utf8"));
  b.briefs[0].status = "produced";
  (await import("node:fs")).writeFileSync(join(root, "content/briefs.json"), JSON.stringify(b));
  let calls = 0;
  const r = await produce({ root, render: false, env: KEYS, fetchImpl: (async () => { calls++; return new Response("{}"); }) as typeof fetch });
  assert.equal(r, null);
  assert.equal(calls, 0);
});

test("produce fails cleanly (no crash) when every model keeps breaking the rules", async () => {
  const root = sandbox();
  const bad = script.worker[0];
  const r = (await produce({ root, render: false, env: KEYS, fetchImpl: fakeFetch({ worker: [bad, bad, bad, bad], judge: [] }) }))!;
  assert.equal(r.status, "failed");
  assert.match(r.failure ?? "", /worker failed after 4 attempts/);
});

test("review: redo writes a lesson and re-queues the brief with the reason; post needs no reason", async () => {
  const root = sandbox();
  await produce({ root, render: false, fetchImpl: fakeFetch(script), env: KEYS });
  assert.throws(() => review({ root, runId: "vid_0001", decision: "redo", reason: "" }), /needs a reason/);
  const r = review({ root, runId: "vid_0001", decision: "redo", reason: "hook says 'never sleeps' but demo needs a human", now: () => new Date("2026-11-21T12:00:00Z") });
  assert.equal(r.status, "redo");
  assert.match(readFileSync(join(root, "memory/lessons-learned.md"), "utf8"), /2026-11-21 · vid_0001 · pillar=demo · status=redo\n- reason: hook says/);
  const b = JSON.parse(readFileSync(join(root, "content/briefs.json"), "utf8")).briefs[0];
  assert.equal(b.status, "queued");
  assert.match(b.notes[0], /never sleeps/);
  assert.throws(() => review({ root, runId: "vid_0001", decision: "post", reason: "" }), /not awaiting review/);
});

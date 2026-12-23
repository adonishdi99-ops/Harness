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
import { baseUrlOf, extractJson, fitBySource, LlmClient, AllProvidersFailedError, type ChatMessage, type HarnessConfig } from "../src/harness/llm.ts";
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

test("a model that answers 404 is asked once, then skipped for the rest of the run (Nemotron, 21 Dec)", async () => {
  const asked: string[] = [];
  const f = (async (_u: unknown, init?: RequestInit) => {
    const { model } = JSON.parse(String(init?.body)); asked.push(model);
    return model.includes("nemotron") ? new Response('{"status":404,"title":"Not Found"}', { status: 404 }) : new Response(JSON.stringify({ model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const two = { ...cfg, roles: { worker: ["nvidia", "groq"], judge: ["nvidia", "groq"] } } as HarnessConfig;
  const llm = new LlmClient(two, { NVIDIA_API_KEY: "k", GROQ_API_KEY: "k" }, f), messages: ChatMessage[] = [{ role: "user", content: "hi" }];
  for (let i = 0; i < 3; i++) assert.equal((await llm.complete({ role: "judge", messages })).provider, "groq");
  assert.equal(asked.filter((m) => m.includes("nemotron")).length, 1);
  assert.equal(llm.calls, 4, "1 wasted call, not 3");
});

test("Groq's small free window: a too-big writer prompt gets a shorter source, never a wasted 413", async () => {
  const sent: { model: string; chars: number }[] = [];
  const f = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    sent.push({ model: body.model, chars: (body.messages as ChatMessage[]).reduce((n, m) => n + m.content.length, 0) });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const groqOnly = { ...cfg, roles: { worker: ["groq"], judge: ["groq"] } } as HarnessConfig;
  const limit = cfg.providers.groq.maxPromptTokens!;
  const source = "fact. ".repeat(6000); // 36,000 chars: far over Groq's ~7k tokens
  const messages: ChatMessage[] = [{ role: "system", content: "rules ".repeat(1500) }, { role: "user", content: `TOPIC: x\n"""${source}"""\nReturn JSON.` }];
  const llm = new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, f);
  await llm.complete({ role: "worker", messages, fit: fitBySource(messages, source) });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].chars <= limit * 3.2, `sent ${sent[0].chars} chars`);
  assert.ok(sent[0].chars > limit * 3.2 - 500, "keeps as much source as fits");
  assert.equal(messages[1].content.includes(source), true, "the caller's messages are not changed");
  // without a way to shrink (or with too little source left), the provider is skipped without a request
  const llm2 = new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, f);
  await assert.rejects(llm2.complete({ role: "worker", messages }), /skipped: prompt ~\d+ tokens, this free tier takes 6500/);
  const tiny: ChatMessage[] = [{ role: "system", content: "rules ".repeat(4000) }, { role: "user", content: source.slice(0, 4000) }];
  await assert.rejects(new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, f).complete({ role: "worker", messages: tiny, fit: fitBySource(tiny, source.slice(0, 4000)) }), /skipped/);
  assert.equal(sent.length, 1, "no request was spent on a prompt Groq would refuse");
  // small prompts go through untouched
  const small: ChatMessage[] = [{ role: "user", content: "hi" }];
  await new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, f).complete({ role: "worker", messages: small, fit: fitBySource(small, "zzz") });
  assert.equal(sent.at(-1)!.chars, 2);
});

test("Groq says 'try again in 14s': wait that long and retry the same model once (no longer than 30 s)", async () => {
  const groqOnly = { ...cfg, roles: { worker: ["groq"], judge: ["groq"] } } as HarnessConfig;
  const models: string[] = [], waits: number[] = [];
  let n = 0;
  const f = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    models.push(body.model);
    if (n++ === 0) return new Response(JSON.stringify({ error: { message: "Rate limit reached for model `openai/gpt-oss-120b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 4324, Requested 5550. Please try again in 14.055s. Need more tokens?" } }), { status: 429 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const c = await new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, f, async (ms) => { waits.push(ms); }).complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  assert.equal(c.model, "openai/gpt-oss-120b");
  assert.deepEqual(models, ["openai/gpt-oss-120b", "openai/gpt-oss-120b"]);
  assert.deepEqual(waits, [15055]); // 14.055 s + 1 s margin
  // a long wait (a daily limit) is not waited for: next model instead
  const models2: string[] = [], waits2: number[] = [];
  let m = 0;
  const g = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    models2.push(body.model);
    if (m++ === 0) return new Response(JSON.stringify({ error: { message: "Rate limit reached on requests per day (RPD). Please try again in 3m12.5s." } }), { status: 429 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  await new LlmClient(groqOnly, { GROQ_API_KEY: "k" }, g, async (ms) => { waits2.push(ms); }).complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  assert.deepEqual(models2, ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  assert.deepEqual(waits2, []);
});

test("a model that is out for the day, or busy twice, is skipped for the rest of the run without spending a call", async () => {
  const geminiOnly = { ...cfg, roles: { worker: ["gemini"], judge: ["gemini"] } } as HarnessConfig;
  const hits: string[] = [];
  let now = 0, busy = true;
  const f = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    hits.push(body.model);
    if (body.model === "gemini-3.6-flash") return new Response(JSON.stringify([{ error: { code: 429, message: "You exceeded your current quota, please check your plan and billing details. " + "x".repeat(200) + ' quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier"' } }]), { status: 429 });
    if (body.model === "gemini-3.5-flash" && busy) return new Response(JSON.stringify({ error: { code: 503, message: "The model is overloaded due to high demand. Please try again later." } }), { status: 503 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const llm = new LlmClient(geminiOnly, { GEMINI_API_KEY: "k" }, f, async () => {}, () => now);
  const ask = () => llm.complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  await ask(); // 3.6 daily quota, 3.5 busy (1st), gemma answers
  await ask(); // 3.6 skipped, 3.5 busy (2nd) → resting 60 s, gemma answers
  await ask(); // both skipped
  assert.deepEqual(hits, ["gemini-3.6-flash", "gemini-3.5-flash", "gemma-4-26b-a4b-it", "gemini-3.5-flash", "gemma-4-26b-a4b-it", "gemma-4-26b-a4b-it"]);
  assert.equal(llm.calls, 6, "skips cost no call");
  assert.match(llm.log.find((a) => a.status.startsWith("skipped: daily"))!.status, /used up earlier in this run/);
  assert.match(llm.log[0].status, /\[daily quota\]$/);
  // 61 s later the busy model gets a fresh try; the daily-quota one never does
  now = 61_000; busy = false;
  const c = await ask();
  assert.equal(c.model, "gemini-3.5-flash");
  assert.equal(hits.filter((m) => m === "gemini-3.6-flash").length, 1);
});

test("a model that never answers is rested 10 minutes instead of costing 3 minutes on every call", async () => {
  const geminiOnly = { ...cfg, roles: { worker: ["gemini"], judge: ["gemini"] } } as HarnessConfig;
  const hits: string[] = [];
  let now = 0;
  const f = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    hits.push(body.model);
    if (body.model === "gemini-3.6-flash") throw Object.assign(new Error("aborted"), { name: "AbortError" });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const llm = new LlmClient(geminiOnly, { GEMINI_API_KEY: "k" }, f, async () => {}, () => now);
  const ask = () => llm.complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  await ask(); await ask();
  assert.equal(hits.filter((m) => m === "gemini-3.6-flash").length, 1, "the second call goes straight to the next model");
  now = 601_000; await ask();
  assert.equal(hits.filter((m) => m === "gemini-3.6-flash").length, 2);
});

test("Cloudflare: the account id is filled into the URL, and without it the provider is skipped like one without a key", async () => {
  const cf = cfg.providers.cloudflare;
  assert.ok(cf && cfg.roles.judge.at(-1) === "cloudflare", "configured, and last in line");
  assert.equal(baseUrlOf(cf, { CLOUDFLARE_ACCOUNT_ID: "abc123" }), "https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1");
  assert.equal(baseUrlOf(cf, {}), undefined);
  assert.equal(baseUrlOf({ baseUrl: "https://api.groq.com/openai/v1/" }, {}), "https://api.groq.com/openai/v1");
  const urls: string[] = [];
  const f = (async (u: unknown, init?: RequestInit) => {
    urls.push(String(u));
    return new Response(JSON.stringify({ model: JSON.parse(String(init?.body)).model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  const cfOnly = { ...cfg, roles: { worker: ["cloudflare"], judge: ["cloudflare"] } } as HarnessConfig;
  assert.deepEqual(new LlmClient(cfOnly, { CLOUDFLARE_API_TOKEN: "t" }, f).available("judge"), []);
  const c = await new LlmClient(cfOnly, { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "abc123" }, f).complete({ role: "judge", messages: [{ role: "user", content: "y" }] });
  assert.equal(c.model, "@cf/openai/gpt-oss-120b");
  assert.deepEqual(urls, ["https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1/chat/completions"]);
});

test("fitBySource drops what the model can do without before cutting the source", () => {
  const source = "s".repeat(10000), example = "EXAMPLE ".repeat(500), old = "OLD DRAFT ".repeat(400);
  const msgs: ChatMessage[] = [{ role: "system", content: "sys" }, { role: "user", content: `brief """${source}"""\n${example}` },
    { role: "assistant", content: old }, { role: "user", content: "fix 1" }, { role: "assistant", content: "new draft" }, { role: "user", content: "fix 2" }];
  const total = msgs.reduce((n, m) => n + m.content.length, 0);
  // room for everything but the example: only the example goes, the source stays whole
  const a = fitBySource(msgs, source, { drop: [example, old] })(total - example.length + 10)!;
  assert.ok(a[1].content.includes(source) && !a[1].content.includes(example));
  assert.equal(a[2].content, old);
  // less room: the old draft goes too (as a short note), then the source is cut
  const b = fitBySource(msgs, source, { drop: [example, old] })(8000)!;
  assert.equal(b[2].content, "(an earlier version, left out to save space)");
  assert.equal(b[4].content, "new draft");
  assert.ok(b.reduce((n, m) => n + m.content.length, 0) <= 8000);
  assert.match(b[1].content, /\[… the page goes on; only the part above was given to you\]/);
});

test("a cut-off answer (finish_reason length) moves on to the next model; small tiers get a capped max_tokens", async () => {
  const seen: { model: string; max: number }[] = [];
  const f = (async (u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ model: body.model, max: body.max_tokens });
    const cut = String(u).includes("generativelanguage") && seen.length === 1;
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: cut ? '{"beats":[{"say":"half' : '{"ok":1}' }, finish_reason: cut ? "length" : "stop" }] }));
  }) as typeof fetch;
  const llm = new LlmClient(cfg, { GEMINI_API_KEY: "k", GROQ_API_KEY: "k" }, f);
  const c = await llm.complete({ role: "worker", maxTokens: 8192, messages: [{ role: "user", content: "y" }] });
  assert.match(llm.log[0].status, /answer cut off at max_tokens \(8192\)/);
  assert.equal(c.model, cfg.providers.gemini.models[1]);
  // Groq's free window is small: the same call asks it for at most 4000
  const g = new LlmClient({ ...cfg, roles: { worker: ["groq"], judge: ["groq"] } } as HarnessConfig, { GROQ_API_KEY: "k" }, f);
  await g.complete({ role: "worker", maxTokens: 8192, messages: [{ role: "user", content: "y" }] });
  assert.equal(seen.at(-1)!.max, 4000);
});

test("providers past the first: each gets its own URL and key, in role order", async () => {
  const seen: { url: string; auth: string; model: string }[] = [];
  const f = (async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ url: String(url), auth: (init?.headers as Record<string, string>).Authorization, model: body.model });
    if (String(url).includes("mistral")) return new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 });
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: '{"ok":1}' } }] }));
  }) as typeof fetch;
  // Mistral is configured but out of the roles (pay-only since Dec 2026); test it as if it were in. GitHub Models was retired.
  const withMistral = { ...cfg, roles: { worker: ["gemini", "groq", "mistral", "cloudflare", "openrouter"], judge: cfg.roles.judge } } as HarnessConfig;
  const llm = new LlmClient(withMistral, { MISTRAL_API_KEY: "m-key", CLOUDFLARE_API_TOKEN: "cf-token", CLOUDFLARE_ACCOUNT_ID: "acc", OPENROUTER_API_KEY: "o" }, f);
  assert.deepEqual(llm.available("worker"), ["mistral", "cloudflare", "openrouter"]);
  const c = await llm.complete({ role: "worker", messages: [{ role: "user", content: "y" }] });
  assert.equal(c.provider, "cloudflare");
  assert.deepEqual(seen.map((x) => [x.url, x.auth, x.model]), [
    ["https://api.mistral.ai/v1/chat/completions", "Bearer m-key", "mistral-medium-latest"],
    ["https://api.mistral.ai/v1/chat/completions", "Bearer m-key", "mistral-small-latest"],
    ["https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions", "Bearer cf-token", "@cf/openai/gpt-oss-120b"],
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

test("judge models that think: room to finish, and a 'thought it all away' answer is named, not 'empty' (3 Dec, vid_0029/0031)", async () => {
  const seen: { model: string; max: number }[] = [];
  const f = (async (u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    seen.push({ model: body.model, max: body.max_tokens });
    const thinker = seen.length === 1; // spends the whole allowance thinking: no content, finish_reason "length"
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content: thinker ? null : '{"ok":1}' }, finish_reason: thinker ? "length" : "stop" }] }));
  }) as typeof fetch;
  const llm = new LlmClient({ ...cfg, roles: { worker: ["gemini"], judge: ["gemini"] } } as HarnessConfig, { GEMINI_API_KEY: "k" }, f);
  await llm.complete({ role: "judge", maxTokens: 1200, roomToThink: 4096, messages: [{ role: "user", content: "y" }] });
  assert.equal(seen[0].max, 4096, "a provider without a small window gets the room to think");
  assert.match(llm.log[0].status, /answer cut off at max_tokens \(4096\), nothing written: it spent them all thinking/);
  // Groq (small per-minute window, maxPromptTokens) keeps the caller's own allowance: prompt + answer still fit
  const g = new LlmClient({ ...cfg, roles: { worker: ["groq"], judge: ["groq"] } } as HarnessConfig, { GROQ_API_KEY: "k" }, f);
  await g.complete({ role: "judge", maxTokens: 1200, roomToThink: 4096, messages: [{ role: "user", content: "y" }] });
  assert.equal(seen.at(-1)!.max, 1200);
});

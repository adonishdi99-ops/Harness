/** Kobi Explains automation: topics, trending scout, worker/judge loop → run report. Fake LLM + fake feeds, no network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeFetch } from "../src/harness/fake.ts";
import { factsFor, makeKobiVideo } from "../src/harness/kobi.ts";
import { parseEvergreen, scoutTrending, Topics } from "../src/harness/topics.ts";
import { review } from "../src/harness/pipeline.ts";
import { parseFacts } from "../src/validate_scene.ts";

const repo = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(repo, p), "utf8");
const KEYS = { OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", GEMINI_API_KEY: "k" };
const good = JSON.parse(read("fixtures/explainer/api-key.draft.json"));
const verdict = (n: number) => ({ scores: { hook: n, clarity: n, accuracy: n, voice: n, visuals: n, cta: n }, issues: n < 4 ? ["hook is weak"] : [] });
const NOW = new Date("2026-11-26T09:00:00Z");

function sandbox(trendingEvery = 3): string {
  const dir = mkdtempSync(join(tmpdir(), "kobi-"));
  for (const p of ["config", "prompts", "assets", "knowledge"]) cpSync(join(repo, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, "fixtures/explainer"), { recursive: true });
  cpSync(join(repo, "fixtures/explainer/api-key.draft.json"), join(dir, "fixtures/explainer/api-key.draft.json"));
  const cfg = JSON.parse(readFileSync(join(dir, "config/harness.json"), "utf8"));
  cfg.kobi.trendingEvery = trendingEvery;
  writeFileSync(join(dir, "config/harness.json"), JSON.stringify(cfg));
  return dir;
}

const ARTICLE = `<html><body><nav>menu</nav><article><h1>AI tool leaked keys</h1>${"<p>A popular AI coding tool shipped a bug that exposed about 4,000 API keys in public build logs. ".repeat(12)}</p></article><script>x()</script></body></html>`;
const DOCS = `<html><body><main><h1>Removing sensitive data from a repository</h1>${"<p>Removing a file with git rm --cached stops tracking it but keeps it in history. Use git filter-repo to rewrite history, then rotate any exposed secrets. ".repeat(12)}</p></main></body></html>`;
/** Feeds + article by URL; everything else goes to the scripted LLM. */
function routed(llm: typeof fetch): typeof fetch {
  return (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("hn.algolia.com")) return Response.json({ hits: [
      { title: "Who is hiring? (November)", url: "https://example.com/jobs", points: 900, created_at: "2026-11-26T01:00:00Z", objectID: "1" },
      { title: "Popular AI coding tool leaked API keys in build logs", url: "https://example.com/story", points: 640, created_at: "2026-11-26T03:00:00Z", objectID: "2" },
      { title: "A history of typewriters", url: "https://example.com/type", points: 700, created_at: "2026-11-26T02:00:00Z", objectID: "3" },
    ] });
    if (u.includes("dev.to/api")) return Response.json([]);
    if (u === "https://example.com/story") return new Response(ARTICLE, { status: 200 });
    // topic source pages (every evergreen topic now has one): any non-LLM URL gets a docs page
    if (!/openrouter\.ai|api\.groq\.com|generativelanguage\.googleapis\.com|graph\.facebook\.com/.test(u)) return new Response(DOCS, { status: 200 });
    return llm(url as string, init);
  }) as typeof fetch;
}

test("evergreen list parses in order; used topics are skipped", async () => {
  const t = parseEvergreen(read("knowledge/topics/evergreen.md"));
  assert.ok(t.length >= 10);
  assert.equal(t[0].id, "env-files-in-git");
  assert.equal(new Set(t.map((x) => x.id)).size, t.length, "topic ids must be unique");
  const root = sandbox(0), topics = new Topics(root);
  const docs = (async () => new Response("Official docs text. ".repeat(80))) as typeof fetch; // no network in tests
  topics.record(t[0], "vid_0001", "approved");
  assert.equal((await topics.pick({ trendingEvery: 0, fetchImpl: docs }))!.id, t[1].id);
  topics.setStatus("vid_0001", "redo"); // a redo frees the topic again
  assert.equal((await topics.pick({ trendingEvery: 0, fetchImpl: docs }))!.id, t[0].id);
});

test("scout keeps fitting tech stories, drops hiring/off-topic, saves source text", async () => {
  const c = await scoutTrending(routed(fakeFetch({ worker: [], judge: [] })), NOW);
  assert.deepEqual(c.map((x) => x.url), ["https://example.com/story"]);
  const root = sandbox(1);
  const t = (await new Topics(root).pick({ trendingEvery: 1, fetchImpl: routed(fakeFetch({ worker: [], judge: [] })), now: NOW }))!;
  assert.equal(t.kind, "trending");
  assert.match(t.source!.text, /4,000 API keys/);
  assert.doesNotMatch(t.source!.text, /menu|x\(\)/);
  // numbers in the source become allowed facts for that video only
  const base = parseFacts(read("knowledge/facts.md"));
  assert.ok(factsFor(base, t).allowedNumbers.has("4000"));
  assert.ok(!base.allowedNumbers.has("4000"));
});

test("makeKobiVideo: rejected draft gets fixed, judged, voiced (preview) and queued for review", async () => {
  const root = sandbox(0);
  const bad = structuredClone(good); bad.beats.pop(); // no CTA → E2 rejects it
  const llm = fakeFetch({ worker: [bad, good], judge: [verdict(4)] });
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(llm), now: () => NOW }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.topic.id, "env-files-in-git");
  assert.equal(r.worker!.attempts.length, 2);
  assert.match(r.worker!.attempts[0].errors.join(), /E2/);
  assert.equal(r.judge!.status, "scored");
  assert.equal(r.voice!.provider, "fake");
  assert.ok(existsSync(join(root, `runs/${r.id}/draft.json`)) && existsSync(join(root, `runs/${r.id}/scene.json`)));
  assert.equal(new Topics(root).log().done[0].status, "awaiting-review");
  // Adonis says redo → the topic is free again; post → approved
  review({ root, runId: r.id, decision: "redo", reason: "hook too slow" });
  assert.equal(new Topics(root).log().done[0].status, "redo");
  assert.match(readFileSync(join(root, "memory/lessons-learned.md"), "utf8"), /hook too slow/);
});

test("weak judge score → one rewrite with the judge's notes", async () => {
  const root = sandbox(0);
  const llm = fakeFetch({ worker: [good, good], judge: [verdict(2), verdict(5)] });
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(llm), now: () => NOW }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.rewrites, 1);
  assert.equal(r.judge!.status === "scored" && r.judge!.average, 5);
});

test("a worker that never passes the checks fails the run and frees the topic", async () => {
  const root = sandbox(0), bad = structuredClone(good); bad.beats.pop();
  const llm = fakeFetch({ worker: [bad, bad, bad, bad, bad], judge: [] });
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(llm), now: () => NOW }))!;
  assert.equal(r.status, "failed");
  assert.match(r.failure!, /worker failed/);
  assert.equal(new Topics(root).usedIds().has("env-files-in-git"), false);
});

test("sourced evergreen topics carry their docs page as the only source", async () => {
  const t = parseEvergreen("- a | A | angle a | https://docs.example.com/a.md\n- b | B | angle b\n- bad | x | y | not-a-url | extra");
  assert.deepEqual(t.map((x) => [x.id, x.sourceUrl]), [["a", "https://docs.example.com/a.md"], ["b", undefined]]);
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "- a | A | angle a | https://docs.example.com/a.md\n- b | B | angle b\n");
  const docs = `# Skills\n${"Skills are folders with a SKILL.md file that Claude loads when relevant. ".repeat(20)}`;
  const f = (async (url: unknown) => String(url) === "https://docs.example.com/a.md" ? new Response(docs) : new Response("no", { status: 404 })) as typeof fetch;
  const picked = (await new Topics(root).pick({ trendingEvery: 0, fetchImpl: f }))!;
  assert.equal(picked.id, "a");
  assert.equal(picked.source!.site, "docs.example.com");
  assert.match(picked.source!.text, /SKILL\.md/);
  // docs unreachable → that topic waits, the next one is used
  const down = (async () => new Response("", { status: 503 })) as typeof fetch;
  assert.equal((await new Topics(root).pick({ trendingEvery: 0, fetchImpl: down }))!.id, "b");
});

test("WhatsApp alert: template first, text fallback, never breaks a run", async () => {
  const { notify, cleanParam } = await import("../src/harness/whatsapp.ts");
  const cfg = { phoneNumberId: "1", wabaId: "2", apiVersion: "v24.0" };
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const ok = (async (url: unknown, init?: RequestInit) => { sent.push({ url: String(url), body: JSON.parse(String(init!.body)) }); return Response.json({ messages: [{ id: "x" }] }); }) as typeof fetch;
  assert.equal(await notify(cfg, { token: "t", to: "234" }, ["Ready", "line1\nline2", "https://x"], ok), "sent (template)");
  assert.equal(sent[0].url, "https://graph.facebook.com/v24.0/1/messages");
  assert.equal((sent[0].body as { to: string }).to, "234");
  assert.equal(cleanParam("a\nb"), "a · b"); // Meta rejects newlines in template params
  let n = 0;
  const templateFails = (async () => (++n === 1 ? new Response('{"error":"template not approved"}', { status: 400 }) : Response.json({}))) as typeof fetch;
  assert.match(await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], templateFails), /^sent \(text/);
  const down = (async () => new Response("no", { status: 500 })) as typeof fetch;
  assert.match(await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], down), /^failed/);
  assert.equal(await notify(cfg, {}, ["a", "b", "c"], ok), "skipped (WhatsApp not configured)");
});

test("accuracy below 4 forces a rewrite, and fails the run if the rewrite is still inaccurate", async () => {
  const wrong = { scores: { hook: 5, clarity: 5, accuracy: 3, voice: 5, visuals: 5, cta: 5 }, issues: ["git rm --cached does not remove history"] };
  const root = sandbox(0);
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [wrong, verdict(5)] })), now: () => NOW }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.rewrites, 1);
  const root2 = sandbox(0);
  const r2 = (await makeKobiVideo({ root: root2, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [wrong, wrong] })), now: () => NOW }))!;
  assert.equal(r2.status, "failed");
  assert.match(r2.failure!, /accuracy 3\/5/);
});

test("splitNote: plain-words edit vs 'lesson:' lines", async () => {
  const { splitNote } = await import("../src/harness/kobi.ts");
  assert.deepEqual(splitNote("hook is too slow, start with the leak\nlesson: never say force-push removes history"),
    { edit: "hook is too slow, start with the leak", lessons: ["never say force-push removes history"] });
});

test("kobi-edit: revises the reviewed draft, reuses the voice when words don't change, re-voices when they do", async () => {
  const { editKobiVideo } = await import("../src/harness/kobi.ts");
  const { previewVoice } = await import("../src/harness/explainer.ts");
  const root = sandbox(0);
  const first = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good], judge: [verdict(5)] })), now: () => NOW }))!;
  assert.equal(first.status, "awaiting-review", first.failure);
  // the original recording, as the edit workflow would download it
  const vdir = join(root, "orig");
  mkdirSync(vdir);
  const script = good.beats.map((b: { say: string }) => b.say.trim()).join(" ");
  const pv = previewVoice(script);
  writeFileSync(join(vdir, "voice.json"), JSON.stringify(pv.voice)); writeFileSync(join(vdir, "voice.wav"), pv.wav);

  // 1. visual-only edit (a card's code changes, words don't) → voice reused, no TTS
  const visual = structuredClone(good); visual.beats[1].card.lines[0] = "import OpenAI from \"openai\"; // hi";
  let sawEditPrompt = false;
  const llm1 = fakeFetch({ worker: [visual], judge: [verdict(5)] });
  const spy = (async (url: unknown, init?: RequestInit) => { if (String(init?.body ?? "").includes("ADONIS'S EDIT NOTE")) sawEditPrompt = true; return llm1(url as string, init); }) as typeof fetch;
  const e1 = await editKobiVideo({ root, runId: first.id, note: "add a comment on the first code line\nlesson: keep code comments short", voiceDir: vdir, render: false, env: KEYS, fetchImpl: routed(spy), now: () => NOW });
  assert.equal(e1.status, "awaiting-review", e1.failure);
  assert.ok(sawEditPrompt, "the worker got the current draft + note");
  assert.deepEqual(e1.editOf, { runId: first.id, note: "add a comment on the first code line", voiceReused: true });
  assert.equal(e1.voice!.provider, "fake"); // the reused preview recording, not a new one
  assert.equal(JSON.parse(readFileSync(join(root, `runs/${first.id}/report.json`), "utf8")).status, "edited");
  assert.match(readFileSync(join(root, "memory/lessons-learned.md"), "utf8"), /keep code comments short/);

  // 2. words changed → no reuse (preview voice made fresh)
  const reworded = structuredClone(good); reworded.beats[0].say = "So you vibe coded your app and it works. Nice! Before you ship it, check where your API key lives.";
  const e2 = await editKobiVideo({ root, runId: e1.id, note: "tighten the hook", voiceDir: vdir, render: false, preview: true, env: KEYS,
    fetchImpl: routed(fakeFetch({ worker: [reworded], judge: [verdict(5)] })), now: () => NOW });
  assert.equal(e2.status, "awaiting-review", e2.failure);
  assert.equal(e2.editOf!.voiceReused, false);

  // failed runs can't be edited
  await assert.rejects(editKobiVideo({ root, runId: "vid_9999", note: "x", render: false, env: KEYS }), /ENOENT|no such file/);
});

test("stage 2: a WRONG fact forces a rewrite (with the reason) and blocks the video if it stays wrong", async () => {
  const wrongFact = { claims: [{ claim: "force-push removes .env from history", verdict: "contradicted", why: "lab: still in origin's history" }] };
  const fine = { claims: [{ claim: "filter-repo rewrites history", verdict: "supported", why: "source" }] };
  const root = sandbox(0);
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [verdict(5), verdict(5)], check: [wrongFact, fine] })) }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.rewrites, 1);
  assert.equal(r.factCheck?.status === "checked" && r.factCheck.pass, true);
  const root2 = sandbox(0);
  const r2 = (await makeKobiVideo({ root: root2, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [verdict(5), verdict(5)], check: [wrongFact, wrongFact] })) }))!;
  assert.equal(r2.status, "failed");
  assert.match(r2.failure!, /fact-check after rewrite: WRONG: "force-push removes \.env from history"/);
});

test("stage 2: a judge score under the 4.0 bar now fails the run instead of reaching review", async () => {
  // accurate (4) but weak elsewhere: average 3.5
  const meh = { scores: { hook: 3, clarity: 4, accuracy: 4, voice: 3, visuals: 3, cta: 4 }, issues: ["hook is weak"] };
  const root = sandbox(0);
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [meh, meh] })) }))!;
  assert.equal(r.status, "failed");
  assert.match(r.failure!, /under the 4 bar/);
});

test("a second rewrite gets its chance when the first one is still under the bar", async () => {
  const meh = { scores: { hook: 3, clarity: 4, accuracy: 4, voice: 4, visuals: 3, cta: 4 }, issues: ["hook could be punchier"] };
  const root = sandbox(0);
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good, good, good], judge: [meh, meh, verdict(5)] })) }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.rewrites, 2);
});

test("V2.3 restyle: same draft + same recording in another look, no model calls; no recording = clear failure", async () => {
  const { restyleKobiVideo } = await import("../src/harness/kobi.ts");
  const { previewVoice } = await import("../src/harness/explainer.ts");
  const root = sandbox(0);
  const first = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good], judge: [verdict(5)] })), now: () => NOW }))!;
  assert.equal(first.status, "awaiting-review", first.failure);
  const vdir = join(root, "orig"); mkdirSync(vdir);
  const pv = previewVoice(good.beats.map((b: { say: string }) => b.say.trim()).join(" "));
  writeFileSync(join(vdir, "voice.json"), JSON.stringify(pv.voice)); writeFileSync(join(vdir, "voice.wav"), pv.wav);
  let llmCalls = 0;
  const counting = (async (url: unknown, init?: RequestInit) => { if (/openrouter|groq|generativelanguage/.test(String(url))) llmCalls++; return new Response("{}"); }) as typeof fetch;
  const r = await restyleKobiVideo({ root, runId: first.id, look: "paper", voiceDir: vdir, render: false, env: KEYS, fetchImpl: routed(counting), now: () => NOW });
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.look, "paper");
  assert.equal(r.restyleOf, first.id);
  assert.equal(r.editOf?.voiceReused, true);
  assert.equal(llmCalls, 0, "no writer, judge or fact-check calls");
  const none = await restyleKobiVideo({ root, runId: first.id, look: "paper", render: false, env: KEYS, fetchImpl: routed(counting), now: () => NOW });
  assert.equal(none.status, "failed");
  assert.match(none.failure!, /needs .*original recording/);
  await assert.rejects(restyleKobiVideo({ root, runId: first.id, look: "neon", render: false, env: KEYS, now: () => NOW }), /unknown look "neon"/);
});

test("no unjudged videos: if no model can judge, the run fails instead of shipping (vid_0008)", async () => {
  const root = sandbox(0);
  let slept = 0;
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW, sleep: async () => { slept++; },
    fetchImpl: routed(fakeFetch({ worker: [good, good, good], judge: [] })) }))!;
  assert.equal(r.status, "failed");
  assert.match(r.failure!, /judge unavailable.*not shipping an unjudged video/);
});

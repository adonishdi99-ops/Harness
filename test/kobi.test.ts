/** Kobi Explains automation: topics, trending scout, worker/judge loop → run report. Fake LLM + fake feeds, no network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeFetch } from "../src/harness/fake.ts";
import { Store } from "../src/harness/store.ts";
import { demoFor, factsFor, makeKobiVideo, topicBrief, scheduleDue } from "../src/harness/kobi.ts";
import { fetchSourceText, parseEvergreen, scoutTrending, Topics } from "../src/harness/topics.ts";
import { review } from "../src/harness/pipeline.ts";
import { parseFacts } from "../src/validate_scene.ts";

const repo = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(repo, p), "utf8");
const KEYS = { OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", GEMINI_API_KEY: "k" };
const good = JSON.parse(read("fixtures/explainer/api-key.draft.json"));
const verdict = (n: number) => ({ scores: { hook: n, clarity: n, accuracy: n, voice: n, visuals: n, cta: n, save: n }, issues: n < 4 ? ["hook is weak"] : [] });
const NOW = new Date("2026-11-26T09:00:00Z");

function sandbox(trendingEvery = 3): string {
  const dir = mkdtempSync(join(tmpdir(), "kobi-"));
  for (const p of ["config", "prompts", "assets", "knowledge"]) cpSync(join(repo, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, "fixtures/explainer"), { recursive: true });
  cpSync(join(repo, "fixtures/explainer/api-key.draft.json"), join(dir, "fixtures/explainer/api-key.draft.json"));
  // a fixed topic list (not Adonis's real queue, which changes daily); "| long" because the sample draft is ~1 min
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), [
    "## pillar: ai-workflow", "> AI coding habits.",
    "- plan-first | Make Claude plan before it codes | Plan mode first. | https://docs.example.com/plan | long",
    "- git-before-ai | Commit before you let AI edit | Commit first. | https://docs.example.com/git | long",
    "## pillar: ship-safe", "> Security basics.",
    "- env-files-in-git | Your .env file is on GitHub | Rotate leaked keys. | https://docs.example.com/env | long",
  ].join("\n") + "\n");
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

test("evergreen list: pillars rotate (least recently used first); inside a pillar order = priority; redo frees a topic", async () => {
  const t = parseEvergreen(read("knowledge/topics/evergreen.md"));
  assert.ok(t.length >= 10);
  assert.equal(new Set(t.map((x) => x.id)).size, t.length, "topic ids must be unique");
  assert.ok(t.every((x) => x.sourceUrl), "every topic has an official source (kobi.requireSource)");
  const root = sandbox(0), topics = new Topics(root);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), [
    "## pillar: alpha", "- a1 | A1 | x | https://d.example.com/a1", "- a2 | A2 | x | https://d.example.com/a2",
    "## pillar: beta", "- b1 | B1 | x | https://d.example.com/b1",
    "## pillar: gamma", "- g1 | G1 | x | https://d.example.com/g1",
  ].join("\n"));
  const docs = (async () => new Response("Official docs text. ".repeat(80))) as typeof fetch; // no network in tests
  const next = async () => (await topics.pick({ trendingEvery: 0, fetchImpl: docs }))!;
  const day = (n: number) => new Date(Date.UTC(2026, 10, n));
  const first = await next();
  assert.deepEqual([first.id, first.pillar], ["a1", "alpha"]);
  topics.record(first, "vid_0001", "approved", day(1));
  assert.equal((await next()).id, "b1"); // alpha was just used: beta's turn, not a2
  topics.record(await next(), "vid_0002", "approved", day(2));
  topics.record(await next(), "vid_0003", "approved", day(3)); // gamma
  assert.equal((await next()).id, "a2"); // back to alpha, its next topic
  assert.deepEqual(topics.pillarOrder(), ["alpha", "beta", "gamma"]);
  assert.equal(topics.log().done[0].pillar, "alpha");
  topics.setStatus("vid_0001", "redo"); // a redo frees the topic again
  assert.equal((await next()).id, "a1");
  // a pillar with nothing left is skipped, a failed run doesn't count as using its pillar
  topics.record({ id: "a2", title: "A2", angle: "x", kind: "evergreen", pillar: "alpha" }, "vid_0004", "failed", day(4));
  assert.equal((await next()).id, "a1");
});

test("a topic that failed twice in 3 days rests: the next one gets the slot; pin, redo and an empty queue still make it", async () => {
  const root = sandbox(0), topics = new Topics(root);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), [
    "## pillar: alpha", "- a1 | A1 | x | https://d.example.com/a1", "- a2 | A2 | x | https://d.example.com/a2",
    "## pillar: beta", "- b1 | B1 | x | https://d.example.com/b1",
  ].join("\n"));
  const docs = (async () => new Response("Official docs text. ".repeat(80))) as typeof fetch;
  const at = (h: number) => new Date(Date.UTC(2026, 11, 21, h));
  const next = async (now: Date, topicId?: string) => (await topics.pick({ trendingEvery: 0, fetchImpl: docs, now, topicId }))?.id;
  const a1 = { id: "a1", title: "A1", angle: "x", kind: "evergreen" as const, pillar: "alpha" };
  topics.record(a1, "vid_0001", "failed", at(1));
  assert.equal(await next(at(2)), "a1", "one failure: another try");
  topics.record(a1, "vid_0002", "failed", at(3));
  assert.equal(await next(at(4)), "a2", "two failures: it rests, its pillar's next topic goes");
  assert.deepEqual(topics.upcoming(8, undefined, at(4)).map((t) => t.id), ["a2", "b1"], "the WhatsApp queue shows the same order");
  assert.equal(await next(at(4), "a1"), "a1", "redo still makes it");
  assert.equal(await next(at(1 + 72)), "a1", "back once the failures are 3 days old");
  topics.setPinned(["a1"]);
  assert.equal(await next(at(4)), "a1", "pinned still goes first");
  topics.record({ ...a1, id: "a2" }, "vid_0003", "approved", at(4));
  topics.record({ ...a1, id: "b1", pillar: "beta" }, "vid_0004", "approved", at(5));
  assert.equal(await next(at(6)), "a1", "nothing else left: better another go than no video");
});

test("topic line format: several URLs, | list, #section; a list topic with a bad link is dropped", () => {
  const t = parseEvergreen([
    "- one | One | angle | https://a.example.com/x.md#some-part",
    "## pillar: free-tools",
    "- many | Many | angle | https://a.example.com/1 https://github.com/o/r | list",
    "- nolink | No link | angle | list-without-urls | list",
    "- badlist | Bad | angle | https://ok.example.com not-a-url | list",
    "- weird | W | angle | https://a.example.com | extra",
  ].join("\n"));
  assert.deepEqual(t.map((x) => x.id), ["one", "many"]);
  assert.equal(t[0].pillar, "general");
  assert.deepEqual([t[1].pillar, t[1].format, t[1].sourceUrls], ["free-tools", "list", ["https://a.example.com/1", "https://github.com/o/r"]]);
});

const ghFetch = (repo: Record<string, unknown>, readme = "# Tool\n" + "A local tool that turns text into speech. ".repeat(40)) => {
  const calls: string[] = [];
  const f = (async (url: unknown, init?: RequestInit) => {
    const u = String(url); calls.push(`${u} ${(init?.headers as Record<string, string>)?.accept ?? ""}`);
    if (u === "https://api.github.com/repos/o/tool") return Response.json({ full_name: "o/tool", description: "Local text to speech", archived: false,
      pushed_at: "2026-11-20T10:00:00Z", license: { spdx_id: "Apache-2.0" }, stargazers_count: 12345, ...repo });
    if (u === "https://api.github.com/repos/o/tool/readme") return new Response(readme);
    if (u === "https://docs.example.com/page.md") return new Response("# Intro\nSee [the setup](#setup).\n" + "Filler text. ".repeat(100) + "\n## Setup\n" + "Install it with one command. ".repeat(60));
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { f, calls };
};

test("GitHub repo sources: licence + last push from the API, README text; archived or stale repos are refused", async () => {
  const now = new Date("2026-11-28T00:00:00Z");
  const { f, calls } = ghFetch({});
  const text = await fetchSourceText("https://github.com/o/tool", f, { now });
  assert.match(text, /licence Apache-2\.0; archived: no; last push 2026-11/);
  assert.match(text, /turns text into speech/);
  assert.doesNotMatch(text, /12345/, "star counts change daily: never part of the source (they'd become allowed numbers)");
  assert.ok(calls.some((c) => c.includes("/readme") && c.includes("vnd.github.raw")));
  await assert.rejects(fetchSourceText("https://github.com/o/tool", ghFetch({ archived: true }).f, { now }), /archived/);
  await assert.rejects(fetchSourceText("https://github.com/o/tool", ghFetch({ pushed_at: "2025-06-01T00:00:00Z" }).f, { now }), /no push in over a year/);
});

test("#section starts the source at that heading (not at an earlier link to it); a missing section makes the topic wait", async () => {
  const { f } = ghFetch({});
  const text = await fetchSourceText("https://docs.example.com/page.md#setup", f);
  assert.match(text.slice(0, 20), /^## Setup/);
  await assert.rejects(fetchSourceText("https://docs.example.com/page.md#gone-now", f), /section "#gone-now" not found/);
});

test("several sources: each page labelled, text budget shared; one dead page makes the whole topic wait", async () => {
  const { f } = ghFetch({});
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), [
    "## pillar: free-tools",
    "- voices | Free voices | angle | https://docs.example.com/page.md#setup https://github.com/o/tool | list",
    "- dead | Dead | angle | https://github.com/o/tool https://docs.example.com/missing | list",
  ].join("\n"));
  const topics = new Topics(root);
  const t = (await topics.pick({ trendingEvery: 0, fetchImpl: f, now: new Date("2026-11-28T00:00:00Z") }))!;
  assert.equal(t.id, "voices");
  assert.equal(t.format, "list");
  assert.deepEqual(t.sources!.map((x) => x.site), ["docs.example.com", "github.com"]);
  assert.match(t.source!.text, /=== SOURCE 1: https:\/\/docs\.example\.com\/page\.md#setup ===/);
  assert.match(t.source!.text, /=== SOURCE 2: https:\/\/github\.com\/o\/tool ===/);
  assert.ok(t.source!.text.length <= 12000 + 200);
  topics.record(t, "vid_0001", "approved");
  assert.equal(await topics.pick({ trendingEvery: 0, fetchImpl: f, now: new Date("2026-11-28T00:00:00Z") }), undefined, "the dead-link topic waits");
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
  // first pillar (ai-workflow), first topic in it
  assert.equal(r.topic.id, "plan-first");
  assert.equal(r.topic.pillar, "ai-workflow");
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
  assert.equal(new Topics(root).usedIds().has(r.topic.id), false);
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
  assert.equal(await notify(cfg, { token: "t", to: "234" }, ["Ready", "line1\nline2", "https://x"], ok), "sent (template harness_review_notice)");
  assert.equal(sent[0].url, "https://graph.facebook.com/v24.0/1/messages");
  assert.equal((sent[0].body as { to: string }).to, "234");
  assert.equal(cleanParam("a\nb"), "a · b"); // Meta rejects newlines in template params
  assert.equal((sent[0].body as { template: { name: string } }).template.name, "harness_review_notice", "the utility notice goes first");
  // the new notice still in Meta's review → the old approved template goes out instead
  const tried: string[] = [];
  const firstPending = (async (_u: unknown, init?: RequestInit) => {
    const name = (JSON.parse(String(init!.body)) as { template: { name: string } }).template.name; tried.push(name);
    return name === "harness_review_notice" ? new Response('{"error":"template not approved"}', { status: 400 }) : Response.json({ messages: [{ id: "y" }] });
  }) as typeof fetch;
  assert.equal(await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], firstPending), "sent (template video_ready)");
  assert.deepEqual(tried, ["harness_review_notice", "video_ready"]);
  let n = 0;
  const templateFails = (async () => (++n <= 2 ? new Response('{"error":"template not approved"}', { status: 400 }) : Response.json({}))) as typeof fetch;
  assert.match(await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], templateFails), /^sent \(text/);
  const down = (async () => new Response("no", { status: 500 })) as typeof fetch;
  assert.match(await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], down), /^failed/);
  assert.equal(await notify(cfg, {}, ["a", "b", "c"], ok), "skipped (WhatsApp not configured)");
});

test("WhatsApp templates follow Meta's format rules (else review rejects them)", async () => {
  const { TEMPLATES } = await import("../src/harness/whatsapp.ts");
  assert.equal(new Set(TEMPLATES.map((t) => t.name)).size, TEMPLATES.length);
  for (const t of TEMPLATES) {
    assert.match(t.name, /^[a-z0-9_]{1,512}$/, t.name);
    const vars = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    assert.deepEqual(vars, vars.map((_, i) => i + 1), `${t.name}: variables in order {{1}}, {{2}}…`);
    assert.equal(t.example.length, vars.length, `${t.name}: one example per variable`);
    assert.doesNotMatch(t.body.trim(), /^\{\{|\}\}$/, `${t.name}: can't start or end with a variable`);
    assert.ok(t.body.length <= 1024, `${t.name}: body ≤ 1024 chars`);
  }
});

test("accuracy below 4 forces a rewrite, and fails the run if the rewrite is still inaccurate", async () => {
  const wrong = { scores: { hook: 5, clarity: 5, accuracy: 3, voice: 5, visuals: 5, cta: 5, save: 5 }, issues: ["git rm --cached does not remove history"] };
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
  const meh = { scores: { hook: 3, clarity: 4, accuracy: 4, voice: 3, visuals: 3, cta: 4, save: 4 }, issues: ["hook is weak"] };
  const root = sandbox(0);
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good, good], judge: [meh, meh] })) }))!;
  assert.equal(r.status, "failed");
  assert.match(r.failure!, /under the 4 bar/);
});

test("a second rewrite gets its chance when the first one is still under the bar", async () => {
  const meh = { scores: { hook: 3, clarity: 4, accuracy: 4, voice: 4, visuals: 3, cta: 4, save: 4 }, issues: ["hook could be punchier"] };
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

test("topic flags: | countdown and | parts", () => {
  const t = parseEvergreen("- a | A | angle | https://e.com/a | countdown\n- b | B | angle | https://e.com/b | parts\n- c | C | angle | https://e.com/c | sequel");
  assert.deepEqual(t.map((x) => [x.id, x.format]), [["a", "countdown"], ["b", "parts"]]);
});

test("a 'parts' topic makes Part 1 and Part 2 in one run: linked, Part 2's writer sees Part 1, both badged", async () => {
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "## pillar: ship-safe\n- key-leak | Your API key is public | angle | https://docs.example.com/keys | parts\n");
  const p1 = structuredClone(good), p2 = structuredClone(good);
  const last = p1.beats[p1.beats.length - 1];
  last.say = "That's the leak. In part two, I'll show you how to move the key to a server route.";
  last.card = { kind: "cta", action: "follow", text: "Part 2: the fix. Follow!" }; last.keys = [];
  p2.beats[0].say = "In part one, we saw your API key sitting in the browser. Today, let's move it somewhere safe."; // recap replaces the hook (≤ 28 words a beat, E10)
  const prompts: string[] = [];
  const llm = fakeFetch({ worker: [p1, p2], judge: [verdict(5), verdict(5)] });
  const spy = (async (u: unknown, init?: RequestInit) => { if (init?.body) prompts.push(String(init.body)); return llm(u as string, init); }) as typeof fetch;
  const r2 = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(spy), now: () => NOW }))!;
  assert.equal(r2.status, "awaiting-review", r2.failure);
  const r1 = JSON.parse(readFileSync(join(root, "runs/vid_0001/report.json"), "utf8"));
  assert.equal(r1.status, "awaiting-review");
  assert.deepEqual([r1.series.part, r2.series!.part, r1.series.group === r2.series!.group], [1, 2, true]);
  const writerPrompts = prompts.filter((b) => /FORMAT: PART/.test(b));
  assert.match(writerPrompts[0], /FORMAT: PART 1 OF 2/);
  assert.match(writerPrompts.at(-1)!, /FORMAT: PART 2 OF 2[\s\S]*PART 1 SAID[\s\S]*In part two, I'll show you/);
  const scene2 = JSON.parse(readFileSync(join(root, `runs/${r2.id}/scene.json`), "utf8"));
  assert.deepEqual(scene2.part, { n: 2, of: 2 });
});

test("schedule: a video is due while today's count (Lagos day; no edits, no failed runs) is under perDay", () => {
  const root = sandbox(0);
  const cfgPath = join(root, "config/harness.json"), cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  const now = new Date("2026-11-30T14:00:00Z"); // 15:00 Lagos
  const run = (id: string, createdAt: string, extra: object = {}) => {
    mkdirSync(join(root, "runs", id), { recursive: true });
    writeFileSync(join(root, "runs", id, "report.json"), JSON.stringify({ id, project: "kobi", status: "awaiting-review", createdAt, topic: { id: "t", title: "t", kind: "evergreen" }, ...extra }));
  };
  cfg.kobi.schedule = { enabled: false, perDay: 2, timezone: "Africa/Lagos" }; writeFileSync(cfgPath, JSON.stringify(cfg));
  assert.match(scheduleDue(root, now).why, /schedule is off/);
  cfg.kobi.schedule.enabled = true; writeFileSync(cfgPath, JSON.stringify(cfg));
  assert.deepEqual(scheduleDue(root, now), { due: true, why: "0 of 2 videos made today" });
  run("vid_0001", "2026-11-29T23:30:00Z");                   // 00:30 Lagos on the 30th: today
  run("vid_0002", "2026-11-30T09:00:00Z", { status: "failed" }); // failed: doesn't count
  run("vid_0003", "2026-11-30T10:00:00Z", { editOf: { runId: "vid_0001", note: "", voiceReused: true } }); // an edit: doesn't count
  run("vid_0004", "2026-11-29T22:00:00Z");                   // 23:00 Lagos on the 29th: yesterday
  assert.deepEqual(scheduleDue(root, now), { due: true, why: "1 of 2 videos made today" });
  run("vid_0005", "2026-11-30T11:30:00Z");
  assert.deepEqual(scheduleDue(root, now), { due: false, why: "today's 2 videos are made" });
});

test("each topic has its own length; the day's slot (1st ~1 min, 2nd 30–45 s) picks a topic that fits; the writer is told which", async () => {
  const root = sandbox(0), prompts: string[] = [];
  // pillar a would go first, but its topic is short; the day's 1st slot prefers ~1 min, so b's long topic goes first
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "## pillar: a\n- one | One | angle | https://docs.example.com/1 | short\n## pillar: b\n- two | Two | angle | https://docs.example.com/2 | long\n");
  const shortDraft = structuredClone(good);
  // trim to a short script: drop the middle beats but keep hook + CTA
  shortDraft.beats = [shortDraft.beats[0], shortDraft.beats[1], shortDraft.beats[2], shortDraft.beats[shortDraft.beats.length - 1]];
  const llm = fakeFetch({ worker: [good, shortDraft], judge: [verdict(5), verdict(5)] });
  const spy = (async (u: unknown, init?: RequestInit) => { if (init?.body) prompts.push(String(init.body)); return llm(u as string, init); }) as typeof fetch;
  const first = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(spy), now: () => NOW }))!;
  assert.equal(first.status, "awaiting-review", first.failure);
  assert.equal(first.topic.id, "two");
  assert.equal(first.length, "long");
  assert.ok(prompts.some((b) => /LENGTH: the ~1 minute video of the day: 145–200 words/.test(b)));
  prompts.length = 0;
  const second = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(spy), now: () => NOW }))!;
  assert.equal(second.topic.id, "one");
  assert.equal(second.length, "short");
  assert.ok(prompts.some((b) => /LENGTH: the SHORT 30–45 second video of the day: 85–115 words/.test(b)));
  assert.equal(second.status, "awaiting-review", second.failure); // 83 spoken words: inside the short budget (E10)
  assert.ok(second.voice!.duration < 45, `short video is ${second.voice!.duration} s`);
});

test("writer: when every model is temporarily overloaded (503), wait once and ask again instead of failing the video", async () => {
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "## pillar: a\n- one | One | angle | https://docs.example.com/1 | long\n");
  const waits: number[] = [];
  // every configured worker model answers 503 once, then the scripted replies
  const workerModels = ["gemini", "groq", "openrouter"].reduce((n, p) => n + (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")).providers[p].models.length), 0);
  const llm = fakeFetch({ failFirst: Array(workerModels).fill(503), worker: [good], judge: [verdict(5)] });
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(llm), now: () => NOW, sleep: async (ms) => { waits.push(ms); } }))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.ok(waits.includes(90_000));
});

test("WhatsApp 'redo' on a failed video: the run remakes exactly that topic, not the next one in line", async () => {
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "## pillar: a\n- first | First | angle | https://docs.example.com/1 | long\n- second | Second | angle | https://docs.example.com/2 | long\n");
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good], judge: [verdict(5)] })), now: () => NOW, topicId: "second" }))!;
  assert.equal(r.topic.id, "second");
  // made meanwhile → nothing to do (no duplicate, not an error)
  assert.equal(await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [good], judge: [verdict(5)] })), now: () => NOW, topicId: "second" }), null);
  await assert.rejects(makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW, topicId: "nope" }), /isn't in knowledge\/topics\/evergreen.md/);
});

test("lengthOf: | long / | short win; countdowns and two-parters ~1 min; one-point topics and 3-item lists short", async () => {
  const { lengthOf } = await import("../src/harness/topics.ts");
  const t = parseEvergreen([
    "- a | A | x | https://e.com/a | countdown", "- b | B | x | https://e.com/b | parts", "- c | C | x | https://e.com/c",
    "- d | D | x | https://e.com/1 https://e.com/2 https://e.com/3 | list", "- e | E | x | https://e.com/1 https://e.com/2 https://e.com/3 https://e.com/4 | list",
    "- f | F | x | https://e.com/f | countdown short", "- g | G | x | https://e.com/g | long", "- h | H | x | https://e.com/h | bogus",
  ].join("\n"));
  assert.deepEqual(t.map((x) => [x.id, lengthOf(x)]), [["a", "long"], ["b", "long"], ["c", "short"], ["d", "short"], ["e", "long"], ["f", "short"], ["g", "long"]]);
});

test("remakeKobiPart: a failed Part 2 is written again from the live Part 1; Part 1 stays as it is (3 Dec)", async () => {
  const { remakeKobiPart } = await import("../src/harness/kobi.ts");
  const root = sandbox(0);
  writeFileSync(join(root, "knowledge/topics/evergreen.md"), "## pillar: ship-safe\n- key-leak | Your API key is public | angle | https://docs.example.com/keys | parts\n");
  const p1 = structuredClone(good), p2 = structuredClone(good);
  const last = p1.beats[p1.beats.length - 1];
  last.say = "That's the leak. In part two, I'll show you how to move the key to a server route.";
  last.card = { kind: "cta", action: "follow", text: "Part 2: the fix. Follow!" }; last.keys = [];
  p2.beats[0].say = "In part one, we saw your API key sitting in the browser. Today, let's move it somewhere safe.";
  await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: routed(fakeFetch({ worker: [p1, p2], judge: [verdict(5), verdict(5)] })), now: () => NOW });
  const rp = join(root, "runs/vid_0002/report.json"), failed = JSON.parse(readFileSync(rp, "utf8"));
  failed.status = "failed"; writeFileSync(rp, JSON.stringify(failed)); // as if the fact-check had blocked it
  await assert.rejects(remakeKobiPart({ root, runId: "vid_0001", render: false, preview: true, env: KEYS, now: () => NOW }), /not a failed Part 2/);
  const prompts: string[] = [], llm = fakeFetch({ worker: [p2], judge: [verdict(5)] });
  const spy = (async (u: unknown, init?: RequestInit) => { if (init?.body) prompts.push(String(init.body)); return llm(u as string, init); }) as typeof fetch;
  const r = await remakeKobiPart({ root, runId: "vid_0002", render: false, preview: true, env: KEYS, fetchImpl: routed(spy), now: () => NOW });
  assert.equal(r.status, "awaiting-review", r.failure);
  assert.equal(r.id, "vid_0003");
  assert.deepEqual(r.series, failed.series, "same group, Part 2");
  assert.match(prompts.filter((b) => /FORMAT: PART/.test(b)).at(-1)!, /FORMAT: PART 2 OF 2[\s\S]*PART 1 SAID[\s\S]*In part two, I'll show you/);
  assert.equal(JSON.parse(readFileSync(join(root, "runs/vid_0001/report.json"), "utf8")).status, "awaiting-review", "Part 1 untouched");
  await assert.rejects(remakeKobiPart({ root, runId: "vid_0002", render: false, preview: true, env: KEYS, now: () => NOW }), /already has a live video \(vid_0003\)/);
});

test("22 Dec: a rewrite revises the draft the judge read (not a new script), and a failed script is kept", async () => {
  const root = sandbox(0), asked: string[] = [];
  const llm = routed(fakeFetch({ worker: [good, good, good], judge: [verdict(2), verdict(2), verdict(2)] }));
  const spy = (async (u: unknown, i?: RequestInit) => { if (i?.body) asked.push(String(i.body)); return llm(u as string, i); }) as typeof fetch;
  const r = (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, fetchImpl: spy, now: () => NOW }))!;
  assert.equal(r.status, "failed");
  const rewrites = asked.filter((b) => b.includes("EDITOR FEEDBACK"));
  assert.equal(rewrites.length, 2);
  for (const b of rewrites) assert.ok(b.includes("YOUR LAST VERSION") && !b.includes("EXAMPLE DRAFT"), "it sees its own draft instead of the example");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "runs", r.id, "rejected-draft.json"), "utf8")).beats[0].say, good.beats[0].say);
});

test("22 Dec: a script that fails its reviews gives the slot to one other topic in the same run", async () => {
  const root = sandbox(0);
  const go = (judge: unknown[], extra = {}) => makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW, nextOnFail: true, ...extra,
    fetchImpl: routed(fakeFetch({ worker: Array(6).fill(good), judge: judge as never })) });
  const r = (await go([verdict(2), verdict(2), verdict(2), verdict(5)]))!;
  assert.equal(r.status, "awaiting-review", r.failure);
  const runs = readdirSync(join(root, "runs")).filter((x) => x.startsWith("vid_")).map((x) => JSON.parse(readFileSync(join(root, "runs", x, "report.json"), "utf8")));
  assert.deepEqual(runs.map((x) => x.status), ["failed", "awaiting-review"]);
  assert.notEqual(runs[0].topic.id, runs[1].topic.id);
  // a "redo" of one topic never wanders off to another
  const redo = (await go([verdict(2), verdict(2), verdict(2), verdict(5)], { topicId: runs[0].topic.id }))!;
  assert.equal(redo.status, "failed"); assert.equal(redo.topic.id, runs[0].topic.id);
});

test("a topic with its own demo is told to use it; others aren't", () => {
  assert.equal(demoFor({ title: "Your light grey text is hard to read", angle: "" }), "contrast");
  assert.equal(demoFor({ title: "Error messages that leak", angle: "" }), "error-message");
  assert.equal(demoFor({ title: "Commit before AI edits", angle: "Commit first." }), undefined);
  assert.match(topicBrief({ id: "x", title: "Check contrast", angle: "a", kind: "evergreen" }), /SHOW IT: .*"what":"contrast"/);
});

test("hook round: the judge's pick replaces beat 1, broken options are dropped, and a failed round keeps the writer's own", async () => {
  const opening = (say: string, title = "Your API key is out") => ({ say, card: { kind: "hook", title }, keys: ["key"] });
  const go = async (hooks: unknown[]) => { const root = sandbox(0); return { root, r: (await makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW,
    fetchImpl: routed(fakeFetch({ worker: [good], judge: [verdict(5)], hooks })) }))! }; };
  const a = await go([{ hooks: [opening("Your API key costs 900 dollars a day."), opening("You shipped your API key. To everyone."), opening("x")] }, { best: 2, why: "a real moment" }]);
  assert.equal(a.r.status, "awaiting-review", a.r.failure);
  assert.equal(a.r.hook!.options.length, 2, "an invented number and a one-word line never reach the vote");
  assert.equal(a.r.hook!.picked, 1);
  const beats = JSON.parse(readFileSync(join(a.root, "runs", a.r.id, "draft.json"), "utf8")).beats;
  assert.equal(beats[0].say, "You shipped your API key. To everyone.");
  assert.equal(beats[1].say, good.beats[1].say, "the rest of the script is untouched");
  // broken JSON is asked for once more, and one unreadable opening doesn't lose the others (vid_0100)
  const again = await go(['{"hooks":[{"say":"You shipped', { hooks: [{ card: 1 }, opening("You shipped your API key. To everyone.")] }, { best: 2, why: "ok" }]);
  assert.equal(again.r.hook?.picked, 1);
  assert.equal(again.r.hook?.options.length, 2);
  for (const bad of [["not json"], [{ hooks: [opening("You shipped your API key. To everyone.")] }, { best: 9 }]]) {
    const b = await go(bad);
    assert.equal(b.r.status, "awaiting-review", b.r.failure); assert.equal(b.r.hook, undefined);
  }
});

test("a topic left in-progress by a killed run is free again after 90 minutes", () => {
  const root = mkdtempSync(join(tmpdir(), "topics-")), t = new Topics(root), at = new Date("2026-12-22T16:41:00Z");
  t.record({ id: "x", title: "X", angle: "a", kind: "evergreen" }, "vid_0102", "in-progress", at);
  assert.ok(t.usedIds(new Date("2026-12-22T17:30:00Z")).has("x"), "a run may still be working on it");
  assert.ok(!t.usedIds(new Date("2026-12-22T18:15:00Z")).has("x"));
});

// ---------------------------------------------------------------- learning (26 Dec): what one run gets wrong reaches the next

test("mistakes: Kobi's E checks each get their own tally; the old mixed 'other' bucket never reaches the writer", () => {
  const st = new Store(sandbox(0));
  mkdirSync(st.p("memory"), { recursive: true });
  st.writeJson("memory/mistakes.json", { other: { count: 757, last: "E1: something old" }, json: { count: 1, last: "json: bad comma" } }); // the real file's shape
  st.recordMistakes(['E2: beat 1: key "agent skills" is not a word in its "say" line', 'E2: beat 4: key "deploy" is not a word in its "say" line', "E10: the script has 129 spoken words", "V3: read its notes out loud"]);
  const m = st.readJson<Record<string, { count: number; examples?: string[] }>>("memory/mistakes.json");
  assert.deepEqual([m.E2.count, m.E10.count, m.V3.count, m.other.count], [2, 1, 1, 757]);
  assert.equal(m.E2.examples!.length, 1, "the same mistake in another beat is one example, not two");
  const told = st.topMistakes();
  assert.match(told, /^- E2 \(failed 2×\), e\.g\. beat 4: key "deploy"/);
  assert.match(told, /json \(failed 1×\), e\.g\. bad comma/, "an entry from the old file still reads");
  assert.doesNotMatch(told, /other|something old/);
});

test("rejections: most common reason first, old ones fade out, and the note stays small enough for Groq", () => {
  const st = new Store(sandbox(0));
  assert.equal(st.topRejections(), "");
  const at = NOW.toISOString(), long = "x".repeat(900);
  st.recordRejection({ at, run: "vid_x", topic: "t", by: "judge", why: ["save"], notes: [] });
  assert.match(st.topRejections(), /nothing worth saving.*\(1 of the last 1 rejections\)$/, "a low score without a comment is kept");
  for (let i = 0; i < 30; i++) st.recordRejection({ at, run: `vid_${i}`, topic: "t", by: "judge", why: ["hook"], notes: [`Hook is flat ${long}`] });
  for (let i = 30; i < 65; i++) st.recordRejection({ at, run: `vid_${i}`, topic: "t", by: "fact-check", why: ["unsupported"], notes: [`not in the source: "claim ${i}" ${long}`] });
  const kept = st.readJson<{ run: string }[]>("memory/rejections.json");
  assert.deepEqual([kept.length, kept[0].run], [40, "vid_25"]);
  const told = st.topRejections();
  assert.match(told, /^- FACT-CHECK: said something the source doesn't say.*\(35 of the last 40 rejections\), e\.g\. not in the source: "claim 64"/);
  assert.match(told, /JUDGE: weak hook.*\(5 of the last 40/);
  assert.ok(told.length < 2000, `${told.length} characters`);
});

test("learning loop: a fact the check rejects in one video is in the prompt of the NEXT video's writer", async () => {
  const wrong = { claims: [{ claim: "force-push removes .env from history", verdict: "contradicted", why: "lab: still there" }] };
  const meh = { scores: { hook: 3, clarity: 4, accuracy: 4, voice: 3, visuals: 3, cta: 4, save: 4 }, issues: ["Hook is weak"] };
  const root = sandbox(0), sent: string[] = [];
  const spy = (llm: typeof fetch): typeof fetch => (async (u: unknown, init?: RequestInit) => { sent.push(String(init?.body ?? "")); return llm(u as string, init); }) as typeof fetch;
  const run = (script: Parameters<typeof fakeFetch>[0]) => makeKobiVideo({ root, render: false, preview: true, env: KEYS, now: () => NOW, fetchImpl: routed(spy(fakeFetch(script))) });
  const a = (await run({ worker: [good, good], judge: [meh, meh], check: [wrong, wrong] }))!;
  assert.equal(a.status, "failed");
  assert.equal(a.judge?.status === "scored" && a.judge.scores.hook, 3, "the scores behind a rejection are kept");
  assert.doesNotMatch(sent.find((b) => b.includes("Return the draft JSON for this topic now."))!, /WHY REVIEWERS/, "nothing to learn from before the first video");
  assert.doesNotMatch(sent.find((b) => b.includes("EDITOR FEEDBACK ON YOUR LAST VERSION"))!, /WHY REVIEWERS/, "a rewrite gets its own feedback, not its own rejection as another topic's");
  sent.length = 0;
  await run({ worker: [good], judge: [verdict(5)] });
  const first = sent.find((b) => b.includes("Return the draft JSON for this topic now."))!;
  assert.match(first, /WHY REVIEWERS TURNED DOWN RECENT SCRIPTS/);
  assert.match(first, /FACT-CHECK: got it wrong/);
  assert.match(first, /force-push removes \.env from history/);
  assert.match(first, /JUDGE: weak hook/);
});

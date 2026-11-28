/** Topic scout: collect → filter → one (scripted fake) model call → WhatsApp → "add 1 3". No network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeFetch } from "../src/harness/fake.ts";
import { acceptAsked, acceptIdeas, collect, freshOnly, githubRepos, ideasMessage, insertTopic, parseChangelog, pillarNotes, Scout, type Idea } from "../src/harness/scout.ts";
import { parseEvergreen, Topics } from "../src/harness/topics.ts";
import { handleCommand, parseRules } from "../src/harness/wa-command.ts";

const repo = new URL("..", import.meta.url).pathname;
const NOW = new Date("2026-11-30T08:00:00Z");
const TOPICS = [
  "## pillar: free-tools", "> Free alternatives to paid tools.",
  "- free-voice-ai | Free voices | angle | https://github.com/o/voice | list",
  "## pillar: skills-plugins", "> Claude skills and plugins.",
  "- claude-skills | What are skills | angle | https://docs.example.com/skills",
  "- claude-md | CLAUDE.md | angle | https://docs.example.com/memory",
  "",
].join("\n");

function sandbox(): string {
  const dir = mkdtempSync(join(tmpdir(), "scout-"));
  for (const p of ["config", "prompts"]) cpSync(join(repo, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  mkdirSync(join(dir, "memory"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), TOPICS);
  return dir;
}

const CHANGELOG = "# Changelog\n\n## 2.1.332\n\n- Added skills from MCP servers (beta). They show as `server:skill` in the `/` menu\n- Fixed a crash\n\n## 2.1.331\n\n- Added a hook event\n\n## 2.1.330\n\n- Fixed things\n\n## 2.1.329\n\n- Added old stuff\n" + "- Changed filler line for length.\n".repeat(60);
const README = "# NewTool\n" + "NewTool is a free, local app that turns your notes into a website. MIT licensed. ".repeat(20);

/** Every feed the scout reads, plus a scripted model behind the LLM URLs. */
function feeds(llm: typeof fetch, calls: string[] = []): typeof fetch {
  return (async (url: unknown, init?: RequestInit) => {
    const u = String(url); calls.push(u);
    if (u.startsWith("https://raw.githubusercontent.com/anthropics/claude-code/")) return new Response(CHANGELOG);
    if (u === "https://api.github.com/repos/anthropics/skills/contents/skills") return Response.json([{ name: "frontend-design", type: "dir" }, { name: "README.md", type: "file" }]);
    if (u.startsWith("https://raw.githubusercontent.com/anthropics/skills/")) return new Response("---\nname: frontend-design\n---\n" + "Guidance for distinctive design. ".repeat(40));
    if (u.startsWith("https://api.github.com/search/repositories")) return Response.json({ items: u.includes("self-hosted")
      ? [{ html_url: "https://github.com/new/tool", full_name: "new/tool", description: "Notes to website", license: { spdx_id: "MIT" } },
         { html_url: "https://github.com/nolicence/tool", full_name: "nolicence/tool", description: "x", license: null },
         { html_url: "https://github.com/o/voice", full_name: "o/voice", description: "already a topic", license: { spdx_id: "MIT" } }]
      : [] });
    if (u.startsWith("https://hn.algolia.com/")) return Response.json({ hits: [{ title: "Show HN: Dead tool", url: "https://github.com/dead/tool" }, { title: "Show HN: a blog", url: "https://blog.example.com/x" }] });
    if (u === "https://api.github.com/repos/new/tool") return Response.json({ full_name: "new/tool", description: "Notes to website", archived: false, pushed_at: "2026-11-25T00:00:00Z", license: { spdx_id: "MIT" } });
    if (u === "https://api.github.com/repos/new/tool/readme") return new Response(README);
    if (u === "https://api.github.com/repos/dead/tool") return Response.json({ full_name: "dead/tool", archived: true, pushed_at: "2024-01-01T00:00:00Z", license: { spdx_id: "MIT" } });
    return llm(url as string, init);
  }) as typeof fetch;
}

test("changelog: versions newer than the last one seen, 'Added' lines only; first run takes the newest 3", () => {
  assert.deepEqual(parseChangelog(CHANGELOG).map((v) => [v.version, v.added.length]), [["2.1.332", 1], ["2.1.331", 1], ["2.1.330", 0]]);
  assert.deepEqual(parseChangelog(CHANGELOG, "2.1.331").map((v) => v.version), ["2.1.332"]);
  assert.deepEqual(parseChangelog(CHANGELOG, "2.1.332"), []);
});

test("freshOnly drops topics already in the list or proposed before, and mixes the sources", () => {
  const topics = parseEvergreen(TOPICS);
  const c = [
    { url: "https://github.com/o/voice/", what: "dup of a topic", from: "github" as const },
    { url: "https://github.com/a/1", what: "", from: "github" as const }, { url: "https://github.com/a/2", what: "", from: "github" as const },
    { url: "https://x.example.com/old", what: "proposed before", from: "skills" as const },
    { url: "https://x.example.com/s1", what: "", from: "skills" as const },
  ];
  const out = freshOnly(c, topics, { history: [{ url: "https://x.example.com/old", id: "old", status: "skipped", at: "" }] });
  assert.deepEqual(out.map((x) => x.url), ["https://github.com/a/1", "https://x.example.com/s1", "https://github.com/a/2"]);
});

test("acceptIdeas: code checks every field the model returns; best 5, unique ids", () => {
  const cands = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ url: `https://e.com/${n}`, what: "", from: "github" as const, excerpt: "" }));
  const idea = (candidate: number, extra: Record<string, unknown> = {}) => ({ candidate, pillar: "free-tools", id: "free-thing", title: `Handy thing ${candidate}`,
    angle: "A local tool that does a useful job, and what its licence allows.", save: 4, why: "useful", ...extra });
  const out = acceptIdeas({ ideas: [
    idea(1, { save: 5 }), idea(2), idea(9), idea(3, { pillar: "made-up" }), idea(4, { save: 3 }), idea(5, { title: "Bad | title" }),
    idea(1, { id: "again" }), idea(6), idea(7), idea(2, { id: "x" }), { nonsense: true },
  ] }, cands, ["free-tools"], new Set(["free-thing"]));
  assert.deepEqual(out.map((i) => i.url), ["https://e.com/1", "https://e.com/2", "https://e.com/6", "https://e.com/7"]);
  assert.deepEqual(out.map((i) => i.n), [1, 2, 3, 4]);
  assert.equal(new Set(out.map((i) => i.id)).size, 4);
  assert.ok(!out.some((i) => i.id === "free-thing"), "an id already in the topic list is never reused");
  assert.deepEqual(acceptIdeas("junk", cands, ["free-tools"], new Set()), []);
  // "free" only when the page says it (live run: a Pro/Max-only feature was called free)
  const paid = [{ url: "https://e.com/easel", what: "", from: "changelog" as const, excerpt: "Added easel, a built-in mod that draws charts, on Pro, Max and Team" },
    { url: "https://e.com/oss", what: "", from: "github" as const, excerpt: "licence MIT. An open-source, free app for notes" }];
  const claimed = acceptIdeas({ ideas: [
    { candidate: 1, pillar: "free-tools", id: "easel", title: "Free charts in Claude Code", angle: "Easel draws charts for you when you ask, built into Claude Code.", save: 5 },
    { candidate: 2, pillar: "free-tools", id: "notes", title: "A free open source notes app", angle: "An MIT-licensed notes app you run yourself, and what it replaces.", save: 5 },
  ] }, paid, ["free-tools"], new Set());
  assert.deepEqual(claimed.map((i) => i.id), ["notes"]);
});

test("insertTopic puts the idea at the end of its pillar (existing topics keep priority)", () => {
  const i: Idea = { n: 1, id: "new-one", title: "New one", angle: "angle text here", pillar: "free-tools", list: true, save: 5, why: "", url: "https://github.com/new/tool" };
  const md = insertTopic(TOPICS, i);
  const t = parseEvergreen(md);
  assert.deepEqual(t.map((x) => x.id), ["free-voice-ai", "new-one", "claude-skills", "claude-md"]);
  assert.deepEqual([t[1].pillar, t[1].format, t[1].sourceUrl], ["free-tools", "list", "https://github.com/new/tool"]);
  assert.match(insertTopic(TOPICS, { ...i, pillar: "clients" }), /## pillar: clients\n- new-one \|/);
  assert.deepEqual(pillarNotes(TOPICS), [{ name: "free-tools", what: "Free alternatives to paid tools." }, { name: "skills-plugins", what: "Claude skills and plugins." }]);
});

test("due: weekly; sooner (after 3 days) when a pillar is low; never while ideas wait for an answer", () => {
  const dir = sandbox(), s = new Scout(dir);
  assert.equal(s.due(NOW).due, true); // never scouted
  assert.deepEqual(s.lowPillars(), ["free-tools"]); // one topic left there
  s.save({ history: [], lastScoutAt: "2026-11-28T08:00:00Z" });
  assert.equal(s.due(NOW).due, false); // 2 days ago, even though free-tools is low
  s.save({ history: [], lastScoutAt: "2026-11-26T08:00:00Z" });
  assert.match(s.due(NOW).why, /running low: free-tools/);
  s.save({ history: [], lastScoutAt: "2026-11-20T08:00:00Z", batch: { at: "2026-11-29T08:00:00Z", ideas: [] } });
  assert.match(s.due(NOW).why, /still waiting/);
});

test("scout run: real-shaped feeds → only loadable, new, licensed candidates reach the model (never Gemini) → ideas saved", async () => {
  const dir = sandbox(), calls: string[] = [];
  const llm = fakeFetch({ worker: [{ ideas: [
    { candidate: 1, pillar: "skills-plugins", id: "skills-from-mcp", title: "Claude Code runs skills from MCP servers now", angle: "New in 2.1.332: skills from MCP servers show up in the slash menu; how to find them.", save: 5, why: "brand new, few know" },
    { candidate: 2, pillar: "skills-plugins", id: "frontend-design", title: "The frontend-design skill", angle: "What Anthropic's frontend-design skill makes Claude do differently.", save: 4, why: "un-slops UI" },
    { candidate: 3, pillar: "free-tools", id: "notes-to-site", title: "Turn notes into a site for free", angle: "NewTool is a free MIT app that turns notes into a website on your machine.", save: 3, why: "meh" },
  ] }], judge: [] });
  const sent: string[] = [];
  const spy = (async (u: unknown, init?: RequestInit) => { sent.push(String(init?.body)); return fake(u as string, init); }) as typeof fetch, fake = llm;
  const r = await new Scout(dir).run({ env: { GEMINI_API_KEY: "k", GROQ_API_KEY: "k" }, fetchImpl: feeds(spy, calls), now: NOW });
  assert.deepEqual(r.ideas.map((i) => i.id), ["skills-from-mcp", "frontend-design"]); // save 3 dropped
  assert.ok(r.ideas[0].url.endsWith("CHANGELOG.md#2-1-332"));
  assert.match(r.message!, /2 new topic ideas[\s\S]*1\) Claude Code runs skills[\s\S]*add 1 2/);
  assert.ok(!calls.some((u) => u.includes("generativelanguage")), "the scout never spends Gemini quota");
  assert.ok(!calls.some((u) => u.includes("api.github.com/repos/nolicence")), "unlicensed repos never get past the search filter");
  // what the model was shown: changelog, the skill, the new licensed repo; no dead repo, no blog, nothing already a topic
  const shown = String(JSON.parse(sent[0]).messages[1].content);
  assert.match(shown, /2\.1\.332 added: Added skills from MCP servers/);
  assert.match(shown, /frontend-design/);
  assert.match(shown, /github\.com\/new\/tool/);
  assert.doesNotMatch(shown, /dead\/tool|blog\.example|github\.com\/o\/voice|nolicence/);
  assert.match(shown, /low on topics: free-tools/);
  assert.ok(calls.includes("https://api.github.com/repos/dead/tool"), "Show HN repos are checked");
  const log = new Scout(dir).log();
  assert.equal(log.lastChangelogVersion, "2.1.332");
  assert.equal(log.batch!.ideas.length, 2);
  assert.deepEqual(log.history.map((h) => h.status), ["proposed", "proposed"]);
  // next week the same pages aren't proposed again, and the changelog starts after 2.1.332
  const again = await new Scout(dir).run({ env: { GROQ_API_KEY: "k" }, fetchImpl: feeds(fakeFetch({ worker: [{ ideas: [] }], judge: [] })), now: new Date("2026-12-08T08:00:00Z") });
  assert.equal(again.ideas.length, 0);
});

test("WhatsApp: 'add 1 3' puts those ideas in the topic list; 'skip' drops the rest; 'ideas' shows them", async () => {
  assert.deepEqual([parseRules("add 1 3")?.action, parseRules("add 1 3")?.text], ["add-topics", "1 3"]);
  assert.equal(parseRules("add 2, 4 and 5")?.text, "2 4 5");
  assert.equal(parseRules("add all")?.text, "all");
  assert.equal(parseRules("skip")?.action, "skip-topics");
  assert.equal(parseRules("ideas")?.action, "ideas");
  assert.equal(parseRules("add a bit more energy to the hook"), null, "normal typing still goes to the model");

  const dir = sandbox(), s = new Scout(dir);
  const idea = (n: number, pillar: string): Idea => ({ n, id: `idea-${n}`, title: `Idea ${n}`, angle: `Angle for idea ${n}, plain words.`, pillar, list: false, save: 5, why: "", url: `https://github.com/i/${n}` });
  const ideas = [idea(1, "free-tools"), idea(2, "skills-plugins"), idea(3, "skills-plugins")];
  s.save({ history: ideas.map((i) => ({ url: i.url, id: i.id, status: "proposed" as const, at: "" })), batch: { at: NOW.toISOString(), ideas } });
  const shown = await handleCommand({ root: dir, text: "ideas", env: {}, now: () => NOW });
  assert.match(shown.reply!, /3 new topic ideas/);
  const bad = await handleCommand({ root: dir, text: "add 7", env: {}, now: () => NOW });
  assert.match(bad.reply!, /no idea 7/);
  const r = await handleCommand({ root: dir, text: "add 1 3", env: {}, now: () => NOW });
  assert.match(r.reply!, /Added 2 topics[\s\S]*Idea 1 \(free-tools\)[\s\S]*Idea 3 \(skills-plugins\)/);
  const t = new Topics(dir).evergreen();
  assert.deepEqual(t.map((x) => x.id), ["free-voice-ai", "idea-1", "claude-skills", "claude-md", "idea-3"]);
  assert.deepEqual(new Scout(dir).log().history.map((h) => h.status), ["added", "skipped", "added"]);
  assert.match((await handleCommand({ root: dir, text: "skip", env: {}, now: () => NOW })).reply!, /no topic ideas waiting/);
  assert.match(readFileSync(join(dir, "knowledge/topics/evergreen.md"), "utf8"), /- idea-3 \| Idea 3 \| Angle for idea 3, plain words\. \| https:\/\/github\.com\/i\/3\n/);
});

test("scout waits out a per-minute 429 once, then asks again (first live run hit Groq's per-minute limit)", async () => {
  const dir = sandbox();
  const llm = fakeFetch({ failFirst: [429, 429, 429], worker: [{ ideas: [
    { candidate: 1, pillar: "skills-plugins", id: "skills-from-mcp", title: "Claude Code runs skills from MCP servers now", angle: "New in 2.1.332: skills from MCP servers show up in the slash menu; how to find them.", save: 5 },
  ] }], judge: [] });
  const waited: number[] = [];
  const r = await new Scout(dir).run({ env: { GROQ_API_KEY: "k" }, fetchImpl: feeds(llm), now: NOW, sleep: async (ms) => { waited.push(ms); } });
  assert.deepEqual(waited, [65_000]);
  assert.equal(r.ideas.length, 1);
  // still failing after the wait → the run fails loudly and nothing is marked as scouted (tomorrow tries again)
  const dir2 = sandbox();
  const always = fakeFetch({ failFirst: Array(20).fill(429), worker: [], judge: [] });
  await assert.rejects(new Scout(dir2).run({ env: { GROQ_API_KEY: "k" }, fetchImpl: feeds(always), now: NOW, sleep: async () => {} }), /429/);
  assert.equal(new Scout(dir2).log().lastScoutAt, undefined);
});

test("githubRepos finds repo links in post text and video descriptions, not GitHub's own pages", () => {
  assert.deepEqual(githubRepos("Code: https://github.com/acme/tool. Docs at https://github.com/features/actions and github.com/x/y; clone https://github.com/acme/tool.git or (https://www.github.com/b/c-d.js/tree/main)"),
    ["https://github.com/acme/tool", "https://github.com/b/c-d.js"]);
});

/** Reddit (OAuth) + YouTube (key) feeds, scripted. */
function demandFeeds(seen: { url: string; init?: RequestInit }[]): typeof fetch {
  return (async (url: unknown, init?: RequestInit) => {
    const u = String(url); seen.push({ url: u, init });
    if (u === "https://www.reddit.com/api/v1/access_token") return Response.json({ access_token: "tok" });
    if (u.startsWith("https://oauth.reddit.com/r/webdev/")) return Response.json({ data: { children: [
      { data: { title: "How do you stop AI sites looking the same?", score: 900, num_comments: 300, permalink: "/r/webdev/comments/1/x/", is_self: true, selftext: "I tried https://github.com/acme/unslop and it helped" } },
      { data: { title: "NSFW thing", score: 5000, num_comments: 1, permalink: "/r/webdev/comments/2/", over_18: true, url: "https://github.com/no/no" } },
      { data: { title: "Weekly thread", score: 4000, num_comments: 1, permalink: "/r/webdev/comments/3/", stickied: true } },
    ] } });
    if (u.startsWith("https://oauth.reddit.com/")) return new Response("", { status: 404 }); // a missing sub is skipped
    if (u.startsWith("https://www.googleapis.com/youtube/v3/search")) return Response.json({ items: u.includes("vibe") ? [{ id: { videoId: "v1" } }] : [] });
    if (u.startsWith("https://www.googleapis.com/youtube/v3/videos")) return Response.json({ items: [
      { id: "v1", snippet: { title: "I built 5 apps with free AI tools", channelTitle: "DevChan", description: "Repo: https://github.com/dev/freekit" }, statistics: { viewCount: "250000" } }] });
    return new Response("off", { status: 503 }); // every other feed is down in this test
  }) as typeof fetch;
}

test("Reddit + YouTube: demand signals for the model, linked GitHub repos become candidates; keys stay out of logs", async () => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const warnings: string[] = [], warn = console.warn;
  console.warn = (m: string) => { warnings.push(String(m)); };
  try {
    const r = await collect({ fetchImpl: demandFeeds(seen), log: { history: [] }, now: NOW,
      env: { REDDIT_CLIENT_ID: "id", REDDIT_CLIENT_SECRET: "secret", YOUTUBE_API_KEY: "SECRET-YT-KEY" } });
    assert.deepEqual(r.signals.map((x) => x.where), ["YouTube (DevChan)", "r/webdev"]); // NSFW + stickied dropped, best first
    assert.equal(r.signals[1].engagement, "900 upvotes, 300 comments");
    assert.deepEqual(r.candidates.map((c) => [c.from, c.url]), [["reddit", "https://github.com/acme/unslop"], ["youtube", "https://github.com/dev/freekit"]]);
    const tok = seen.find((x) => x.url.endsWith("/access_token"))!;
    assert.equal((tok.init!.headers as Record<string, string>).authorization, `Basic ${Buffer.from("id:secret").toString("base64")}`);
    assert.equal(tok.init!.body, "grant_type=client_credentials");
    assert.ok(seen.some((x) => x.url.startsWith("https://oauth.reddit.com/r/ClaudeAI/top?t=week")));
  } finally { console.warn = warn; }
  assert.ok(warnings.length > 0 && !warnings.some((w) => w.includes("SECRET-YT-KEY")), "the YouTube key never appears in logs");
  // no keys → neither is touched (never scraped)
  const none: { url: string }[] = [];
  const r2 = await collect({ fetchImpl: demandFeeds(none), log: { history: [] }, now: NOW, env: {} });
  assert.equal(r2.signals.length, 0);
  assert.ok(!none.some((x) => /reddit\.com|googleapis/.test(x.url)));
});

test("'asked': popular questions with no source are shown as hints, numbers checked by code", () => {
  const sig = [{ title: "Q one", where: "r/webdev", engagement: "9 upvotes", url: "https://www.reddit.com/r/webdev/1", score: 9 },
    { title: "Q two", where: "YouTube (A)", engagement: "1,000 views", url: "https://www.youtube.com/watch?v=a", score: 10 }];
  const a = acceptAsked({ asked: [{ signal: "S2", note: "how to do it" }, { signal: 9 }, { signal: "S2" }, { signal: 1 }] }, sig);
  assert.deepEqual(a.map((x) => x.title), ["Q two", "Q one"]);
  assert.deepEqual(acceptAsked({}, sig), []);
  const idea: Idea = { n: 1, id: "x", title: "X", angle: "angle", pillar: "design", list: false, save: 5, why: "r/webdev keeps asking", url: "https://github.com/a/b" };
  assert.match(ideasMessage([idea], a), /add 1[\s\S]*People are also asking[\s\S]*• Q two \(YouTube \(A\), 1,000 views\)\n   how to do it/);
  assert.doesNotMatch(ideasMessage([idea]), /also asking/);
});

test("a new batch keeps the ideas Adonis hasn't answered yet (first, renumbered)", async () => {
  const dir = sandbox(), s = new Scout(dir);
  const old: Idea = { n: 1, id: "old-idea", title: "Old idea", angle: "An earlier idea still waiting.", pillar: "free-tools", list: false, save: 4, why: "", url: "https://e.com/old" };
  s.save({ history: [{ url: old.url, id: old.id, status: "proposed", at: "" }], batch: { at: "2026-11-20T00:00:00Z", ideas: [old] } });
  const llm = fakeFetch({ worker: [{ ideas: [{ candidate: 1, pillar: "skills-plugins", id: "skills-from-mcp", title: "Claude Code runs skills from MCP servers now", angle: "New in 2.1.332: skills from MCP servers show up in the slash menu; how to find them.", save: 5 }] }], judge: [] });
  const r = await s.run({ env: { GROQ_API_KEY: "k" }, fetchImpl: feeds(llm), now: NOW });
  assert.deepEqual(r.ideas.map((i) => [i.n, i.id]), [[1, "old-idea"], [2, "skills-from-mcp"]]);
  assert.match((await handleCommand({ root: dir, text: "add 1", env: {}, now: () => NOW })).reply!, /Old idea/);
});

test("Gemini is the scout's last resort: only after Groq still fails after the wait (its daily limit, run 3)", async () => {
  const dir = sandbox(), urls: string[] = [];
  const llm = fakeFetch({ failFirst: [429, 429, 429, 429, 429, 429], worker: [{ ideas: [
    { candidate: 1, pillar: "skills-plugins", id: "skills-from-mcp", title: "Claude Code runs skills from MCP servers now", angle: "New in 2.1.332: skills from MCP servers show up in the slash menu; how to find them.", save: 5 },
  ] }], judge: [] });
  const spy = (async (u: unknown, init?: RequestInit) => { urls.push(String(u)); return llm(u as string, init); }) as typeof fetch;
  const r = await new Scout(dir).run({ env: { GROQ_API_KEY: "k", GEMINI_API_KEY: "k" }, fetchImpl: feeds(spy), now: NOW, sleep: async () => {} });
  assert.equal(r.ideas.length, 1);
  assert.equal(urls.filter((u) => u.includes("api.groq.com")).length, 6, "Groq tried twice (both models + fallback model), before and after the wait");
  assert.equal(urls.filter((u) => u.includes("generativelanguage")).length, 1, "then Gemini exactly once");
  assert.ok(urls.findIndex((u) => u.includes("generativelanguage")) > urls.length - 1 - [...urls].reverse().findIndex((u) => u.includes("api.groq.com")));
});

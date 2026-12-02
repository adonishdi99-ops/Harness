/**
 * scout.ts — new topic ideas, so the pillars never run dry. Adonis approves every one on WhatsApp.
 *
 *   1. collect (code, no model): fresh things from places where useful news actually appears
 *        - Claude Code changelog: "Added …" lines from versions released since the last scout
 *        - Anthropic's skills repo: skills not proposed before
 *        - GitHub search: young, fast-growing repos in pillar topics (self-hosted, text-to-speech, mcp, …)
 *        - Hacker News "Show HN" posts that link a GitHub repo
 *        - Reddit (official API, needs Reddit's approval + REDDIT_CLIENT_ID/SECRET) and YouTube (Data API,
 *          YOUTUBE_API_KEY): what people ask and watch this week. These are DEMAND SIGNALS for the model, never
 *          a video's facts; GitHub repos they link become candidates like any other. No keys = skipped.
 *   2. filter (code): drop anything already in the topic list or proposed before; every candidate's page must
 *      load like a real run would (fetchSources: ≥ 800 chars, repos licensed, not archived, pushed this year)
 *   3. one model call (Groq/OpenRouter first; Gemini only as the last resort, since its daily text quota is for the
 *      videos, but one call a week is nothing) turns the survivors into title + angle +
 *      pillar and scores "would people save this?"; code validates every field and keeps the best 5
 *   4. WhatsApp: "5 new topic ideas … reply add 1 3 / add all / skip". Nothing joins the list without "add".
 *
 * When it runs (scoutDue): weekly, or sooner when a pillar is down to its last topic. Never while a batch is
 * still waiting for an answer (for 3 days), so ideas don't pile up unread.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { AllProvidersFailedError, extractJson, LlmClient } from "./llm.ts";
import { fetchSources, slug, Topics, type EvergreenTopic } from "./topics.ts";

type FetchLike = typeof fetch;
export type Candidate = { url: string; what: string; from: "changelog" | "skills" | "github" | "show-hn" | "reddit" | "youtube"; hint?: string };
/** What people are asking/watching this week (Reddit posts, YouTube videos). Context for the model only. */
export type Signal = { title: string; where: string; engagement: string; url: string; score: number };
/** A popular question with no official source yet: shown to Adonis as a hint, never auto-added. */
export type Asked = { title: string; where: string; engagement: string; url: string; note: string };
export type Idea = { n: number; id: string; title: string; angle: string; pillar: string; list: boolean; save: number; why: string; url: string; countdown?: boolean };
export type IdeaLog = {
  lastScoutAt?: string;
  lastChangelogVersion?: string;
  batch?: { at: string; ideas: Idea[]; asked?: Asked[] } | null;
  /** Every URL ever proposed, and what Adonis did with it (never proposed twice). */
  history: { url: string; id: string; status: "proposed" | "added" | "skipped"; at: string }[];
};

const FILE = "memory/topic-ideas.json";
const CHANGELOG = "https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md";
const SKILLS_API = "https://api.github.com/repos/anthropics/skills/contents/skills";
/** GitHub topics worth searching, and the pillar they usually belong to (the model may still choose another). */
export const GITHUB_TOPICS: { topic: string; pillar: string }[] = [
  { topic: "self-hosted", pillar: "free-tools" }, { topic: "text-to-speech", pillar: "free-tools" },
  { topic: "open-source-alternative", pillar: "free-tools" }, { topic: "claude-code", pillar: "skills-plugins" },
  { topic: "mcp-server", pillar: "skills-plugins" }, { topic: "design-system", pillar: "design" },
];
// Kept small on purpose: Groq's free tier counts input + max output against a per-MINUTE token limit, and the
// first live run (2026-11-28) hit it with 10 × 1,500-character excerpts. ~8 × 800 chars ≈ 2k tokens in.
const MAX_CANDIDATES = 8, KEEP = 5, MIN_SAVE = 4, EXCERPT = 800, MAX_SIGNALS = 15, MAX_ASKED = 3;
/** Claims an idea may only make when its page makes them too. */
const CLAIMS = /\b(free|open[- ]source|no cost)\b/gi;
const DAY = 864e5;

const ua = { "user-agent": "kobi-explains-harness" };
const ghHeaders = () => ({ ...ua, accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) });
const getJson = async (f: FetchLike, url: string, headers: Record<string, string> = ua) => {
  let r = await f(url, { headers, signal: AbortSignal.timeout(20000) });
  // a token GitHub rejects: public data works without one (better than silently scouting nothing)
  if (r.status === 401 && headers.authorization) { const { authorization: _a, ...anon } = headers; r = await f(url, { headers: anon, signal: AbortSignal.timeout(20000) }); }
  if (!r.ok) throw new Error(`${redact(url)} → HTTP ${r.status}`);
  return r.json();
};
/** API keys travel in some URLs (YouTube): never print them in logs. */
const redact = (u: string) => u.replace(/([?&](key|access_token)=)[^&]+/gi, "$1***");

/** Subreddits and YouTube searches where this audience asks and learns. Edit freely. */
export const REDDIT_SUBS = ["ClaudeAI", "webdev", "SideProject", "vibecoding", "selfhosted", "freelance"];
export const YOUTUBE_QUERIES = ["claude code", "vibe coding", "web design tips", "free tools for developers"];
const GH_LINK = /https?:\/\/(?:www\.)?github\.com\/([\w-][\w.-]*)\/([\w-][\w.-]*)/g;
/** github.com/owner/repo links in free text (not github.com/features, /orgs, …). */
export function githubRepos(text: string): string[] {
  const skip = /^(features|orgs|topics|sponsors|marketplace|settings|login|about|pricing|apps|site|collections|trending)$/i;
  const out = new Set<string>();
  for (const m of text.matchAll(GH_LINK)) {
    const repo = m[2].replace(/\.git$/i, "").replace(/\.+$/, ""); // "…/tool.git", "…/tool." at the end of a sentence
    if (!skip.test(m[1]) && repo) out.add(`https://github.com/${m[1]}/${repo}`);
  }
  return [...out];
}

// ---------------------------------------------------------------- 1. collect

/** Versions newer than `since` (all of the newest 3 on the first run), and their "Added …" lines. */
export function parseChangelog(md: string, since?: string): { version: string; added: string[] }[] {
  const out: { version: string; added: string[] }[] = [];
  for (const sec of md.split(/^## /m).slice(1)) {
    const version = sec.split("\n")[0].trim();
    if (!/^\d+\.\d+\.\d+$/.test(version)) continue;
    if (since ? version === since : out.length >= 3) break;
    out.push({ version, added: sec.split("\n").filter((l) => /^- Added /.test(l)).map((l) => l.slice(2).trim()) });
  }
  return out;
}

export async function collect(opts: { fetchImpl: FetchLike; log: IdeaLog; now: Date; env?: Record<string, string | undefined> }): Promise<{ candidates: Candidate[]; signals: Signal[]; newestVersion?: string }> {
  const f = opts.fetchImpl, out: Candidate[] = [], signals: Signal[] = [], env = opts.env ?? {};
  let newestVersion: string | undefined;
  const tryIt = async (name: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { console.warn(`scout: ${name} skipped (${(e as Error).message})`); } };

  await tryIt("changelog", async () => {
    const r = await f(CHANGELOG, { headers: ua, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const versions = parseChangelog(await r.text(), opts.log.lastChangelogVersion);
    newestVersion = versions[0]?.version ?? opts.log.lastChangelogVersion;
    // one candidate per version: the page from that version's heading down is the source ("## 2.1.332")
    for (const v of versions.filter((x) => x.added.length))
      out.push({ url: `${CHANGELOG}#${v.version.replace(/\./g, "-")}`, what: `Claude Code ${v.version} added: ${v.added.slice(0, 5).join(" · ")}`.slice(0, 600), from: "changelog", hint: "ai-workflow" });
  });
  await tryIt("skills repo", async () => {
    const list = (await getJson(f, SKILLS_API, ghHeaders())) as { name: string; type: string }[];
    for (const s of list.filter((x) => x.type === "dir"))
      out.push({ url: `https://raw.githubusercontent.com/anthropics/skills/main/skills/${s.name}/SKILL.md`, what: `Anthropic skill "${s.name}"`, from: "skills", hint: "skills-plugins" });
  });
  const since = new Date(opts.now.getTime() - 60 * DAY).toISOString().slice(0, 10);
  for (const g of GITHUB_TOPICS) await tryIt(`GitHub topic ${g.topic}`, async () => {
    const q = encodeURIComponent(`topic:${g.topic} created:>${since} stars:>200 archived:false`);
    const j = (await getJson(f, `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=3`, ghHeaders())) as
      { items: { html_url: string; full_name: string; description?: string | null; license?: unknown }[] };
    for (const it of j.items.filter((x) => x.license)) // no licence = not actually free to use
      out.push({ url: it.html_url, what: `${it.full_name}: ${it.description ?? ""}`.slice(0, 200), from: "github", hint: g.pillar });
  });
  await tryIt("Show HN", async () => {
    const after = Math.floor((opts.now.getTime() - 14 * DAY) / 1000);
    const j = (await getJson(f, `https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=points>100,created_at_i>${after}&hitsPerPage=30`)) as
      { hits: { title: string; url?: string }[] };
    for (const h of j.hits) {
      const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)\/?$/.exec(h.url ?? "");
      if (m) out.push({ url: `https://github.com/${m[1]}/${m[2]}`, what: h.title.slice(0, 200), from: "show-hn" });
    }
  });
  // Reddit: official API only, app-only OAuth. Reddit approves new API access by hand (Responsible Builder
  // Policy, Nov 2025); without approved keys this is skipped, never scraped.
  if (env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET) await tryIt("Reddit", async () => {
    const agent = env.REDDIT_USER_AGENT || "script:kobi-explains-topic-scout:1.0";
    const tr = await f("https://www.reddit.com/api/v1/access_token", { method: "POST", signal: AbortSignal.timeout(20000),
      headers: { "user-agent": agent, authorization: `Basic ${Buffer.from(`${env.REDDIT_CLIENT_ID}:${env.REDDIT_CLIENT_SECRET}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials" });
    if (!tr.ok) throw new Error(`token → HTTP ${tr.status}`);
    const token = ((await tr.json()) as { access_token?: string }).access_token;
    if (!token) throw new Error("no access token");
    for (const sub of REDDIT_SUBS) await tryIt(`r/${sub}`, async () => {
      const j = (await getJson(f, `https://oauth.reddit.com/r/${sub}/top?t=week&limit=8&raw_json=1`, { "user-agent": agent, authorization: `Bearer ${token}` })) as
        { data: { children: { data: { title: string; score: number; num_comments: number; permalink: string; url?: string; is_self?: boolean; selftext?: string; over_18?: boolean; stickied?: boolean } }[] } };
      for (const { data: p } of j.data.children) {
        if (p.over_18 || p.stickied) continue;
        signals.push({ title: p.title.slice(0, 160), where: `r/${sub}`, engagement: `${p.score} upvotes, ${p.num_comments} comments`, url: `https://www.reddit.com${p.permalink}`, score: p.score + 2 * p.num_comments });
        for (const repo of githubRepos(`${p.is_self ? "" : p.url ?? ""} ${p.selftext ?? ""}`).slice(0, 2))
          out.push({ url: repo, what: `linked from r/${sub} (${p.score} upvotes): ${p.title}`.slice(0, 200), from: "reddit" });
      }
    });
  });
  // YouTube Data API: what dev tutorials took off in the last 2 weeks (4 searches ≈ 400 of 10,000 daily units).
  if (env.YOUTUBE_API_KEY) await tryIt("YouTube", async () => {
    const after = new Date(opts.now.getTime() - 14 * DAY).toISOString();
    for (const q of YOUTUBE_QUERIES) await tryIt(`YouTube "${q}"`, async () => {
      const s = (await getJson(f, `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=viewCount&maxResults=6&relevanceLanguage=en&publishedAfter=${encodeURIComponent(after)}&q=${encodeURIComponent(q)}&key=${env.YOUTUBE_API_KEY}`)) as
        { items: { id: { videoId: string } }[] };
      const ids = s.items.map((i) => i.id.videoId).filter(Boolean);
      if (!ids.length) return;
      // search results cut descriptions short and have no view counts: one cheap videos call (1 unit) for both
      const v = (await getJson(f, `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids.join(",")}&key=${env.YOUTUBE_API_KEY}`)) as
        { items: { id: string; snippet: { title: string; channelTitle: string; description: string }; statistics?: { viewCount?: string } }[] };
      for (const it of v.items) {
        const views = Number(it.statistics?.viewCount ?? 0);
        signals.push({ title: it.snippet.title.slice(0, 160), where: `YouTube (${it.snippet.channelTitle})`, engagement: `${views.toLocaleString("en")} views`, url: `https://www.youtube.com/watch?v=${it.id}`, score: views / 100 });
        for (const repo of githubRepos(it.snippet.description).slice(0, 2))
          out.push({ url: repo, what: `in "${it.snippet.title}" (YouTube, ${views.toLocaleString("en")} views)`.slice(0, 200), from: "youtube" });
      }
    });
  });
  // keep the strongest signals, de-duplicated, so the prompt stays small (Groq's per-minute limit)
  const seenT = new Set<string>();
  const top = signals.sort((a, b) => b.score - a.score).filter((x) => { const k = x.title.toLowerCase(); if (seenT.has(k)) return false; seenT.add(k); return true; }).slice(0, MAX_SIGNALS);
  return { candidates: out, signals: top, newestVersion };
}

// ---------------------------------------------------------------- 2. filter

/** Same page, ignoring http/www/trailing slash/case (an anchor counts: two changelog versions are two pages). */
const key = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+(#|$)/, "$1");

export function freshOnly(cands: Candidate[], topics: EvergreenTopic[], log: IdeaLog): Candidate[] {
  const known = new Set([...topics.flatMap((t) => t.sourceUrls ?? []), ...log.history.map((h) => h.url)].map(key));
  const seen = new Set<string>();
  // mix sources so one noisy feed can't fill every slot: take them round-robin
  const by = new Map<string, Candidate[]>();
  for (const c of cands) if (!known.has(key(c.url)) && !seen.has(key(c.url))) { seen.add(key(c.url)); by.set(c.from, [...(by.get(c.from) ?? []), c]); }
  const mixed: Candidate[] = [];
  for (let i = 0; mixed.length < cands.length; i++) {
    const row = [...by.values()].map((l) => l[i]).filter(Boolean);
    if (!row.length) break;
    mixed.push(...row);
  }
  return mixed;
}

// ---------------------------------------------------------------- 3. one model call

const IdeaSchema = z.object({
  candidate: z.number().int(), pillar: z.string(), id: z.string(), title: z.string().min(4).max(60),
  angle: z.string().min(20).max(320), list: z.boolean().default(false), save: z.number().min(1).max(5), why: z.string().max(160).default(""),
});

/** Validates the model's ideas against what code knows; returns at most KEEP, best first. */
export function acceptIdeas(raw: unknown, cands: (Candidate & { excerpt: string })[], pillars: string[], takenIds: Set<string>): Idea[] {
  const list = Array.isArray((raw as { ideas?: unknown })?.ideas) ? (raw as { ideas: unknown[] }).ideas : [];
  const ideas: Idea[] = [], usedUrls = new Set<string>(), taken = new Set(takenIds);
  for (const x of list) {
    const p = IdeaSchema.safeParse(x);
    if (!p.success) continue;
    const v = p.data, c = cands[v.candidate - 1];
    if (!c || usedUrls.has(c.url) || !pillars.includes(v.pillar) || v.save < MIN_SAVE) continue;
    if (/[|\n]/.test(v.title + v.angle)) continue; // would break the topic line format
    // "free" / "open source" only when the page says so (the first live run called a Pro/Max-only feature "free")
    const claims = `${v.title} ${v.angle} ${v.why}`.match(CLAIMS) ?? [];
    if (claims.some((w) => !new RegExp(`\\b${w.replace(/[- ]/g, "[- ]")}\\b`, "i").test(c.excerpt))) continue;
    let id = slug(v.id) || slug(v.title);
    for (let i = 2; taken.has(id); i++) id = `${slug(v.id || v.title).slice(0, 44)}-${i}`;
    taken.add(id); usedUrls.add(c.url);
    ideas.push({ n: 0, id, title: v.title.trim(), angle: v.angle.trim(), pillar: v.pillar, list: v.list, save: v.save, why: v.why.trim(), url: c.url });
  }
  return ideas.sort((a, b) => b.save - a.save).slice(0, KEEP).map((x, i) => ({ ...x, n: i + 1 }));
}

/** "## pillar: x" headings with their "> what" line, for the model. */
export function pillarNotes(md: string): { name: string; what: string }[] {
  const out: { name: string; what: string }[] = [];
  const lines = md.split("\n");
  lines.forEach((l, i) => {
    const h = /^\s*##\s*pillar:\s*([a-z0-9-]+)\s*$/i.exec(l);
    if (h) out.push({ name: h[1].toLowerCase(), what: /^\s*>\s*(.+)$/.exec(lines[i + 1] ?? "")?.[1] ?? "" });
  });
  return out;
}

// ---------------------------------------------------------------- the whole scout

export class Scout {
  constructor(private root: string) {}
  log(): IdeaLog {
    try { return JSON.parse(readFileSync(join(this.root, FILE), "utf8")) as IdeaLog; } catch { return { history: [] }; }
  }
  save(l: IdeaLog) { writeFileSync(join(this.root, FILE), JSON.stringify(l, null, 2) + "\n"); }

  /** Pillars with fewer than 2 topics not yet made. */
  lowPillars(): string[] {
    const t = new Topics(this.root), used = t.usedIds(), all = t.evergreen();
    return t.pillarOrder(all).filter((p) => all.filter((x) => x.pillar === p && !used.has(x.id)).length < 2);
  }

  /** Weekly, or after 3 days when a pillar is low; never while an unanswered batch is under 3 days old. */
  due(now: Date): { due: boolean; why: string } {
    const l = this.log(), since = l.lastScoutAt ? (now.getTime() - Date.parse(l.lastScoutAt)) / DAY : Infinity;
    if (l.batch && (now.getTime() - Date.parse(l.batch.at)) / DAY < 3) return { due: false, why: "the last ideas are still waiting for your answer" };
    if (since >= 7) return { due: true, why: "weekly scout" };
    const low = this.lowPillars();
    if (low.length && since >= 3) return { due: true, why: `running low: ${low.join(", ")}` };
    return { due: false, why: `last scout ${since.toFixed(1)} days ago${low.length ? ` (low: ${low.join(", ")}, waiting 3 days between scouts)` : ""}` };
  }

  async run(opts: { env: Record<string, string | undefined>; fetchImpl?: FetchLike; now?: Date; sleep?: (ms: number) => Promise<void> }): Promise<{ ideas: Idea[]; message: string | null; why: string }> {
    const f = opts.fetchImpl ?? fetch, now = opts.now ?? new Date(), l = this.log();
    const topics = new Topics(this.root), all = topics.evergreen();
    const md = readFileSync(join(this.root, "knowledge/topics/evergreen.md"), "utf8"), pillars = pillarNotes(md);
    const { candidates, signals, newestVersion } = await collect({ fetchImpl: f, log: l, now, env: opts.env });
    l.lastScoutAt = now.toISOString();
    if (newestVersion) l.lastChangelogVersion = newestVersion;

    // every candidate must load the way a real run would; stop once we have enough
    const ok: (Candidate & { excerpt: string })[] = [];
    for (const c of freshOnly(candidates, all, l)) {
      if (ok.length >= MAX_CANDIDATES) break;
      try { const s = await fetchSources([c.url], f, now); ok.push({ ...c, excerpt: s.text.slice(0, EXCERPT) }); }
      catch (e) { console.warn(`scout: ${c.url} dropped (${(e as Error).message})`); }
    }
    if (!ok.length) { this.save(l); return { ideas: [], message: null, why: `nothing new from ${candidates.length} candidates` }; }

    const cfg = JSON.parse(readFileSync(join(this.root, "config/harness.json"), "utf8"));
    const llm = new LlmClient(cfg, opts.env, f);
    const user = [
      `PILLARS (pick one per idea; low on topics: ${this.lowPillars().join(", ") || "none"}):`,
      ...pillars.map((p) => `- ${p.name}: ${p.what} | already made or queued: ${all.filter((t) => t.pillar === p.name).map((t) => t.title).join("; ")}`),
      ...(signals.length ? ["", "WHAT PEOPLE ASK AND WATCH THIS WEEK (demand only: never a source of facts):",
        ...signals.map((x, i) => `S${i + 1}. ${x.title} — ${x.where}, ${x.engagement}`)] : []),
      "", "CANDIDATES (only these; the excerpt is the start of the page the video would be limited to):",
      ...ok.map((c, i) => `${i + 1}. [${c.from}${c.hint ? `, usually ${c.hint}` : ""}] ${c.what}\n   ${c.url}\n   """${c.excerpt}"""`),
      "", "Return the JSON.",
    ].join("\n");
    const ask = (avoid: string[] = ["gemini"]) => llm.complete({ role: "judge", avoid, temperature: 0.3, maxTokens: 1200,
      messages: [{ role: "system", content: readFileSync(join(this.root, "prompts/topic-scout.md"), "utf8") }, { role: "user", content: user }] });
    let c;
    try { c = await ask(); }
    catch (e) {
      // free tiers limit tokens per minute: if every provider said 429, wait for the window to reset and try once more
      if (!(e instanceof AllProvidersFailedError) || !/\b429\b|rate limit/i.test(e.message)) throw e;
      console.warn("scout: rate-limited everywhere; waiting 65 s for the per-minute limit to reset");
      await (opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(65_000);
      try { c = await ask(); }
      catch (e2) {
        // still nothing: Groq's DAILY free limit is spent (first live runs, 2026-11-28). Gemini, once, as the last resort.
        if (!(e2 instanceof AllProvidersFailedError) || !llm.available("judge").includes("gemini")) throw e2;
        console.warn("scout: Groq/OpenRouter still unavailable after the wait; asking Gemini once (last resort)");
        c = await ask([]);
      }
    }
    let raw: unknown = {};
    try { raw = extractJson(c.text); } catch { /* junk → no ideas */ }
    const ideas = acceptIdeas(raw, ok, pillars.map((p) => p.name), new Set([...all.map((t) => t.id), ...l.history.map((h) => h.id)]));
    const asked = acceptAsked(raw, signals);
    if (!ideas.length) { this.save(l); return { ideas: [], message: null, why: `the model found nothing save-worthy in ${ok.length} candidates` }; }
    for (const i of ideas) l.history.push({ url: i.url, id: i.id, status: "proposed", at: now.toISOString() });
    // ideas Adonis hasn't answered yet stay in the list (first, renumbered) instead of being replaced
    const all8 = [...(l.batch?.ideas ?? []), ...ideas].slice(0, 8).map((x, i) => ({ ...x, n: i + 1 }));
    l.batch = { at: now.toISOString(), ideas: all8, ...(asked.length ? { asked } : {}) };
    this.save(l);
    return { ideas: all8, message: ideasMessage(all8, asked), why: `${ideas.length} ideas from ${ok.length} candidates, ${signals.length} demand signals (${c.provider}/${c.model})` };
  }

  /** Ideas from elsewhere (a WhatsApp screenshot) join the waiting list, renumbered; the full list comes back. */
  propose(ideas: Omit<Idea, "n">[], now = new Date()): Idea[] {
    const l = this.log();
    for (const i of ideas) l.history.push({ url: i.url, id: i.id, status: "proposed", at: now.toISOString() });
    const all = [...(l.batch?.ideas ?? []), ...ideas].slice(-8).map((x, k) => ({ ...x, n: k + 1 }));
    l.batch = { at: now.toISOString(), ideas: all, ...(l.batch?.asked?.length ? { asked: l.batch.asked } : {}) };
    this.save(l);
    return all;
  }

  /**
   * Adonis's answer: "add 1 3", "add all" or "skip". Added ideas go to the END of their pillar (existing
   * topics keep priority), as normal topic lines the picker loads like any other.
   */
  answer(pick: number[] | "all" | "skip", now = new Date()): string {
    const l = this.log(), b = l.batch;
    if (!b?.ideas.length) return "There are no topic ideas waiting. They come weekly, or sooner when a pillar runs low.";
    const chosen = pick === "skip" ? [] : pick === "all" ? b.ideas : b.ideas.filter((i) => pick.includes(i.n));
    const bad = Array.isArray(pick) ? pick.filter((n) => !b.ideas.some((i) => i.n === n)) : [];
    if (bad.length) return `There's no idea ${bad.join(", ")}. Pick from 1–${b.ideas.length}, "add all" or "skip".`;
    const file = join(this.root, "knowledge/topics/evergreen.md");
    let md = readFileSync(file, "utf8");
    for (const i of chosen) md = insertTopic(md, i);
    if (chosen.length) writeFileSync(file, md);
    for (const h of l.history) {
      const i = b.ideas.find((x) => x.url === h.url && x.id === h.id);
      if (i && h.status === "proposed") { h.status = chosen.includes(i) ? "added" : "skipped"; h.at = now.toISOString(); }
    }
    l.batch = null;
    this.save(l);
    return chosen.length
      ? `Added ${chosen.length} topic${chosen.length > 1 ? "s" : ""}:\n${chosen.map((i) => `• ${i.title} (${i.pillar})`).join("\n")}\nThey go to the end of their pillar's queue.`
      : "Skipped them all. Those links won't be suggested again.";
  }
}

export function topicLine(i: Idea): string {
  return `- ${i.id} | ${i.title} | ${i.angle} | ${i.url}${i.countdown ? " | countdown" : i.list ? " | list" : ""}`;
}

/** Puts the line after the last topic of its pillar (or a new pillar section at the end). */
export function insertTopic(md: string, i: Idea): string {
  const lines = md.replace(/\n+$/, "").split("\n");
  const head = lines.findIndex((l) => new RegExp(`^\\s*##\\s*pillar:\\s*${i.pillar}\\s*$`, "i").test(l));
  if (head < 0) return `${lines.join("\n")}\n\n## pillar: ${i.pillar}\n${topicLine(i)}\n`;
  let end = head;
  while (/^\s*>/.test(lines[end + 1] ?? "")) end++; // after the pillar's "> what" line, never above it
  for (let k = head + 1; k < lines.length && !/^\s*##\s/.test(lines[k]); k++) if (/^\s*-\s/.test(lines[k])) end = k;
  lines.splice(end + 1, 0, topicLine(i));
  return lines.join("\n") + "\n";
}

export function ideasMessage(ideas: Idea[], asked: Asked[] = []): string {
  return [
    `${ideas.length} new topic idea${ideas.length > 1 ? "s" : ""} for Kobi:`,
    ...ideas.map((i) => `${i.n}) ${i.title} (${i.pillar}${i.countdown ? ", countdown" : i.list ? ", save-this list" : ""})\n   ${i.why || i.angle}\n   ${i.url.split(" ").join("\n   ")}`),
    "", `Reply "add ${ideas.length > 1 ? `1 ${ideas.length}` : "1"}" (the numbers you want), "add all" or "skip".`,
    ...(asked.length ? ["", "People are also asking (no official source found yet, so not a topic; add one by hand if you know a good page):",
      ...asked.map((a) => `• ${a.title} (${a.where}, ${a.engagement})${a.note ? `\n   ${a.note}` : ""}\n   ${a.url}`)] : []),
  ].join("\n");
}

/** The model's "asked" picks: popular questions from the signals that no candidate covers. Code checks the numbers. */
export function acceptAsked(raw: unknown, signals: Signal[]): Asked[] {
  const list = Array.isArray((raw as { asked?: unknown })?.asked) ? (raw as { asked: unknown[] }).asked : [];
  const out: Asked[] = [], used = new Set<number>();
  for (const x of list) {
    const n = Number(String((x as { signal?: unknown })?.signal ?? "").replace(/^S/i, ""));
    const sig = signals[n - 1];
    if (!sig || used.has(n) || out.length >= MAX_ASKED) continue;
    used.add(n);
    const note = String((x as { note?: unknown })?.note ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
    out.push({ title: sig.title, where: sig.where, engagement: sig.engagement, url: sig.url, note });
  }
  return out;
}

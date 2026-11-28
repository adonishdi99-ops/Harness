/**
 * scout.ts — new topic ideas, so the pillars never run dry. Adonis approves every one on WhatsApp.
 *
 *   1. collect (code, no model): fresh things from places where useful news actually appears
 *        - Claude Code changelog: "Added …" lines from versions released since the last scout
 *        - Anthropic's skills repo: skills not proposed before
 *        - GitHub search: young, fast-growing repos in pillar topics (self-hosted, text-to-speech, mcp, …)
 *        - Hacker News "Show HN" posts that link a GitHub repo
 *   2. filter (code): drop anything already in the topic list or proposed before; every candidate's page must
 *      load like a real run would (fetchSources: ≥ 800 chars, repos licensed, not archived, pushed this year)
 *   3. one model call (never Gemini: its daily quota is for the videos) turns the survivors into title + angle +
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
export type Candidate = { url: string; what: string; from: "changelog" | "skills" | "github" | "show-hn"; hint?: string };
export type Idea = { n: number; id: string; title: string; angle: string; pillar: string; list: boolean; save: number; why: string; url: string };
export type IdeaLog = {
  lastScoutAt?: string;
  lastChangelogVersion?: string;
  batch?: { at: string; ideas: Idea[] } | null;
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
const MAX_CANDIDATES = 8, KEEP = 5, MIN_SAVE = 4, EXCERPT = 800;
/** Claims an idea may only make when its page makes them too. */
const CLAIMS = /\b(free|open[- ]source|no cost)\b/gi;
const DAY = 864e5;

const ua = { "user-agent": "kobi-explains-harness" };
const ghHeaders = () => ({ ...ua, accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) });
const getJson = async (f: FetchLike, url: string, headers: Record<string, string> = ua) => {
  let r = await f(url, { headers, signal: AbortSignal.timeout(20000) });
  // a token GitHub rejects: public data works without one (better than silently scouting nothing)
  if (r.status === 401 && headers.authorization) { const { authorization: _a, ...anon } = headers; r = await f(url, { headers: anon, signal: AbortSignal.timeout(20000) }); }
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json();
};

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

export async function collect(opts: { fetchImpl: FetchLike; log: IdeaLog; now: Date }): Promise<{ candidates: Candidate[]; newestVersion?: string }> {
  const f = opts.fetchImpl, out: Candidate[] = [];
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
  return { candidates: out, newestVersion };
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
    const { candidates, newestVersion } = await collect({ fetchImpl: f, log: l, now });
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
      "", "CANDIDATES (only these; the excerpt is the start of the page the video would be limited to):",
      ...ok.map((c, i) => `${i + 1}. [${c.from}${c.hint ? `, usually ${c.hint}` : ""}] ${c.what}\n   ${c.url}\n   """${c.excerpt}"""`),
      "", "Return the JSON.",
    ].join("\n");
    const ask = () => llm.complete({ role: "judge", avoid: ["gemini"], temperature: 0.3, maxTokens: 1200,
      messages: [{ role: "system", content: readFileSync(join(this.root, "prompts/topic-scout.md"), "utf8") }, { role: "user", content: user }] });
    let c;
    try { c = await ask(); }
    catch (e) {
      // free tiers limit tokens per minute: if every provider said 429, wait for the window to reset and try once more
      if (!(e instanceof AllProvidersFailedError) || !/\b429\b|rate limit/i.test(e.message)) throw e;
      console.warn("scout: rate-limited everywhere; waiting 65 s for the per-minute limit to reset");
      await (opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(65_000);
      c = await ask();
    }
    let raw: unknown = {};
    try { raw = extractJson(c.text); } catch { /* junk → no ideas */ }
    const ideas = acceptIdeas(raw, ok, pillars.map((p) => p.name), new Set([...all.map((t) => t.id), ...l.history.map((h) => h.id)]));
    if (!ideas.length) { this.save(l); return { ideas: [], message: null, why: `the model found nothing save-worthy in ${ok.length} candidates` }; }
    l.batch = { at: now.toISOString(), ideas };
    for (const i of ideas) l.history.push({ url: i.url, id: i.id, status: "proposed", at: now.toISOString() });
    this.save(l);
    return { ideas, message: ideasMessage(ideas), why: `${ideas.length} ideas from ${ok.length} candidates (${c.provider}/${c.model})` };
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
  return `- ${i.id} | ${i.title} | ${i.angle} | ${i.url}${i.list ? " | list" : ""}`;
}

/** Puts the line after the last topic of its pillar (or a new pillar section at the end). */
export function insertTopic(md: string, i: Idea): string {
  const lines = md.replace(/\n+$/, "").split("\n");
  const head = lines.findIndex((l) => new RegExp(`^\\s*##\\s*pillar:\\s*${i.pillar}\\s*$`, "i").test(l));
  if (head < 0) return `${lines.join("\n")}\n\n## pillar: ${i.pillar}\n${topicLine(i)}\n`;
  let end = head;
  for (let k = head + 1; k < lines.length && !/^\s*##\s/.test(lines[k]); k++) if (/^\s*-\s/.test(lines[k])) end = k;
  lines.splice(end + 1, 0, topicLine(i));
  return lines.join("\n") + "\n";
}

export function ideasMessage(ideas: Idea[]): string {
  return [
    `${ideas.length} new topic idea${ideas.length > 1 ? "s" : ""} for Kobi:`,
    ...ideas.map((i) => `${i.n}) ${i.title} (${i.pillar}${i.list ? ", save-this list" : ""})\n   ${i.why || i.angle}\n   ${i.url}`),
    "", `Reply "add ${ideas.length > 1 ? `1 ${ideas.length}` : "1"}" (the numbers you want), "add all" or "skip".`,
  ].join("\n");
}

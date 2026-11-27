/**
 * topics.ts — what Kobi talks about next.
 *
 * Two sources:
 *  - evergreen: knowledge/topics/evergreen.md, edited by Adonis. Order = priority.
 *  - trending:  a scout reads free public feeds (Hacker News front page, dev.to top articles; no keys),
 *               keeps tech stories that fit the channel, and saves the article text so the worker can
 *               only use facts from that source (the source link goes into the review message).
 * memory/topics.json remembers what's been made so Kobi never repeats a topic.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Topic = {
  id: string;
  title: string;
  angle: string;
  kind: "evergreen" | "trending";
  source?: { url: string; title: string; site: string; points: number; text: string };
};
export type TopicLog = { done: { id: string; title: string; kind: Topic["kind"]; runId: string; at: string; status: string }[] };
type FetchLike = typeof fetch;

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

/** `- id | title | angle` or `- id | title | angle | https://official-docs-url` (sourced topic). */
export function parseEvergreen(md: string): (Topic & { sourceUrl?: string })[] {
  return md.split("\n").flatMap((l) => {
    if (!/^\s*-\s*[a-z0-9-]+\s*\|/.test(l)) return [];
    const f = l.replace(/^\s*-\s*/, "").split("|").map((x) => x.trim());
    if (f.length < 3 || f.length > 4 || f.some((x) => !x)) return [];
    const url = f[3] && /^https:\/\/\S+$/.test(f[3]) ? f[3] : undefined;
    return [{ id: f[0], title: f[1], angle: f[2], kind: "evergreen" as const, ...(url ? { sourceUrl: url } : {}) }];
  });
}

/** Words that make a story fit "Kobi Explains" (AI, coding tools, security, shipping apps). */
const FIT = /\b(ai|llm|gpt|claude|gemini|openai|anthropic|copilot|cursor|vibe.?cod\w*|agent\w*|model|security|breach|leak\w*|vulnerab\w*|exploit|hack\w*|outage|down|api|supabase|firebase|vercel|github|npm|package|javascript|typescript|python|react|next\.?js|database|postgres|password|auth\w*|deploy\w*|open.?source)\b/i;
/** Stories we don't make videos about. */
const SKIP = /\b(hiring|who is hiring|show hn: my|ask hn|politic\w*|election|lawsuit|died|obituary|crypto|bitcoin|nft)\b/i;

export type Candidate = { title: string; url: string; site: string; points: number; ageHours: number };

export async function scoutTrending(fetchImpl: FetchLike = fetch, now = new Date()): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const get = async (url: string) => {
    const r = await fetchImpl(url, { headers: { "user-agent": "kobi-explains-harness" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
    return r.json();
  };
  try {
    const hn = (await get("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40")) as { hits: { title: string; url?: string; points: number; created_at: string; objectID: string }[] };
    for (const h of hn.hits) if (h.url) out.push({ title: h.title, url: h.url, site: "Hacker News", points: h.points, ageHours: (now.getTime() - Date.parse(h.created_at)) / 3.6e6 });
  } catch (e) { console.warn(`scout: Hacker News skipped (${(e as Error).message})`); }
  try {
    const dev = (await get("https://dev.to/api/articles?top=2&per_page=30")) as { title: string; url: string; positive_reactions_count: number; published_at: string }[];
    for (const a of dev) out.push({ title: a.title, url: a.url, site: "dev.to", points: a.positive_reactions_count, ageHours: (now.getTime() - Date.parse(a.published_at)) / 3.6e6 });
  } catch (e) { console.warn(`scout: dev.to skipped (${(e as Error).message})`); }
  return out
    .filter((c) => FIT.test(c.title) && !SKIP.test(c.title) && c.ageHours < 72)
    .map((c) => ({ c, score: Math.log10(1 + c.points) * 10 - c.ageHours / 6 }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.c);
}

/** Article text for the worker, tags stripped, capped. */
export async function fetchSourceText(url: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const r = await fetchImpl(url, { headers: { "user-agent": "kobi-explains-harness" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  return html
    .replace(/<(script|style|nav|footer|header|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12000); // enough for the writer and the fact-checker to see the relevant part of a docs page
}

export class Topics {
  constructor(private root: string) {}
  private file = () => join(this.root, "memory/topics.json");
  private save(l: TopicLog) {
    mkdirSync(dirname(this.file()), { recursive: true });
    writeFileSync(this.file(), JSON.stringify(l, null, 2) + "\n");
  }
  log(): TopicLog {
    return existsSync(this.file()) ? (JSON.parse(readFileSync(this.file(), "utf8")) as TopicLog) : { done: [] };
  }
  /** Topics already made, or currently awaiting review (a "redo" frees the topic again). */
  usedIds(): Set<string> {
    return new Set(this.log().done.filter((d) => d.status !== "redo" && d.status !== "failed").map((d) => d.id));
  }
  record(t: Topic, runId: string, status: string, at = new Date()) {
    const l = this.log();
    l.done = l.done.filter((d) => d.runId !== runId);
    l.done.push({ id: t.id, title: t.title, kind: t.kind, runId, at: at.toISOString(), status });
    this.save(l);
  }
  setStatus(runId: string, status: string) {
    const l = this.log(), d = l.done.find((x) => x.runId === runId);
    if (!d) return;
    d.status = status;
    this.save(l);
  }
  evergreen(): (Topic & { sourceUrl?: string })[] {
    return parseEvergreen(readFileSync(join(this.root, "knowledge/topics/evergreen.md"), "utf8"));
  }

  /**
   * Next topic. Every `trendingEvery`-th video is a trending one when a fresh story fits;
   * otherwise the next unused evergreen topic.
   */
  async pick(opts: { trendingEvery: number; fetchImpl?: FetchLike; now?: Date; requireSource?: boolean }): Promise<Topic | undefined> {
    const used = this.usedIds(), made = this.log().done.filter((d) => d.status !== "failed").length;
    if (opts.trendingEvery > 0 && (made + 1) % opts.trendingEvery === 0) {
      for (const c of (await scoutTrending(opts.fetchImpl, opts.now)).slice(0, 5)) {
        const id = `trend-${slug(c.title)}`;
        if (used.has(id)) continue;
        try {
          const text = await fetchSourceText(c.url, opts.fetchImpl);
          if (text.length < 800) continue; // paywall / script-only page: not enough to work from
          return { id, title: c.title, angle: "Explain what happened and what it means for people building apps, using only the source.", kind: "trending",
            source: { url: c.url, title: c.title, site: c.site, points: c.points, text } };
        } catch (e) { console.warn(`scout: couldn't read ${c.url} (${(e as Error).message})`); }
      }
      console.log("scout: no usable trending story; using an evergreen topic");
    }
    // Sourced evergreen topics (AI tools change fast): facts come only from the official docs page.
    for (const t of this.evergreen().filter((x) => !used.has(x.id))) {
      const { sourceUrl, ...topic } = t;
      if (!sourceUrl) {
        // No source = the writer would be working from memory. Skip until the topic gets an official docs link.
        if (opts.requireSource) { console.warn(`topics: ${topic.id} has no source link; skipping (kobi.requireSource)`); continue; }
        return topic;
      }
      try {
        const text = await fetchSourceText(sourceUrl, opts.fetchImpl);
        if (text.length >= 800) return { ...topic, source: { url: sourceUrl, title: topic.title, site: new URL(sourceUrl).hostname, points: 0, text } };
        console.warn(`topics: ${sourceUrl} gave too little text; skipping ${topic.id} for now`);
      } catch (e) { console.warn(`topics: couldn't read ${sourceUrl} (${(e as Error).message}); skipping ${topic.id} for now`); }
    }
    return undefined;
  }
}

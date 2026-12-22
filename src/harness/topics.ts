/**
 * topics.ts — what Kobi talks about next.
 *
 * Two sources:
 *  - evergreen: knowledge/topics/evergreen.md, edited by Adonis, grouped under "## pillar: name"
 *               headings. The picker rotates pillars (the one used least recently goes next); inside a
 *               pillar, order = priority. A topic can name several official pages (a "save this" list
 *               names one per tool), and every one must load or the topic waits.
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
  /** evergreen only: the "## pillar:" heading it sits under ("general" if none). */
  pillar?: string;
  /** "list" = a "save this" video: 3–5 named tools/steps, each on its own "pick" card (check E7).
   *  "countdown" = the same, counted down 5 → 1, the strongest last. "parts" = one topic, two videos (Part 1, Part 2). */
  format?: "list" | "countdown" | "parts";
  /** "long" (~1 min) or "short" (30–45 s): from the topic (lengthOf), or the day's slot for trending ones. */
  length?: import("../explainer.schema.ts").VideoLength;
  /** Set by the run for a "parts" topic: which part this video is, and (for Part 2) what Part 1 said. */
  part?: { n: number; of: number; previous?: string[] };
  /** All source text the writer, judge and fact-check see. With several pages, each is headed "=== SOURCE n: url ===". */
  source?: { url: string; title: string; site: string; points: number; text: string };
  /** Every page behind `source` (several for list topics), for the review links. */
  sources?: { url: string; site: string }[];
};
export type EvergreenTopic = Topic & { sourceUrl?: string; sourceUrls?: string[] };
export type TopicLog = { done: { id: string; title: string; kind: Topic["kind"]; runId: string; at: string; status: string; pillar?: string }[];
  /** Topics Adonis pinned with WhatsApp "next N": made before the normal pillar rotation, in this order. */
  next?: string[] };
type FetchLike = typeof fetch;

/**
 * How long a topic's video should be (Adonis, 2 Dec: by topic, not by time of day). A "| long" / "| short" flag
 * wins; else two-parters and countdowns are ~1 min, a list with 4+ sources too; one-point topics and 3-item lists
 * are 30–45 s (watch time is 7–17 s on average so far: short and sharp where the topic allows).
 */
/** How many pillars (closest turn first) may jump the rotation to fill a slot with a topic of the right length. */
const LOOKAHEAD = 3;
/**
 * A topic that failed this many times within REST_MS rests: the next topic gets the slot (21 Dec: one topic failed 4
 * runs in a row and nothing else was made that day). It comes back by itself as the old failures age out.
 */
const REST_AFTER_FAILS = 2, REST_MS = 3 * 86400000;

export function lengthOf(t: { format?: Topic["format"]; length?: Topic["length"]; sourceUrls?: string[] }): "long" | "short" {
  if (t.length) return t.length;
  if (t.format === "parts" || t.format === "countdown") return "long";
  if (t.format === "list" && (t.sourceUrls?.length ?? 0) >= 4) return "long";
  return "short";
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

/**
 * `- id | title | angle`, `- id | title | angle | https://url [https://url2 ...]`, optionally `| list` at the end.
 * A "## pillar: name" heading puts the topics below it in that pillar.
 */
export function parseEvergreen(md: string): EvergreenTopic[] {
  let pillar = "general";
  return md.split("\n").flatMap((l) => {
    const h = /^\s*##\s*pillar:\s*([a-z0-9-]+)\s*$/i.exec(l);
    if (h) { pillar = h[1].toLowerCase(); return []; }
    if (!/^\s*-\s*[a-z0-9-]+\s*\|/.test(l)) return [];
    const f = l.replace(/^\s*-\s*/, "").split("|").map((x) => x.trim());
    // 5th field: a format and/or a length, e.g. "countdown", "short", "list long"
    const flags = f.length === 5 ? f[4].toLowerCase().split(/\s+/) : [];
    const fmt = flags.find((x) => ["list", "countdown", "parts"].includes(x)) as "list" | "countdown" | "parts" | undefined;
    const len = flags.find((x) => x === "long" || x === "short") as "long" | "short" | undefined;
    const list = fmt === "list" || fmt === "countdown";
    if (f.length < 3 || f.length > 5 || (f.length === 5 && (!flags.length || flags.some((x) => x !== fmt && x !== len))) || f.some((x) => !x)) return [];
    const urls = f[3] ? f[3].split(/\s+/) : [];
    if (urls.length && !urls.every((u) => /^https:\/\/\S+$/.test(u))) {
      if (list) return []; // a list topic with a bad link would be written from memory: drop it
      urls.length = 0;
    }
    if (list && !urls.length) return [];
    return [{ id: f[0], title: f[1], angle: f[2], kind: "evergreen" as const, pillar, ...(fmt ? { format: fmt } : {}), ...(len ? { length: len } : {}),
      ...(urls.length ? { sourceUrl: urls[0], sourceUrls: urls } : {}) }];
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

/** github.com/owner/repo (the repo itself, not a file in it). */
const GH_REPO = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)\/?$/;
const STALE_DAYS = 365;

/**
 * A GitHub repo as a source: the facts code can check (licence, archived, last push, description) from the
 * GitHub API, then the README. Archived repos and repos with no push in a year are refused, so a video never
 * recommends a dead tool. Star counts are left out on purpose: they change daily, and numbers in a source
 * become allowed numbers for the video.
 */
async function fetchRepoSource(owner: string, repo: string, fetchImpl: FetchLike, now: Date): Promise<string> {
  const headers: Record<string, string> = { "user-agent": "kobi-explains-harness", accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  let r = await fetchImpl(api, { headers, signal: AbortSignal.timeout(20000) });
  if (r.status === 401 && headers.authorization) { delete headers.authorization; r = await fetchImpl(api, { headers, signal: AbortSignal.timeout(20000) }); } // a token the API rejects: public repos work without one
  if (!r.ok) throw new Error(`GitHub API HTTP ${r.status}`);
  const j = (await r.json()) as { full_name: string; description?: string | null; archived?: boolean; pushed_at?: string; license?: { spdx_id?: string; name?: string } | null; homepage?: string | null };
  if (j.archived) throw new Error(`${j.full_name} is archived on GitHub (no longer maintained)`);
  const pushed = j.pushed_at ? Date.parse(j.pushed_at) : NaN;
  if (!Number.isFinite(pushed) || (now.getTime() - pushed) / 864e5 > STALE_DAYS) throw new Error(`${j.full_name} has had no push in over a year`);
  const rm = await fetchImpl(`${api}/readme`, { headers: { ...headers, accept: "application/vnd.github.raw" }, signal: AbortSignal.timeout(20000) });
  const readme = rm.ok ? cleanText(await rm.text()) : "";
  const lic = j.license?.spdx_id && j.license.spdx_id !== "NOASSERTION" ? j.license.spdx_id : j.license?.name ?? "none stated";
  return `GitHub repo ${j.full_name} (checked by code from the GitHub API): licence ${lic}; archived: no; last push ${j.pushed_at!.slice(0, 7)}; ` +
    `description: ${j.description ?? "none"}${j.homepage ? `; website ${j.homepage}` : ""}. README: ${readme}`;
}

/** HTML or markdown → plain text. */
function cleanText(html: string): string {
  return html
    .replace(/<(script|style|nav|footer|header|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Source text for the worker, tags stripped, capped at `max` characters (12,000 is enough for the writer and the
 * fact-checker to see the relevant part of a docs page). A `#section` on the URL starts the text at that heading,
 * so a long page's useful part isn't cut off by the cap; if the heading isn't there the page has changed, and
 * the topic waits rather than being written from the wrong part.
 */
export async function fetchSourceText(url: string, fetchImpl: FetchLike = fetch, opts: { max?: number; now?: Date } = {}): Promise<string> {
  const [page, section] = url.split("#");
  const max = opts.max ?? 12000;
  const gh = GH_REPO.exec(page);
  let text: string;
  if (gh) text = await fetchRepoSource(gh[1], gh[2], fetchImpl, opts.now ?? new Date());
  else {
    const r = await fetchImpl(page, { headers: { "user-agent": "kobi-explains-harness" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    text = cleanText(await r.text());
  }
  if (section) {
    // the anchor's words in order, any punctuation between them ("keep-claude-md-short" ↔ "Keep CLAUDE.md short")
    const words = section.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("[^a-z0-9]+");
    // prefer the heading ("## Reduce token usage"): the same words often appear earlier as a link to it
    const low = text.toLowerCase(), heading = new RegExp(`#{1,6} +${words}(?![a-z0-9])`).exec(low), any = new RegExp(`${words}(?![a-z0-9])`).exec(low);
    const at = heading ? heading.index : any ? any.index : -1;
    if (at < 0) throw new Error(`section "#${section}" not found on the page`);
    text = text.slice(at);
  }
  return text.slice(0, max);
}

/** Several pages → one source. Every page must load with enough text, or the whole topic waits. */
export async function fetchSources(urls: string[], fetchImpl: FetchLike = fetch, now?: Date): Promise<{ text: string; sources: { url: string; site: string }[] }> {
  const per = Math.floor(12000 / urls.length);
  const parts: string[] = [];
  for (const u of urls) {
    const t = await fetchSourceText(u, fetchImpl, { max: per, now });
    if (t.length < MIN_SOURCE_CHARS) throw new Error(`${u} gave too little text (${t.length} chars)`);
    parts.push(urls.length === 1 ? t : `=== SOURCE ${parts.length + 1}: ${u} ===\n${t}`);
  }
  return { text: parts.join("\n\n"), sources: urls.map((u) => ({ url: u, site: new URL(u).hostname })) };
}
export const MIN_SOURCE_CHARS = 800;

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
  usedIds(now = new Date()): Set<string> {
    // "in-progress" left behind by a run that was cancelled or killed (22 Dec, vid_0102) stops counting after 90 min:
    // a run is stopped at 55, so nothing can still be working on it
    const dead = (d: { status: string; at: string }) => d.status === "in-progress" && now.getTime() - Date.parse(d.at) > 90 * 60_000;
    return new Set(this.log().done.filter((d) => d.status !== "redo" && d.status !== "failed" && !dead(d)).map((d) => d.id));
  }
  /** Topics that keep failing (REST_AFTER_FAILS within REST_MS). Pinning one or "redo" still makes it. */
  restingIds(now = new Date()): Set<string> {
    const fails = new Map<string, number>(), used = this.usedIds();
    for (const d of this.log().done)
      if (d.status === "failed" && now.getTime() - Date.parse(d.at) < REST_MS) fails.set(d.id, (fails.get(d.id) ?? 0) + 1);
    return new Set([...fails].filter(([id, n]) => n >= REST_AFTER_FAILS && !used.has(id)).map(([id]) => id));
  }
  record(t: Topic, runId: string, status: string, at = new Date()) {
    const l = this.log();
    l.done = l.done.filter((d) => d.runId !== runId);
    l.done.push({ id: t.id, title: t.title, kind: t.kind, runId, at: at.toISOString(), status, ...(t.pillar ? { pillar: t.pillar } : {}) });
    this.save(l);
  }
  setStatus(runId: string, status: string) {
    const l = this.log(), d = l.done.find((x) => x.runId === runId);
    if (!d) return;
    d.status = status;
    this.save(l);
  }
  /** Pinned topic ids ("next N" on WhatsApp), still unmade and still in the file. */
  pinned(all = this.evergreen()): string[] {
    const used = this.usedIds(), ids = new Set(all.map((t) => t.id));
    return (this.log().next ?? []).filter((id) => ids.has(id) && !used.has(id));
  }
  setPinned(ids: string[]) {
    const l = this.log();
    l.next = [...new Set(ids)];
    if (!l.next.length) delete l.next;
    this.save(l);
  }

  private md = () => join(this.root, "knowledge/topics/evergreen.md");
  private lineOf(lines: string[], id: string) { return lines.findIndex((l) => new RegExp(`^\\s*-\\s*${id.replace(/[-]/g, "\\-")}\\s*\\|`).test(l)); }

  /** WhatsApp "drop N": the topic's line leaves the file. Returns the line and where it was, for "undo". */
  drop(id: string): { line: string; at: number } | undefined {
    const lines = readFileSync(this.md(), "utf8").split("\n"), i = this.lineOf(lines, id);
    if (i < 0) return undefined;
    const [line] = lines.splice(i, 1);
    writeFileSync(this.md(), lines.join("\n"));
    this.setPinned((this.log().next ?? []).filter((x) => x !== id));
    return { line, at: i };
  }
  /** "undo" after a drop: the line goes back where it was. */
  restore(d: { line: string; at: number }): boolean {
    const lines = readFileSync(this.md(), "utf8").split("\n");
    const id = /^\s*-\s*([a-z0-9-]+)\s*\|/.exec(d.line)?.[1];
    if (!id || this.lineOf(lines, id) >= 0) return false;
    lines.splice(Math.min(d.at, lines.length), 0, d.line);
    writeFileSync(this.md(), lines.join("\n"));
    return true;
  }
  /**
   * WhatsApp "move N up/down": swap with the neighbouring UNMADE topic of the same pillar (order inside a pillar is
   * priority; made topics keep their lines but don't count). Returns the topic it passed, or undefined at the edge.
   */
  move(id: string, dir: "up" | "down"): EvergreenTopic | undefined {
    const all = this.evergreen(), used = this.usedIds(), me = all.find((t) => t.id === id);
    if (!me) return undefined;
    const mates = all.filter((t) => (t.pillar ?? "general") === (me.pillar ?? "general") && !used.has(t.id));
    const k = mates.findIndex((t) => t.id === id), other = mates[dir === "up" ? k - 1 : k + 1];
    if (!other) return undefined;
    const lines = readFileSync(this.md(), "utf8").split("\n"), a = this.lineOf(lines, id), b = this.lineOf(lines, other.id);
    [lines[a], lines[b]] = [lines[b], lines[a]];
    writeFileSync(this.md(), lines.join("\n"));
    return other;
  }

  /** pillarOrder, but pillars whose next topic has the wanted length come first (order kept within each group). */
  pillarsFor(all: EvergreenTopic[], want?: "long" | "short", used = this.usedIds()): string[] {
    const order = this.pillarOrder(all);
    if (!want) return order;
    const head = (p: string) => all.find((t) => (t.pillar ?? "general") === p && !used.has(t.id));
    // only the LOOKAHEAD pillars whose turn is closest may jump the line, so one pillar full of long topics can't
    // starve the others (seen in the queue: design 3 times in 8)
    const near = order.filter((p) => head(p)).slice(0, LOOKAHEAD);
    const pick = near.find((p) => lengthOf(head(p)!) === want);
    return pick ? [pick, ...order.filter((p) => p !== pick)] : order;
  }

  /**
   * The order the next videos will come in (what WhatsApp "queue" shows): pinned topics first, then one per pillar
   * in turn, pillars in pillarOrder. pick() follows the same order (topics whose page won't load are skipped then).
   */
  upcoming(n = 8, slots?: { lengths: ("long" | "short")[]; made: number }, now = new Date()): EvergreenTopic[] {
    const all = this.evergreen(), pins = this.pinned(all), used = new Set([...this.usedIds(), ...this.restingIds(now)]);
    const out: EvergreenTopic[] = [];
    let slot = slots?.made ?? 0;
    const take = (t: EvergreenTopic) => { out.push(t); used.add(t.id); slot += t.format === "parts" ? 2 : 1; };
    for (const id of pins) if (out.length < n) take(all.find((t) => t.id === id)!);
    // then what pick() would choose, slot by slot: the pillar used longest ago, preferring one whose next topic fits
    // the slot's length; a pillar just used moves to the back
    const order = this.pillarOrder(all);
    while (out.length < n) {
      const want = slots?.lengths.length ? slots.lengths[slot % slots.lengths.length] : undefined;
      const head = (p: string) => all.find((t) => (t.pillar ?? "general") === p && !used.has(t.id));
      const ready = order.filter((p) => head(p));
      if (!ready.length) break;
      const p = (want && ready.slice(0, LOOKAHEAD).find((x) => lengthOf(head(x)!) === want)) || ready[0];
      take(head(p)!);
      order.splice(order.indexOf(p), 1);
      order.push(p);
    }
    return out.slice(0, n);
  }

  evergreen(): EvergreenTopic[] {
    return parseEvergreen(readFileSync(join(this.root, "knowledge/topics/evergreen.md"), "utf8"));
  }

  /** Fetches an evergreen topic's pages. Throws (with the reason) when any page is down, thin or a dead repo. */
  async load(t: EvergreenTopic, fetchImpl?: FetchLike, now?: Date): Promise<Topic> {
    const { sourceUrl, sourceUrls, ...topic } = t;
    const urls = sourceUrls ?? (sourceUrl ? [sourceUrl] : []);
    if (!urls.length) return topic;
    const { text, sources } = await fetchSources(urls, fetchImpl, now);
    return { ...topic, source: { url: urls[0], title: topic.title, site: sources[0].site, points: 0, text }, sources };
  }

  /**
   * Pillars in the order they should go next: the one used least recently first (never-used pillars first,
   * in file order). Trending videos don't count toward any pillar.
   */
  pillarOrder(all = this.evergreen()): string[] {
    const pillars = [...new Set(all.map((t) => t.pillar ?? "general"))];
    const pillarOf = new Map(all.map((t) => [t.id, t.pillar ?? "general"]));
    const last = new Map<string, number>();
    for (const d of this.log().done) {
      if (d.status === "failed" || d.kind !== "evergreen") continue;
      const p = d.pillar ?? pillarOf.get(d.id);
      if (p) last.set(p, Math.max(last.get(p) ?? -Infinity, Date.parse(d.at)));
    }
    return pillars.map((p, i) => ({ p, i, t: last.get(p) ?? -Infinity })).sort((a, b) => a.t - b.t || a.i - b.i).map((x) => x.p);
  }

  /**
   * Next topic. Every `trendingEvery`-th video is a trending one when a fresh story fits;
   * otherwise the next unused evergreen topic from the pillar whose turn it is.
   */
  async pick(opts: { trendingEvery: number; fetchImpl?: FetchLike; now?: Date; requireSource?: boolean; /** remake exactly this evergreen topic (WhatsApp "redo" on a failed video) */ topicId?: string;
    /** the length today's slot would like (1st long, 2nd short): a pillar whose next topic fits goes first */ wantLength?: "long" | "short"; /** topics that just failed in this run: take another one */ skip?: string[] }): Promise<Topic | undefined> {
    const used = new Set([...this.usedIds(opts.now), ...(opts.skip ?? [])]), made = this.log().done.filter((d) => d.status !== "failed").length;
    if (opts.topicId) {
      const t = this.evergreen().find((x) => x.id === opts.topicId);
      if (!t) throw new Error(`topic "${opts.topicId}" isn't in knowledge/topics/evergreen.md`);
      if (used.has(t.id)) throw new Error(`topic "${t.id}" already has a video (made, waiting or killed)`);
      return this.load(t, opts.fetchImpl, opts.now); // a source that won't load fails the run with the reason
    }
    if (opts.trendingEvery > 0 && (made + 1) % opts.trendingEvery === 0) {
      for (const c of (await scoutTrending(opts.fetchImpl, opts.now)).slice(0, 5)) {
        const id = `trend-${slug(c.title)}`;
        if (used.has(id)) continue;
        try {
          const text = await fetchSourceText(c.url, opts.fetchImpl);
          if (text.length < MIN_SOURCE_CHARS) continue; // paywall / script-only page: not enough to work from
          return { id, title: c.title, angle: "Explain what happened and what it means for people building apps, using only the source.", kind: "trending",
            source: { url: c.url, title: c.title, site: c.site, points: c.points, text }, sources: [{ url: c.url, site: c.site }] };
        } catch (e) { console.warn(`scout: couldn't read ${c.url} (${(e as Error).message})`); }
      }
      console.log("scout: no usable trending story; using an evergreen topic");
    }
    // Sourced evergreen topics (AI tools change fast): facts come only from the official pages.
    const all = this.evergreen();
    // pinned first ("next N" on WhatsApp); the pin is used up once the topic is picked
    for (const id of this.pinned(all).filter((x) => !opts.skip?.includes(x))) {
      if (opts.requireSource && !all.find((t) => t.id === id)!.sourceUrl) continue;
      try {
        const topic = await this.load(all.find((t) => t.id === id)!, opts.fetchImpl, opts.now);
        this.setPinned((this.log().next ?? []).filter((x) => x !== id));
        return topic;
      } catch (e) { console.warn(`topics: pinned ${id} waits (${(e as Error).message})`); }
    }
    // topics that keep failing rest; only when nothing else is left do they get another go
    const resting = this.restingIds(opts.now);
    if (resting.size) console.log(`topics: resting after repeated failures: ${[...resting].join(", ")}`);
    for (const skip of resting.size ? [new Set([...used, ...resting]), used] : [used]) {
      for (const pillar of this.pillarsFor(all, opts.wantLength, skip)) {
        for (const t of all.filter((x) => (x.pillar ?? "general") === pillar && !skip.has(x.id))) {
          if (!t.sourceUrl) {
            // No source = the writer would be working from memory. Skip until the topic gets an official docs link.
            if (opts.requireSource) { console.warn(`topics: ${t.id} has no source link; skipping (kobi.requireSource)`); continue; }
            const { sourceUrl: _u, sourceUrls: _us, ...topic } = t;
            return topic;
          }
          try { return await this.load(t, opts.fetchImpl, opts.now); }
          catch (e) { console.warn(`topics: ${t.id} waits (${(e as Error).message})`); }
        }
      }
    }
    return undefined;
  }
}

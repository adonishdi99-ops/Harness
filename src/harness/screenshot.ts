/**
 * screenshot.ts — a screenshot (or "topic: …") on WhatsApp → a topic idea Adonis can "add".
 *
 * Why it's built this way (2 Dec): Adonis finds ideas as TikTok/Threads screenshots ("5 plugins that…"). Those posts
 * often get facts wrong (one said "50 themes", the repo says 22), so the post is only where the IDEA comes from:
 *   1. a vision model reads the picture: which tools are named, any links visible (it never writes facts);
 *   2. code finds each tool's OFFICIAL page: a link seen in the picture, a GitHub search, or the model's guess,
 *      and fetches it exactly like a topic source (dead, thin, archived or year-old repos don't count);
 *   3. a model writes ONE topic line from the tools that survived (title + angle, engaging-list rules);
 *   4. it joins the topic-idea list, so "add 1" / "add all" / "skip" work like the topic scout's ideas.
 * Nothing goes into the queue without Adonis's "add".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AllProvidersFailedError, extractJson, type ImageInput, type LlmClient } from "./llm.ts";
import { ideasMessage, pillarNotes, Scout, topicLine, type Idea } from "./scout.ts";
import { fetchSourceText, MIN_SOURCE_CHARS, slug, Topics } from "./topics.ts";

type FetchLike = typeof fetch;
export type SeenTool = { name: string; what: string; url?: string; guess?: string };
export type FoundTool = SeenTool & { source: string; chars: number };
export type ScreenshotResult = { reply: string; did: string };

const MAX_TOOLS = 5;
const clean = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Step 1: what does the post name? (picture, or his typed "topic: …" text) */
export async function readPost(llm: LlmClient, root: string, input: { image?: ImageInput; text?: string }): Promise<{ about: string; tools: SeenTool[] }> {
  const system = readFileSync(join(root, "prompts/screenshot-read.md"), "utf8");
  const user = input.image
    ? `Read this screenshot.${input.text ? ` Adonis's note with it: "${input.text}"` : ""}`
    : `Adonis typed this topic idea: "${input.text}"`;
  const c = await llm.complete({ role: input.image ? "vision" : "judge", temperature: 0, maxTokens: 4000, images: input.image ? [input.image] : undefined,
    messages: [{ role: "system", content: system }, { role: "user", content: user }] });
  const raw = extractJson(c.text) as { about?: unknown; tools?: unknown };
  const tools = (Array.isArray(raw.tools) ? raw.tools : []).map((t) => {
    const x = t as Record<string, unknown>;
    const url = clean(x.url, 200), guess = clean(x.guess, 200);
    return { name: clean(x.name, 60), what: clean(x.what, 160), ...(url ? { url } : {}), ...(guess ? { guess } : {}) };
  }).filter((t) => t.name).slice(0, 8);
  return { about: clean(raw.about, 200), tools };
}

/** A checklist step ("Add a sitemap") is already covered when every meaningful word of it is in the topic's text. */
const STOP = new Set(["add", "your", "the", "and", "set", "with", "for", "use", "every", "make", "check", "before", "after", "into", "from", "that", "this"]);
function sameStep(name: string, hay: string): boolean {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));
  return words.length > 0 && words.every((w) => hay.includes(w));
}

const asUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`).replace(/[).,]+$/, "");

/** GitHub repos whose name matches the tool's name, most-starred first (needs no key; GITHUB_TOKEN raises the limit). */
async function githubCandidates(name: string, fetchImpl: FetchLike): Promise<string[]> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "kobi-explains-harness" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const r = await fetchImpl(`https://api.github.com/search/repositories?q=${encodeURIComponent(`${name} in:name`)}&sort=stars&per_page=8`, { headers, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return [];
    const j = (await r.json()) as { items?: { html_url: string; name: string; stargazers_count: number }[] };
    const want = norm(name);
    // "anime.js" → repo "anime": the name may drop a suffix; the same-tool check below weeds out look-alikes
    const fits = (n: string) => n === want || n.includes(want) || (n.length >= 4 && want.startsWith(n));
    return (j.items ?? []).filter((i) => want.length >= 3 && fits(norm(i.name)) && i.stargazers_count >= 20)
      .slice(0, 3).map((i) => i.html_url);
  } catch { return []; }
}

/** Step 2: the official page for one tool, checked like any topic source. undefined = none found that loads. */
/**
 * Is this page really the tool the post means? (2 Dec: a GitHub search for "Coconut UI" found an unrelated Haxe
 * library called coconut.ui.) A model compares the post's description with the page's start; fails closed.
 */
export type SameCheck = (t: SeenTool, url: string, text: string) => Promise<boolean>;
export function sameToolCheck(llm: LlmClient, root: string): SameCheck {
  const system = readFileSync(join(root, "prompts/screenshot-match.md"), "utf8");
  return async (t, url, text) => {
    try {
      const c = await llm.complete({ role: "judge", temperature: 0, maxTokens: 2000, messages: [{ role: "system", content: system },
        { role: "user", content: `THE POST NAMES: ${t.name}\nTHE POST SAYS IT: ${t.what || "(no description)"}\nPAGE: ${url}\nPAGE TEXT (start):\n"""${text.slice(0, 2500)}"""\nReturn the JSON.` }] });
      const r = extractJson(c.text) as { same?: unknown; why?: unknown };
      if (r.same !== true) console.log(`screenshot: ${t.name}: ${url} is not it (${clean(r.why, 120)})`);
      return r.same === true;
    } catch (e) { console.log(`screenshot: ${t.name}: couldn't check ${url} (${(e as Error).message.slice(0, 80)})`); return false; }
  };
}

export async function findSource(t: SeenTool, fetchImpl: FetchLike = fetch, isSame?: SameCheck): Promise<FoundTool | undefined> {
  const tried = new Set<string>();
  const candidates = [t.url && asUrl(t.url), ...(await githubCandidates(t.name, fetchImpl)), t.guess && asUrl(t.guess)].filter((u): u is string => !!u);
  if (!candidates.length) console.log(`screenshot: ${t.name}: no link seen, no matching GitHub repo, no guess`);
  for (const url of candidates) {
    if (tried.has(url)) continue;
    tried.add(url);
    try {
      const text = await fetchSourceText(url, fetchImpl);
      if (text.length >= MIN_SOURCE_CHARS) {
        if (isSame && !(await isSame(t, url, text))) continue;
        return { ...t, source: url, chars: text.length };
      }
      console.log(`screenshot: ${t.name}: ${url} gave too little text (${text.length} chars)`);
    } catch (e) { console.log(`screenshot: ${t.name}: ${url} → ${(e as Error).message}`); }
  }
  return undefined;
}

/** Step 3: one topic line from the tools that have a real source. */
export async function writeIdea(llm: LlmClient, root: string, about: string, found: FoundTool[], taken: Set<string>): Promise<Omit<Idea, "n">> {
  const md = readFileSync(join(root, "knowledge/topics/evergreen.md"), "utf8"), pillars = pillarNotes(md);
  const system = readFileSync(join(root, "prompts/screenshot-topic.md"), "utf8");
  const user = [
    `THE POST WAS ABOUT: ${about || "(not given)"}`,
    `TOOLS WITH AN OFFICIAL SOURCE (only these may be in the topic):`,
    ...found.map((t, i) => `${i + 1}. ${t.name}: ${t.what} (source: ${t.source})`),
    `PILLARS:`, ...pillars.map((p) => `- ${p.name}: ${p.what}`),
    `Return the JSON.`,
  ].join("\n");
  const c = await llm.complete({ role: "judge", temperature: 0.4, maxTokens: 4000, messages: [{ role: "system", content: system }, { role: "user", content: user }] });
  const raw = extractJson(c.text) as Record<string, unknown>;
  const pillar = pillars.some((p) => p.name === raw.pillar) ? String(raw.pillar) : pillars[0]?.name ?? "general";
  let id = slug(clean(raw.id, 48) || clean(raw.title, 48)) || "screenshot-topic";
  for (let k = 2; taken.has(id); k++) id = `${slug(clean(raw.id, 44))}-${k}`;
  const list = found.length >= 3;
  return {
    id, pillar, list, ...(list && raw.countdown === true ? { countdown: true } : {}),
    title: clean(raw.title, 60).replace(/\|/g, "-") || found.map((t) => t.name).join(", "),
    angle: clean(raw.angle, 600).replace(/\|/g, "-"),
    url: found.map((t) => t.source).join(" "),
    why: `From your ${about ? "post" : "message"}: ${found.map((t) => t.name).join(", ")}`, save: 4,
  };
}

/** The whole flow; the idea joins the topic-idea list ("add 1" / "add all" / "skip"). */
export async function screenshotToIdea(opts: { root: string; llm: LlmClient; image?: ImageInput; text?: string; fetchImpl?: FetchLike; now?: Date;
  /** false = only show the idea, don't add it to the waiting list (Actions → screenshot-test) */ save?: boolean }): Promise<ScreenshotResult> {
  const f = opts.fetchImpl ?? fetch, now = opts.now ?? new Date(), what = opts.image ? "screenshot" : "message";
  let read;
  try { read = await readPost(opts.llm, opts.root, { image: opts.image, text: opts.text }); }
  catch (e) {
    if (e instanceof AllProvidersFailedError) return { reply: `I couldn't read that ${what} right now (no ${opts.image ? "image-reading " : ""}model answered). Try again in a few minutes.`, did: `${what}: no model` };
    return { reply: `I couldn't make sense of that ${what}. Try a clearer screenshot, or type: topic: the tool names and what you want the video to say.`, did: `${what}: unreadable (${(e as Error).message.slice(0, 80)})` };
  }
  console.log(`screenshot: read "${read.about}": ${read.tools.map((t) => `${t.name}${t.url ? ` [seen ${t.url}]` : ""}${t.guess ? ` [guess ${t.guess}]` : ""}`).join("; ") || "(no tools)"}`);
  if (!read.tools.length) return { reply: `I didn't find any tool, site or product named in that ${what}, so there's nothing to look up. Type: topic: the names and what the video should say.`, did: `${what}: no tools` };

  const found: FoundTool[] = [], missing: string[] = [], same = sameToolCheck(opts.llm, opts.root);
  for (const t of read.tools) {
    if (found.length >= MAX_TOOLS) break;
    const s = await findSource(t, f, same);
    if (s) found.push(s); else missing.push(t.name);
  }
  const named = read.tools.map((t) => t.name).join(", ");
  if (!found.length) return { reply: `I read: ${named}. But I couldn't find an official page for any of them that I can fact-check from (site, docs or an active GitHub repo), so I didn't make a topic. If you know the links, send: topic: <the links>`, did: `${what}: no sources` };

  // already in the queue? (e.g. the same post sent twice, or a topic added by hand): say so, he decides
  const page = (u: string) => u.split("#")[0].replace(/\/+$/, "").toLowerCase();
  const queued = new Topics(opts.root).evergreen().map((t) => {
    // the same tool by name, or the same official page (checklist steps have no product name to match)
    const hay = norm(`${t.title} ${t.angle}`), urls = new Set([t.sourceUrl, ...(t.sourceUrls ?? [])].filter((u): u is string => !!u).map(page));
    return { id: t.id, has: found.filter((x) => (norm(x.name).length >= 3 && hay.includes(norm(x.name))) || urls.has(page(x.source)) || sameStep(x.name, hay)).map((x) => x.name) };
  }).filter((q) => q.has.length).sort((a, b) => b.has.length - a.has.length)[0];
  const scout = new Scout(opts.root);
  const taken = new Set([...new Topics(opts.root).evergreen().map((t) => t.id), ...scout.log().history.map((h) => h.id)]);
  let idea;
  try { idea = await writeIdea(opts.llm, opts.root, read.about, found, taken); }
  catch (e) { return { reply: `I found the official pages (${found.map((t) => t.name).join(", ")}) but couldn't write the topic right now: ${(e as Error).message.slice(0, 100)}. Try again in a few minutes.`, did: `${what}: writer failed` }; }

  const batch = opts.save === false ? [{ ...idea, n: 1 }] : scout.propose([idea], now);
  const mine = batch.find((i) => i.id === idea.id)!;
  if (opts.save === false) console.log(`topic line it would add:\n${topicLine(mine)}`);
  return {
    reply: [
      `From your ${what} I found: ${found.map((t) => t.name).join(", ")}.`,
      missing.length ? `Left out (no official page I can fact-check from): ${missing.join(", ")}.` : "",
      queued ? `Heads up: ${queued.has.join(", ")} ${queued.has.length > 1 ? "are" : "is"} already in your queue as "${queued.id}"${found.length > queued.has.length ? `; new here: ${found.filter((x) => !queued.has.includes(x.name)).map((x) => x.name).join(", ")}` : ""}. Reply "skip" if it's a repeat.` : "",
      `The video only uses facts from those pages, so wrong numbers in the post won't be repeated.`,
      "",
      ideasMessage(batch).replace(/^.*\n/, `Topic ideas waiting (yours is ${mine.n}):\n`),
    ].filter((l, i) => l || i > 2).join("\n"),
    did: `${what} → idea ${mine.n} "${idea.title}" (${found.length} sources${missing.length ? `, ${missing.length} dropped` : ""}${queued ? `, overlaps ${queued.id}` : ""})`,
  };
}

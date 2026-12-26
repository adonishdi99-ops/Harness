/**
 * store.ts — everything the harness keeps between runs, as plain files in the repo
 * (so you can read and edit all of it from GitHub on your phone):
 *
 *   content/briefs.json        what to make (you write these)
 *   runs/<id>/*.json           what each run produced (draft, scene, report)
 *   memory/lessons-learned.md  rules from YOUR review decisions (redo/kill reasons)
 *   memory/mistakes.json       automatic tally of which checks workers fail most
 *   memory/rejections.json     why the judge or the fact-check turned recent scripts down
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { BriefsFileSchema, type Brief } from "./draft.ts";

export class Store {
  constructor(public root: string) {}

  p(...parts: string[]) {
    return join(this.root, ...parts);
  }
  readText(rel: string, fallback = ""): string {
    const f = this.p(rel);
    return existsSync(f) ? readFileSync(f, "utf8") : fallback;
  }
  writeJson(rel: string, data: unknown) {
    const f = this.p(rel);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, JSON.stringify(data, null, 2) + "\n");
  }
  readJson<T>(rel: string): T {
    return JSON.parse(readFileSync(this.p(rel), "utf8")) as T;
  }

  // ---------- briefs ----------
  briefs(): Brief[] {
    return BriefsFileSchema.parse(JSON.parse(this.readText("content/briefs.json", '{"briefs":[]}'))).briefs;
  }
  saveBriefs(briefs: Brief[]) {
    this.writeJson("content/briefs.json", { briefs });
  }
  nextBrief(): Brief | undefined {
    return this.briefs().find((b) => b.status === "queued");
  }
  updateBrief(id: string, fn: (b: Brief) => void) {
    const all = this.briefs();
    const b = all.find((x) => x.id === id);
    if (!b) throw new Error(`brief ${id} not found`);
    fn(b);
    this.saveBriefs(all);
  }

  // ---------- runs ----------
  nextRunId(): string {
    const dir = this.p("runs");
    const nums = existsSync(dir)
      ? readdirSync(dir)
          .map((d) => /^vid_(\d+)$/.exec(d)?.[1])
          .filter(Boolean)
          .map(Number)
      : [];
    return `vid_${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, "0")}`;
  }

  // ---------- lessons (human) ----------
  appendLesson(entry: { date: string; runId: string; pillar: string; status: string; reason: string }) {
    const f = this.p("memory/lessons-learned.md");
    mkdirSync(join(f, ".."), { recursive: true });
    if (!existsSync(f)) writeFileSync(f, "# Lessons learned\n\nWritten from Adonis's review decisions. Workers read the most recent entries.\n");
    appendFileSync(f, `\n## ${entry.date} · ${entry.runId} · pillar=${entry.pillar} · status=${entry.status}\n- reason: ${entry.reason}\n`);
  }
  /** Last n lesson blocks, newest last. */
  recentLessons(n = 12): string {
    const blocks = this.readText("memory/lessons-learned.md").split(/\n(?=## )/).filter((b) => b.startsWith("## "));
    return blocks.slice(-n).join("\n").trim();
  }

  // ---------- mistakes (automatic) ----------
  /**
   * One tally per check, so the writer can be told which rules it really breaks.
   * Until 26 Dec only the promo checks (H…) were recognised here; Kobi's are E…, so 757 mistakes piled up in one "other"
   * bucket and the writer saw a single example of them all.
   */
  recordMistakes(errors: string[]) {
    const rel = "memory/mistakes.json";
    const m: Record<string, Mistake> = existsSync(this.p(rel)) ? this.readJson(rel) : {};
    for (const e of errors) {
      const key = /^([EHVR]\d+|compile|schema|json)\b/.exec(e)?.[1] ?? "other", last = e.slice(0, 200);
      const old = m[key], shape = shapeOf(last);
      // newest first, and only examples that differ in more than a beat number or a length
      const examples = [last, ...(old?.examples ?? []).filter((x) => shapeOf(x) !== shape)].slice(0, 3);
      m[key] = { count: (old?.count ?? 0) + 1, last, examples };
    }
    this.writeJson(rel, m);
  }
  topMistakes(n = 5): string {
    const rel = "memory/mistakes.json";
    if (!existsSync(this.p(rel))) return "";
    return Object.entries(this.readJson<Record<string, Mistake>>(rel))
      .filter(([k]) => k !== "other") // a mixed bag teaches nothing
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, n)
      .map(([k, v]) => `- ${k} (failed ${v.count}×), e.g. ${(v.examples ?? [v.last]).slice(0, 2).map((x) => clip(x.replace(/^\w+: /, ""), 130)).join(" / ")}`)
      .join("\n");
  }

  // ---------- rejections (automatic) ----------
  /** Why a reviewer said no. Only the newest KEEP_REJECTIONS stay, so a problem that stops happening fades out. */
  recordRejection(r: Rejection) {
    if (!r.why.length && !r.notes.length) return; // a low score without a comment still counts
    const rel = "memory/rejections.json", all: Rejection[] = existsSync(this.p(rel)) ? this.readJson(rel) : [];
    all.push({ ...r, notes: r.notes.slice(0, 4).map((x) => clip(x, 220)) });
    this.writeJson(rel, all.slice(-KEEP_REJECTIONS));
  }
  /** The most common reasons first, each with its newest examples. Short on purpose: Groq's free tier takes ~6,500 tokens. */
  topRejections(n = 4): string {
    const rel = "memory/rejections.json";
    if (!existsSync(this.p(rel))) return "";
    const all = this.readJson<Rejection[]>(rel), groups = new Map<string, { count: number; notes: string[] }>();
    for (const r of [...all].reverse()) // newest first
      for (const why of r.why) {
        const g = groups.get(why) ?? { count: 0, notes: [] };
        g.count++;
        // a judge's notes cover every weak score, so prefer the ones that name this one
        const own = r.by === "judge" ? r.notes.filter((x) => new RegExp(NAMES[why] ?? why, "i").test(x)) : r.notes;
        g.notes.push(...own);
        groups.set(why, g);
      }
    return [...groups].sort((a, b) => b[1].count - a[1].count).slice(0, n)
      .map(([why, g]) => `- ${RULES[why] ?? `weak ${why}`} (${g.count} of the last ${all.length} rejections)${g.notes.length ? `, e.g. ${g.notes.slice(0, 2).map((x) => clip(x, 130)).join(" / ")}` : ""}`)
      .join("\n");
  }
}

type Mistake = { count: number; last: string; examples?: string[] };
export type Rejection = {
  at: string; run: string; topic: string; by: "fact-check" | "judge";
  /** fact-check: "unsupported" | "wrong"; judge: every score under the bar ("hook", "clarity", …) */
  why: string[];
  notes: string[];
};
const KEEP_REJECTIONS = 40;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The same mistake in another beat, or off by another length, has the same shape. */
const shapeOf = (s: string) => s.replace(/"[^"]*"/g, '""').replace(/\d+/g, "#");
/** What each rejection means for the writer, as something to do. */
const RULES: Record<string, string> = {
  unsupported: "FACT-CHECK: said something the source doesn't say. If you can't point at the sentence in the source, cut it",
  wrong: "FACT-CHECK: got it wrong. Copy commands, names and ids exactly from the source",
  hook: "JUDGE: weak hook. Open on one specific moment or cost, not a general statement",
  clarity: "JUDGE: a beginner would get lost. Explain a term in a few words the first time, or leave it out",
  accuracy: "JUDGE: technically off",
  voice: "JUDGE: sounds written, not spoken",
  visuals: "JUDGE: the card repeats the words instead of showing the thing",
  cta: "JUDGE: weak ending",
  save: "JUDGE: nothing worth saving. Give the exact command, setting or step",
};
const NAMES: Record<string, string> = {
  hook: "hook|opening", clarity: "clarity|clear|explain|beginner|jargon", voice: "voice|tone|humou?r|sound|spoken", visuals: "visual|card|show",
  cta: "cta|call to action|ending|question", save: "save|actionable|step|command", accuracy: "accura|wrong|incorrect|conflat|command",
};

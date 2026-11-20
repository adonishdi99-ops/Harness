/**
 * store.ts — everything the harness keeps between runs, as plain files in the repo
 * (so you can read and edit all of it from GitHub on your phone):
 *
 *   content/briefs.json        what to make (you write these)
 *   runs/<id>/*.json           what each run produced (draft, scene, report)
 *   memory/lessons-learned.md  rules from YOUR review decisions (redo/kill reasons)
 *   memory/mistakes.json       automatic tally of which checks workers fail most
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
  recordMistakes(errors: string[]) {
    const rel = "memory/mistakes.json";
    const m: Record<string, { count: number; last: string }> = existsSync(this.p(rel)) ? this.readJson(rel) : {};
    for (const e of errors) {
      const key = /^(H\d+|compile|schema|json)/.exec(e)?.[1] ?? "other";
      m[key] = { count: (m[key]?.count ?? 0) + 1, last: e.slice(0, 200) };
    }
    this.writeJson(rel, m);
  }
  topMistakes(n = 5): string {
    const rel = "memory/mistakes.json";
    if (!existsSync(this.p(rel))) return "";
    const m = this.readJson<Record<string, { count: number; last: string }>>(rel);
    return Object.entries(m)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, n)
      .map(([k, v]) => `- ${k} (failed ${v.count}×), e.g. ${v.last}`)
      .join("\n");
  }
}

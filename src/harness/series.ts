/**
 * series.ts — videos that belong together (Part 1 / Part 2 of one topic).
 *
 * Each part's report carries series = { group, part, of }. An edit or restyle makes a NEW run id with the same
 * series, so "the current Part 2" is the newest run of that part that is still alive (not failed, killed, redone
 * or replaced by an edit). Publishing waits until every part's current run is approved, then goes in part order.
 */
import { existsSync, readdirSync } from "node:fs";
import type { KobiReport } from "./kobi.ts";
import { Store } from "./store.ts";

export type SeriesInfo = { group: string; part: number; of: number };
const DEAD = new Set(["failed", "killed", "redo", "edited"]);

function reports(store: Store): (KobiReport & { series?: SeriesInfo })[] {
  const dir = store.p("runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /^vid_\d+$/.test(n) && existsSync(store.p(`runs/${n}/report.json`))).sort()
    .map((n) => store.readJson<KobiReport & { series?: SeriesInfo }>(`runs/${n}/report.json`));
}

/** The current run of each part of a group (index = part number; undefined = that part has no live run). */
export function seriesMembers(store: Store, group: string): Map<number, KobiReport & { series?: SeriesInfo }> {
  const out = new Map<number, KobiReport & { series?: SeriesInfo }>();
  for (const r of reports(store)) if (r.series?.group === group && !DEAD.has(r.status)) out.set(r.series.part, r); // newest wins (sorted)
  return out;
}

/**
 * What "post" on this run should publish, in order. A single video → [itself]. A part → every part, in order,
 * but only once ALL parts are approved; otherwise a message saying which part is still waiting.
 */
export function publishPlan(root: string, runId: string): { runs: string[] } | { wait: string } {
  const store = new Store(root), r = store.readJson<KobiReport & { series?: SeriesInfo }>(`runs/${runId}/report.json`);
  if (!r.series) return { runs: [runId] };
  const m = seriesMembers(store, r.series.group), missing: string[] = [];
  for (let p = 1; p <= r.series.of; p++) {
    const x = m.get(p);
    if (!x) missing.push(`Part ${p} has no finished video (make or redo it first)`);
    else if (x.status !== "approved") missing.push(`Part ${p} (${x.id}) isn't approved yet: reply "post ${x.id}" when you're happy with it`);
  }
  if (missing.length) return { wait: `${runId} is Part ${r.series.part} of ${r.series.of}. Nothing posts until every part is approved, so they go out in order.\n${missing.join("\n")}` };
  return { runs: [...Array(r.series.of)].map((_, i) => m.get(i + 1)!.id) };
}

/**
 * publish.ts — after Adonis says "post": queue the video on TikTok, Instagram and YouTube through Buffer.
 *
 *   publishRun()      (publish workflow, started by "post")
 *     approved? → never twice (each platform's Buffer post id is saved as soon as Buffer accepts it) →
 *     video → Vercel Blob (public, stable URL: Buffer has no upload endpoint) → one createPost per channel, added to
 *     the channel's Buffer queue (Adonis sets the queue times in Buffer: US Eastern evenings) → report.publish
 *
 *   refreshPublished() (publish-status workflow, every 6 h)
 *     each queued post: status, live link, error, metrics (Buffer refreshes metrics daily; kept for 30 days after
 *     sending, for the analytics phase) → when every platform of a video is done (sent / failed), the temporary video
 *     file is deleted (Buffer fetches it when the post goes out, so not before) → WhatsApp: "live" / "failed".
 *
 * Nothing here runs without an approved video: the gate is report.decision.decision === "post".
 */
import { readdirSync, readFileSync } from "node:fs";
import { createPost, getPost, channels as listChannels, organizations, SERVICES, postInput, type BufferPost, type Service } from "./buffer.ts";
import type { ExplainerDraft } from "../explainer.schema.ts";
import type { KobiReport } from "./kobi.ts";
import { Store } from "./store.ts";
import { publishPlan, seriesMembers } from "./series.ts";

type FetchLike = typeof fetch;
export type PublishedPost = {
  service: Service; channelId?: string; postId?: string;
  /** Buffer's status (scheduled, sending, sent, error) or ours: "no-channel", "failed-to-queue". */
  status: string; dueAt?: string; sentAt?: string; link?: string; error?: string;
  metrics?: Record<string, number>; metricsAt?: string;
};
export type PublishState = { at: string; blobUrl?: string; blobDeleted?: boolean; posts: PublishedPost[]; notified?: string[] };
/** Storage for the temporary public video. Injectable so tests never touch Vercel. */
export type BlobStore = { put: (path: string, bytes: Buffer) => Promise<string>; del: (url: string) => Promise<void> };
export type PublishConfig = { enabled: boolean; services?: Service[]; organizationId?: string; audienceTimezone?: string;
  /** "HH:MM" in audienceTimezone. Each video takes the next free one. Empty/missing = Buffer's own queue. */
  slots?: string[] };

/** Minutes between this timezone's wall clock and UTC at a given instant (e.g. -300 for New York in winter). */
function tzOffsetMin(tz: string, at: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(at)).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at / 60000) * 60000) / 60000;
}
/** The UTC instant when the wall clock in tz shows y-m-d hh:mm (daylight saving handled). */
function wallToUtc(tz: string, y: number, m: number, d: number, hh: number, mm: number): number {
  const guess = Date.UTC(y, m, d, hh, mm);
  let t = guess - tzOffsetMin(tz, guess) * 60000;
  t = guess - tzOffsetMin(tz, t) * 60000; // second pass settles a clock-change day
  return t;
}
/**
 * Next free slot: the first configured time (in the audience's timezone) at least 20 minutes from now that no other
 * video already holds. All of a video's platforms share it.
 */
export function nextSlot(now: Date, tz: string, slots: string[], taken: Set<number>, after = 0): Date {
  const local = new Date(now.getTime() + tzOffsetMin(tz, now.getTime()) * 60000); // wall clock as if UTC
  const times = slots.map((s) => s.split(":").map(Number)).sort((a, b) => a[0] * 60 + a[1] - (b[0] * 60 + b[1]));
  for (let day = 0; day < 60; day++) {
    for (const [hh, mm] of times) {
      const t = wallToUtc(tz, local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day, hh, mm);
      if (t >= now.getTime() + 20 * 60000 && t > after && !taken.has(t)) return new Date(t);
    }
  }
  throw new Error("no free slot in the next 60 days");
}

/** Slots already held by other videos' scheduled posts (so two videos never go out at the same moment). */
function takenSlots(store: Store, exceptRunId: string): Set<number> {
  const taken = new Set<number>();
  let ids: string[] = [];
  try { ids = readdirSync(store.p("runs")).filter((n) => /^vid_\d+$/.test(n) && n !== exceptRunId); } catch { return taken; }
  for (const id of ids) {
    try {
      const r = store.readJson<{ publish?: PublishState }>(`runs/${id}/report.json`);
      for (const p of r.publish?.posts ?? []) if (p.postId && p.dueAt && p.status !== "error") taken.add(Date.parse(p.dueAt));
    } catch { /* unreadable report: ignore */ }
  }
  return taken;
}

/**
 * YouTube spacing (13 Dec): Buffer's free plan lets a YouTube channel take only 2 posts per 24 hours, counted from
 * when posts really go out (a few minutes after their time). The shared 19:00 / 00:00 UTC slots put a third YouTube
 * post inside 24 h every other day, and Buffer refused it ("daily posting limit reached"). So YouTube gets its own
 * time: the first one at or after the shared slot where no 3 YouTube posts fall within YT_GAP_MS (24 h + 30 min margin).
 */
export const YT_GAP_MS = 24.5 * 3600000;
export function youtubeSlot(base: number, others: number[], gap = YT_GAP_MS): number {
  // only the triples that include t: an old clash among other posts must not block every time
  const ok = (t: number) => {
    const all = [...others, t].sort((a, b) => a - b), k = all.indexOf(t);
    for (let i = Math.max(0, k - 2); i <= k && i + 2 < all.length; i++) if (all[i + 2] - all[i] < gap) return false;
    return true;
  };
  const candidates = [base, ...others.map((o) => o + gap)].filter((t) => t >= base).sort((a, b) => a - b);
  for (const t of candidates) if (ok(t)) return t;
  return Math.max(base, ...others) + gap; // never reached: the last candidate always fits
}

/** Other videos' YouTube posts (sent or still waiting, not failed), read live from Buffer when possible, since a
 *  time moved by hand in Buffer isn't in the report until the next status check. Only the last 3 days matter. */
async function youtubeTimes(store: Store, exceptRunId: string, now: Date, o: { key: string; fetchImpl?: FetchLike }): Promise<number[]> {
  let ids: string[] = [];
  try { ids = readdirSync(store.p("runs")).filter((n) => /^vid_\d+$/.test(n) && n !== exceptRunId); } catch { return []; }
  const since = now.getTime() - 3 * 86400000, out: number[] = [];
  for (const id of ids) {
    let r: { publish?: PublishState };
    try { r = store.readJson<{ publish?: PublishState }>(`runs/${id}/report.json`); } catch { continue; }
    for (const p of r.publish?.posts ?? []) {
      if (p.service !== "youtube" || !p.postId) continue;
      const known = Date.parse(p.sentAt ?? p.dueAt ?? "");
      if (!(known >= since)) continue; // long gone
      let status = p.status, t = known;
      try { const b = await getPost(p.postId, o); if (b) { status = b.status; t = Date.parse(b.sentAt ?? b.dueAt ?? "") || t; } } catch { /* keep what the report says */ }
      if (status !== "error" && t >= since) out.push(t);
    }
  }
  return out;
}

const FINAL = new Set(["sent", "error", "no-channel", "failed-to-queue"]);
const METRICS_DAYS = 30;

/** Vercel Blob via the official package; token = the store's read-write token (GitHub secret). */
export async function vercelBlob(token: string): Promise<BlobStore> {
  const { put, del } = await import("@vercel/blob");
  return {
    put: async (path, bytes) => (await put(path, bytes, { access: "public", token, contentType: "video/mp4", addRandomSuffix: true })).url,
    del: async (url) => { await del(url, { token }); },
  };
}

const CITY: Record<string, string> = { "America/New_York": "New York", "America/Los_Angeles": "Los Angeles", "Europe/London": "London", "Africa/Lagos": "Lagos" };
/** "Tue 1 Dec, 19:00 New York (01:00 Lagos)": the audience's clock (config publish.audienceTimezone), then Adonis's. */
export const slotTime = (iso?: string | null, tz = "America/New_York") => {
  if (!iso) return "";
  const d = new Date(iso), city = CITY[tz] ?? tz;
  const there = d.toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const lagos = d.toLocaleString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });
  return tz === "Africa/Lagos" ? `${there} Lagos` : `${there} ${city} (${lagos} Lagos)`;
};

export async function publishRun(opts: {
  root: string; runId: string; videoPath: string; env: Record<string, string | undefined>;
  blob?: BlobStore; fetchImpl?: FetchLike; now?: Date;
}): Promise<{ state: PublishState; summary: string }> {
  const store = new Store(opts.root), now = opts.now ?? new Date();
  const cfg = (store.readJson<{ publish?: PublishConfig }>("config/harness.json").publish ?? { enabled: false }) as PublishConfig;
  const path = `runs/${opts.runId}/report.json`;
  const report = store.readJson<KobiReport & { publish?: PublishState }>(path);
  if (report.decision?.decision !== "post") throw new Error(`${opts.runId} isn't approved (decision: ${report.decision?.decision ?? "none"}); only "post" publishes`);
  // a part of a two-parter only goes out once every part is approved (publishPlan), and never before the part before it
  let after = 0, titleSuffix = "";
  if (report.series) {
    const plan = publishPlan(opts.root, opts.runId);
    if ("wait" in plan) throw new Error(plan.wait);
    titleSuffix = ` (Part ${report.series.part})`;
    const prev = report.series.part > 1 ? seriesMembers(store, report.series.group).get(report.series.part - 1) : undefined;
    const prevDue = (prev?.publish?.posts ?? []).map((p) => (p.postId && p.dueAt ? Date.parse(p.dueAt) : 0));
    if (prev && !prevDue.some((x) => x > 0)) throw new Error(`Part ${report.series.part - 1} (${prev.id}) must be queued first`);
    after = Math.max(0, ...prevDue);
  }
  if (!cfg.enabled) throw new Error("publishing is switched off (config/harness.json → publish.enabled)");
  const key = opts.env.BUFFER_API_KEY;
  if (!key) throw new Error("BUFFER_API_KEY is not set (GitHub secret)");
  const services = cfg.services ?? [...SERVICES];
  const state: PublishState = report.publish ?? { at: now.toISOString(), posts: [] };
  const save = () => { report.publish = state; store.writeJson(path, report); };
  // never twice: a platform that already has a Buffer post is left alone; every other one (not connected yet, or
  // Buffer refused it) is tried again, so "fix it in Buffer, then post again" works
  const todo = services.filter((s) => !state.posts.some((p) => p.service === s && p.postId));
  if (!todo.length) return { state, summary: `${opts.runId} is already queued everywhere; nothing sent again.` };

  const draft = store.readJson<ExplainerDraft>(`runs/${opts.runId}/draft.json`);
  if (!state.blobUrl) {
    const blob = opts.blob ?? (opts.env.BLOB_READ_WRITE_TOKEN ? await vercelBlob(opts.env.BLOB_READ_WRITE_TOKEN) : undefined);
    if (!blob) throw new Error("BLOB_READ_WRITE_TOKEN is not set (GitHub secret): Buffer needs the video at a public URL");
    state.blobUrl = await blob.put(`kobi/${opts.runId}.mp4`, readFileSync(opts.videoPath));
    save(); // a retry reuses this file instead of uploading again
  }
  // one exact time for every platform of this video: reuse the time its other platforms already have (a retry),
  // otherwise the next free audience-evening slot. No slots configured → Buffer's own queue decides.
  let dueAt: string | undefined;
  if (cfg.slots?.length) {
    const tz = cfg.audienceTimezone ?? "America/New_York";
    const have = state.posts.find((p) => p.service !== "youtube" && p.postId && p.dueAt && Date.parse(p.dueAt) > now.getTime() + 10 * 60000)?.dueAt;
    dueAt = have ?? nextSlot(now, tz, cfg.slots, takenSlots(store, opts.runId), after).toISOString();
  }
  const o = { key, fetchImpl: opts.fetchImpl };
  const orgId = cfg.organizationId ?? (await organizations(o))[0]?.id;
  if (!orgId) throw new Error("this Buffer account has no organization");
  const chans = await listChannels(orgId, o);
  for (const service of todo) {
    state.posts = state.posts.filter((p) => p.service !== service); // drop an earlier failed try
    const ch = chans.find((c) => c.service === service && !c.isDisconnected && !c.isLocked);
    if (!ch) { state.posts.push({ service, status: "no-channel", error: `no connected ${service} channel in Buffer` }); continue; }
    // YouTube: its own time when the shared one would be a third YouTube post within 24 h (Buffer free-plan limit)
    let due = dueAt;
    if (service === "youtube" && dueAt) due = new Date(youtubeSlot(Date.parse(dueAt), await youtubeTimes(store, opts.runId, now, o))).toISOString();
    try {
      const r = await createPost(postInput(service, ch.id, draft, state.blobUrl, due, titleSuffix), o);
      if (r.post) state.posts.push({ service, channelId: ch.id, postId: r.post.id, status: r.post.status,
        // Buffer's answer if it gives one, otherwise the time we asked for
        dueAt: r.post.dueAt ?? due,
        // Buffer: "a paused queue means scheduled posts won't be published" (custom-time posts included)
        ...(ch.isQueuePaused ? { error: "this channel's Buffer queue is paused: it won't go out until you resume it" } : {}) });
      else state.posts.push({ service, channelId: ch.id, status: "failed-to-queue", error: r.error });
    } catch (e) { state.posts.push({ service, channelId: ch.id, status: "failed-to-queue", error: (e as Error).message }); }
    save();
  }
  return { state, summary: summarize(opts.runId, report.topic.title, state, cfg.audienceTimezone) };
}

const NAME: Record<Service, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };
export function summarize(runId: string, title: string, s: PublishState, tz?: string): string {
  const lines = s.posts.map((p) => p.postId
    ? `• ${NAME[p.service]}: queued${p.dueAt ? ` for ${slotTime(p.dueAt, tz)}` : ""}${p.error ? ` (${p.error})` : ""}`
    : `• ${NAME[p.service]}: NOT queued: ${p.error ?? p.status}`);
  return [`${runId} ("${title}")`, ...lines, s.posts.some((p) => !p.postId) ? `Fix it in Buffer, then send "post ${runId}" again: only the missing ones are retried.` : ""].filter(Boolean).join("\n");
}

/** Status, links, errors and metrics for queued posts; deletes the temporary video once a video is fully done. */
export async function refreshPublished(opts: { root: string; env: Record<string, string | undefined>; blob?: BlobStore; fetchImpl?: FetchLike; now?: Date }): Promise<string[]> {
  const store = new Store(opts.root), now = opts.now ?? new Date(), key = opts.env.BUFFER_API_KEY, messages: string[] = [];
  if (!key) return [];
  const o = { key, fetchImpl: opts.fetchImpl };
  let runs: string[] = [];
  try { runs = readdirSync(store.p("runs")).filter((n) => /^vid_\d+$/.test(n)).sort(); } catch { return []; }
  for (const id of runs) {
    const path = `runs/${id}/report.json`;
    let report: KobiReport & { publish?: PublishState };
    try { report = store.readJson(path); } catch { continue; }
    const s = report.publish;
    if (!s?.posts.length) continue;
    let changed = false;
    for (const p of s.posts) {
      if (!p.postId || p.status === "error") continue;
      const recentlySent = p.status === "sent" && p.sentAt && (now.getTime() - Date.parse(p.sentAt)) / 864e5 <= METRICS_DAYS;
      if (p.status === "sent" && !recentlySent) continue;
      let b: BufferPost;
      try { b = await getPost(p.postId, o); } catch (e) { console.warn(`publish-status: ${id} ${p.service}: ${(e as Error).message}`); continue; }
      p.status = b.status; p.dueAt = b.dueAt ?? p.dueAt; p.sentAt = b.sentAt ?? p.sentAt; p.link = b.externalLink ?? p.link;
      if (b.error?.message) p.error = b.error.message;
      if (b.metrics?.length) { p.metrics = Object.fromEntries(b.metrics.map((m) => [m.type, m.value])); p.metricsAt = now.toISOString(); }
      changed = true;
    }
    const done = s.posts.every((p) => FINAL.has(p.status));
    if (done && s.blobUrl && !s.blobDeleted) {
      const blob = opts.blob ?? (opts.env.BLOB_READ_WRITE_TOKEN ? await vercelBlob(opts.env.BLOB_READ_WRITE_TOKEN) : undefined);
      if (blob) { try { await blob.del(s.blobUrl); s.blobDeleted = true; changed = true; } catch (e) { console.warn(`publish-status: couldn't delete ${s.blobUrl}: ${(e as Error).message}`); } }
    }
    // one message per event, never repeated
    s.notified ??= [];
    for (const p of s.posts) {
      const tag = `${p.service}:${p.status}`;
      if ((p.status === "sent" || p.status === "error") && !s.notified.includes(tag)) {
        s.notified.push(tag); changed = true;
        messages.push(p.status === "sent" ? `${id} is live on ${NAME[p.service]}${p.link ? `: ${p.link}` : ""}` : `${id} FAILED on ${NAME[p.service]}: ${p.error ?? "no reason given"}`);
      }
    }
    if (changed) { report.publish = s; store.writeJson(path, report); }
  }
  return messages;
}

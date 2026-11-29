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
export type PublishConfig = { enabled: boolean; services?: Service[]; organizationId?: string; audienceTimezone?: string };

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
  const o = { key, fetchImpl: opts.fetchImpl };
  const orgId = cfg.organizationId ?? (await organizations(o))[0]?.id;
  if (!orgId) throw new Error("this Buffer account has no organization");
  const chans = await listChannels(orgId, o);
  for (const service of todo) {
    state.posts = state.posts.filter((p) => p.service !== service); // drop an earlier failed try
    const ch = chans.find((c) => c.service === service && !c.isDisconnected && !c.isLocked);
    if (!ch) { state.posts.push({ service, status: "no-channel", error: `no connected ${service} channel in Buffer` }); continue; }
    try {
      const r = await createPost(postInput(service, ch.id, draft, state.blobUrl), o);
      if (r.post) state.posts.push({ service, channelId: ch.id, postId: r.post.id, status: r.post.status, dueAt: r.post.dueAt ?? undefined,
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

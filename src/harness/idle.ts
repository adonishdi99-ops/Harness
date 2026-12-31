/**
 * idle.ts — so posting can never stop without Adonis hearing about it.
 *
 * What happened (27–30 Dec): he hadn't messaged the bot for a day, so Meta refused every free-form message, previews
 * included (code 131047). The template alerts still counted as sent, but their link opened a GitHub run page, not the video.
 * Nothing was approved, so nothing posted for four days, and nothing said so.
 *
 *   videoLink()   a link that plays the video itself. It works inside a template, so also outside Meta's 24 h window.
 *   idleAlert()   videos wait, but nothing went out for 24 h and nothing is scheduled → one reminder a day
 */
import { existsSync } from "node:fs";
import type { KobiReport } from "./kobi.ts";
import type { Store } from "./store.ts";

const LOG = "memory/idle-alert.json", DAY = 86400000;
/** scripts/media-release.sh deletes files after 30 days. */
const MEDIA_DAYS = 29;

/** The video on the kobi-media release (public while the repo is public; a private repo would ask for a GitHub login). */
export const videoLink = (id: string, repo: string | undefined): string | undefined =>
  repo && /^vid_\d+$/.test(id) ? `https://github.com/${repo}/releases/download/kobi-media/${id}__video.mp4` : undefined;

export const hasMedia = (r: Pick<KobiReport, "createdAt">, now: Date) => now.getTime() - Date.parse(r.createdAt) < MEDIA_DAYS * DAY;

/** The three template values for a reminder, or null when all is well. Remembers when it last reminded him. */
export function idleAlert(store: Store, runs: KobiReport[], now: Date, repo?: string): [string, string, string] | null {
  const waiting = runs.filter((r) => r.status === "awaiting-review" && hasMedia(r, now)).reverse(); // newest first
  if (!waiting.length) return null;
  const due = runs.flatMap((r) => r.publish?.posts ?? [])
    .filter((p) => p.service !== "youtube" && ["scheduled", "sending", "sent"].includes(p.status)) // YouTube trails behind on its own clock
    .map((p) => Date.parse(p.sentAt ?? p.dueAt ?? "")).filter(Number.isFinite);
  const last = due.length ? Math.max(...due) : 0;
  if (last > now.getTime() - DAY) return null;
  const told = existsSync(store.p(LOG)) ? Date.parse(store.readJson<{ at: string }>(LOG).at) : 0;
  if (now.getTime() - told < 20 * 3600000) return null; // the check runs every 6 h
  store.writeJson(LOG, { at: now.toISOString() });
  const n = waiting.length, days = last ? Math.floor((now.getTime() - last) / DAY) : 0;
  return [
    `Nothing has posted for ${days ? `${days} day${days > 1 ? "s" : ""}` : "a while"}: ${n} video${n > 1 ? "s" : ""} waiting for your decision`,
    `Newest: ${waiting.slice(0, 3).map((r) => `${r.id} ${r.topic.title}`).join(" · ")} · reply "status" to get every video with its link`,
    videoLink(waiting[0].id, repo) ?? "https://github.com",
  ];
}

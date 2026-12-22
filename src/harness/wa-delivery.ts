/**
 * wa-delivery.ts — remember WhatsApp alerts that Meta accepted but never delivered.
 *
 * Why: the API answers "sent" even when Meta later drops the message (e.g. a MARKETING template over its
 * limit). Meta only tells us afterwards, as a "failed" receipt to the webhook. Vercel's free plan keeps
 * logs for 1 hour, so the relay hands each failure to the `wa-delivery` workflow, which saves it here:
 *   memory/wa-delivery.json         the last 50 failures (message id, code, Meta's reason, which video)
 *   runs/<vid>/report.json          whatsappFailed on the video whose alert it was
 * and "status" on WhatsApp mentions a recent one, so Adonis knows an alert went missing and why.
 * Stored: message id, code, reason. Never his number or the message text.
 */
import { hashId } from "./whatsapp.ts";
import { existsSync } from "node:fs";
import type { Store } from "./store.ts";

export type DeliveryFailure = { at: string; messageId: string; code?: number; reason: string; runId?: string };
export const DELIVERY_LOG = "memory/wa-delivery.json";

/** What the common codes mean, in plain words (Meta's own text is kept too). */
const MEANING: Record<number, string> = {
  131049: "Meta held back a marketing message",
  131047: "more than 24 h since you last messaged the bot",
  131026: "WhatsApp couldn't deliver to the number",
  132001: "template not approved or missing",
  130472: "Meta held it back as part of an experiment",
};
export const meaning = (f: Pick<DeliveryFailure, "code" | "reason">) => (f.code && MEANING[f.code]) || f.reason || "no reason given";

/** `runs` = listRuns(store) (passed in so this file doesn't import wa-command.ts, which imports this one). */
export function recordDeliveryFailure(store: Store, runs: { id: string; whatsappMessageIds?: string[] }[], f: Omit<DeliveryFailure, "runId">): DeliveryFailure {
  f = { ...f, messageId: hashId(f.messageId) };
  const run = runs.find((r) => r.whatsappMessageIds?.some((x) => hashId(x) === f.messageId));
  const entry: DeliveryFailure = { ...f, reason: f.reason.slice(0, 300), ...(run ? { runId: run.id } : {}) };
  const log = existsSync(store.p(DELIVERY_LOG)) ? store.readJson<DeliveryFailure[]>(DELIVERY_LOG) ?? [] : [];
  if (log.some((x) => hashId(x.messageId) === f.messageId)) return entry; // Meta resends receipts
  store.writeJson(DELIVERY_LOG, [...log, entry].slice(-50));
  if (run) {
    const rel = `runs/${run.id}/report.json`;
    const report = store.readJson<Record<string, unknown>>(rel);
    store.writeJson(rel, { ...report, whatsappFailed: { at: entry.at, messageId: entry.messageId, code: entry.code, reason: entry.reason } });
  }
  return entry;
}

/** One line for the "status" reply when an alert failed in the last 48 h, else "". */
export function deliveryNote(store: Store, now: Date): string {
  if (!existsSync(store.p(DELIVERY_LOG))) return "";
  const recent = (store.readJson<DeliveryFailure[]>(DELIVERY_LOG) ?? []).filter((f) => now.getTime() - Date.parse(f.at) < 48 * 3600e3);
  if (!recent.length) return "";
  const f = recent[recent.length - 1];
  const more = recent.length > 1 ? ` (${recent.length} in the last 48 h)` : "";
  return `Missed alert: ${f.runId ? `the one for ${f.runId}` : "a message"} wasn't delivered${more}, ${f.at.slice(5, 16).replace("T", " ")} UTC: ${meaning(f)}${f.code ? ` (${f.code})` : ""}.`;
}

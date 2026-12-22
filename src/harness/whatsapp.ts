/**
 * whatsapp.ts — Harness → Adonis on WhatsApp, through Meta's WhatsApp Cloud API (test number of the
 * "Harness Agent Employees" app). Only ever messages WHATSAPP_TO.
 *
 * WhatsApp rule that shapes this file: a business can send free-form text only within 24 h of the
 * person's last message. Outside that window it must use a pre-approved template. So every alert
 * tries the templates in TEMPLATES order, then a plain-text fallback.
 *
 * Why two templates: Meta re-filed "video_ready" as MARKETING (its friendly wording reads like a promo),
 * and marketing templates are silently dropped or capped even though the API says "sent". REVIEW_NOTICE
 * is worded as a dry account notice so it gets filed as UTILITY, which is delivered. Until Meta approves
 * it, sending it fails and notify() falls through to video_ready, so nothing is lost while it's in review.
 *
 * Notifications are best-effort: a WhatsApp problem is logged and never fails a video run.
 */
import { createHash } from "node:crypto";
type FetchLike = typeof fetch;
export type WaConfig = { phoneNumberId: string; wabaId: string; apiVersion: string };
export type WaEnv = { token?: string; to?: string };

export type WaTemplate = { name: string; language: string; category: "UTILITY"; body: string; example: readonly string[] };

/** Service notice: facts only, no greeting, no "watch", no channel name, so Meta's classifier sees an account update. */
export const REVIEW_NOTICE: WaTemplate = {
  name: "harness_review_notice",
  language: "en",
  category: "UTILITY",
  // {{1}} item, {{2}} status, {{3}} review link. Variables can't start or end the body; fixed text keeps the ratio Meta wants.
  body: "Account notice from Harness: an item in your review queue was updated.\n\nItem: {{1}}\nStatus: {{2}}\nReview link: {{3}}\n\nNo action is taken on this item until you reply with a decision.",
  example: ["New Kobi video ready: Your .env file is on GitHub", "Judge 4.2/5 · voice Mako · 58 s", "https://github.com/adonishdi99-ops/Harness/actions/runs/123"],
};

export const TEMPLATE: WaTemplate = {
  name: "video_ready",
  language: "en",
  category: "UTILITY",
  // {{1}} what happened, {{2}} details (judge score / failure), {{3}} link to watch and review
  // Meta rejects templates with too many variables for their length, so the fixed text is generous.
  body: "Hi Adonis, Harness has an update for you on the Kobi Explains channel.\n\nWhat happened: {{1}}\n\nDetails: {{2}}\n\nOpen this link to watch the video and review it: {{3}}\n\nNothing gets posted until you approve it.",
  example: ["New Kobi video ready: Your .env file is on GitHub", "Judge 4.2/5 · voice Mako · 58 s", "https://github.com/adonishdi99-ops/Harness/actions/runs/123"],
};

/** Tried in this order. The first one Meta accepts is used. */
export const TEMPLATES: readonly WaTemplate[] = [REVIEW_NOTICE, TEMPLATE];

const api = (cfg: WaConfig, path: string) => `https://graph.facebook.com/${cfg.apiVersion}/${path}`;

async function post(url: string, token: string, body: unknown, fetchImpl: FetchLike) {
  const r = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as Record<string, unknown>;
}

/** Template params can't contain newlines/tabs or 4+ spaces (Meta rule). */
export const cleanParam = (s: string) => s.replace(/[\n\t]+/g, " · ").replace(/ {4,}/g, " ").trim().slice(0, 900);

/**
 * What we store instead of Meta's message id. A raw "wamid…" has Adonis's phone number inside it (base64), and this repo is
 * public (22 Dec). A one-way hash still lets a swipe-reply be matched to its video. Hashing a hash changes nothing, so old and
 * new values compare safely. relay/api/whatsapp.ts has the same function (it can't import from here): keep them equal (tested).
 */
export const hashId = (id: string) => (/^wa_[0-9a-f]{24}$/.test(id) || !id ? id : `wa_${createHash("sha256").update(id).digest("hex").slice(0, 24)}`);

/** The (hashed) id Meta gives a sent message ("wamid..."). When Adonis swipe-replies, the webhook carries it back as context.id. */
export const messageId = (r: Record<string, unknown>) => { const id = (r.messages as { id?: string }[] | undefined)?.[0]?.id; return id && hashId(id); };

export async function sendTemplate(cfg: WaConfig, env: Required<WaEnv>, params: [string, string, string], fetchImpl: FetchLike = fetch, tpl: WaTemplate = TEMPLATE) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, {
    messaging_product: "whatsapp", to: env.to, type: "template",
    template: { name: tpl.name, language: { code: tpl.language }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text: cleanParam(text) })) }] },
  }, fetchImpl);
}

export async function sendText(cfg: WaConfig, env: Required<WaEnv>, text: string, fetchImpl: FetchLike = fetch) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, { messaging_product: "whatsapp", to: env.to, type: "text", text: { body: text.slice(0, 4000), preview_url: true } }, fetchImpl);
}

/** Submit a template for Meta's review (once). "already exists" counts as fine. */
export async function createTemplate(cfg: WaConfig, token: string, fetchImpl: FetchLike = fetch, tpl: WaTemplate = TEMPLATE): Promise<string> {
  try {
    const r = await post(api(cfg, `${cfg.wabaId}/message_templates`), token, {
      name: tpl.name, language: tpl.language, category: tpl.category,
      components: [{ type: "BODY", text: tpl.body, example: { body_text: [tpl.example] } }],
    }, fetchImpl);
    return `submitted (id ${r.id}, status ${r.status})`;
  } catch (e) {
    if (/already exists|2388024|duplicate/i.test((e as Error).message)) return "already exists";
    // Meta may re-file the template under another category (e.g. MARKETING); it still exists.
    if (/2388026|category .* doesn't match/i.test((e as Error).message)) return "already exists (Meta changed its category)";
    throw e;
  }
}

/**
 * Incoming messages reach the webhook only if the WhatsApp Business Account (WABA) lists our app in
 * "subscribed_apps". Subscribing the app to the "messages" field is the other half; both are needed.
 */
export async function subscribedApps(cfg: WaConfig, token: string, subscribe = false, fetchImpl: FetchLike = fetch): Promise<string> {
  const url = api(cfg, `${cfg.wabaId}/subscribed_apps`);
  if (subscribe) {
    const p = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (!p.ok) return `subscribe failed ${p.status}: ${(await p.text()).slice(0, 300)}`;
  }
  const r = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const j = (await r.json()) as { data?: { whatsapp_business_api_data?: { name?: string; id?: string } }[]; error?: { message: string } };
  if (!r.ok) return `error ${r.status}: ${j.error?.message}`;
  const names = (j.data ?? []).map((d) => d.whatsapp_business_api_data?.name ?? d.whatsapp_business_api_data?.id ?? "?");
  return names.length ? names.join(", ") : "NONE (incoming messages will not be delivered)";
}

export async function templateStatus(cfg: WaConfig, token: string, fetchImpl: FetchLike = fetch, tpl: WaTemplate = TEMPLATE): Promise<string> {
  const r = await fetchImpl(api(cfg, `${cfg.wabaId}/message_templates?name=${tpl.name}&fields=name,status,category`), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const j = (await r.json()) as { data?: { name: string; status: string; category: string }[]; error?: { message: string } };
  if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${j.error?.message}`);
  const t = j.data?.find((x) => x.name === tpl.name);
  return t ? `${t.status} (${t.category})` : "not created";
}

/**
 * Upload a video to Meta, then send it as a video message (≤ 16 MB; render.ts makes preview.mp4 fit).
 * Free-form, so it only arrives inside the 24 h window, i.e. after Adonis has messaged the bot recently.
 */
export async function sendVideo(cfg: WaConfig, env: Required<WaEnv>, file: { bytes: Uint8Array; name: string }, caption: string, fetchImpl: FetchLike = fetch) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "video/mp4");
  form.append("file", new Blob([new Uint8Array(file.bytes)], { type: "video/mp4" }), file.name);
  const up = await fetchImpl(api(cfg, `${cfg.phoneNumberId}/media`), { method: "POST", headers: { authorization: `Bearer ${env.token}` }, body: form, signal: AbortSignal.timeout(120000) });
  const upText = await up.text();
  if (!up.ok) throw new Error(`WhatsApp media upload ${up.status}: ${upText.slice(0, 300)}`);
  const media = JSON.parse(upText) as { id: string };
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, { messaging_product: "whatsapp", to: env.to, type: "video", video: { id: media.id, caption: caption.slice(0, 1000) } }, fetchImpl);
}

/**
 * Best-effort alert: each template in TEMPLATES order, then plain text (works only inside the 24 h window).
 * The result names the template that went out, so a report shows which one Adonis actually got.
 * `out.messageIds` collects the ids of what was sent, so a swipe-reply can be matched to this video.
 */
export async function notify(cfg: WaConfig | undefined, envIn: WaEnv, params: [string, string, string], fetchImpl: FetchLike = fetch, out?: { messageIds: string[] }): Promise<string> {
  if (!cfg || !envIn.token || !envIn.to) return "skipped (WhatsApp not configured)";
  const env = envIn as Required<WaEnv>;
  const keep = (r: Record<string, unknown>) => { const id = messageId(r); if (id && out) out.messageIds.push(id); };
  let last = "";
  for (const tpl of TEMPLATES) {
    try {
      keep(await sendTemplate(cfg, env, params, fetchImpl, tpl));
      return `sent (template ${tpl.name})`;
    } catch (e) { last = (e as Error).message; } // e.g. the new one is still in Meta's review: try the next
  }
  try {
    keep(await sendText(cfg, env, `Harness update: ${params[0]}\n\n${params[1]}\n\nWatch and review: ${params[2]}`, fetchImpl));
    return `sent (text; templates failed: ${last.slice(0, 120)})`;
  } catch (e2) {
    return `failed: ${(e2 as Error).message.slice(0, 200)}`;
  }
}

/** Meta's pre-approved sample template: proves the token, number and recipient are right. */
export async function sendHelloWorld(cfg: WaConfig, env: Required<WaEnv>, fetchImpl: FetchLike = fetch) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, {
    messaging_product: "whatsapp", to: env.to, type: "template", template: { name: "hello_world", language: { code: "en_US" } },
  }, fetchImpl);
}

/**
 * A picture Adonis sent (WhatsApp screenshot → topic idea). Meta's two steps: GET /{media-id} gives a short-lived
 * URL, then that URL with the same token gives the bytes. Images only, at most 5 MB (WhatsApp's own image limit).
 */
export async function downloadMedia(cfg: WaConfig, token: string, mediaId: string, fetchImpl: FetchLike = fetch): Promise<{ mime: string; base64: string }> {
  if (!/^[\w-]+$/.test(mediaId)) throw new Error("bad media id");
  const auth = { authorization: `Bearer ${token}` };
  const meta = await fetchImpl(api(cfg, mediaId), { headers: auth, signal: AbortSignal.timeout(15000) });
  if (!meta.ok) throw new Error(`media lookup HTTP ${meta.status}`);
  const m = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
  if (!m.url) throw new Error("media lookup gave no url");
  const mime = (m.mime_type ?? "image/jpeg").split(";")[0].trim();
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw new Error(`not a picture (${mime})`);
  if ((m.file_size ?? 0) > 5_000_000) throw new Error("picture is over 5 MB");
  const r = await fetchImpl(m.url, { headers: auth, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`media download HTTP ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > 5_000_000) throw new Error("picture is over 5 MB");
  return { mime, base64: bytes.toString("base64") };
}

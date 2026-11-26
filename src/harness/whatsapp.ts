/**
 * whatsapp.ts — Harness → Adonis on WhatsApp, through Meta's WhatsApp Cloud API (test number of the
 * "Harness Agent Employees" app). Only ever messages WHATSAPP_TO.
 *
 * WhatsApp rule that shapes this file: a business can send free-form text only within 24 h of the
 * person's last message. Outside that window it must use a pre-approved TEMPLATE. So every alert
 * goes out as the "video_ready" template, with a plain-text fallback.
 *
 * Notifications are best-effort: a WhatsApp problem is logged and never fails a video run.
 */
type FetchLike = typeof fetch;
export type WaConfig = { phoneNumberId: string; wabaId: string; apiVersion: string };
export type WaEnv = { token?: string; to?: string };

export const TEMPLATE = {
  name: "video_ready",
  language: "en",
  category: "UTILITY",
  // {{1}} what happened, {{2}} details (judge score / failure), {{3}} link to watch and review
  // Meta rejects templates with too many variables for their length, so the fixed text is generous.
  body: "Hi Adonis, Harness has an update for you on the Kobi Explains channel.\n\nWhat happened: {{1}}\n\nDetails: {{2}}\n\nOpen this link to watch the video and review it: {{3}}\n\nNothing gets posted until you approve it.",
  example: ["New Kobi video ready: Your .env file is on GitHub", "Judge 4.2/5 · voice Mako · 58 s", "https://github.com/adonishdi99-ops/Harness/actions/runs/123"],
} as const;

const api = (cfg: WaConfig, path: string) => `https://graph.facebook.com/${cfg.apiVersion}/${path}`;

async function post(url: string, token: string, body: unknown, fetchImpl: FetchLike) {
  const r = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as Record<string, unknown>;
}

/** Template params can't contain newlines/tabs or 4+ spaces (Meta rule). */
export const cleanParam = (s: string) => s.replace(/[\n\t]+/g, " · ").replace(/ {4,}/g, " ").trim().slice(0, 900);

export async function sendTemplate(cfg: WaConfig, env: Required<WaEnv>, params: [string, string, string], fetchImpl: FetchLike = fetch) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, {
    messaging_product: "whatsapp", to: env.to, type: "template",
    template: { name: TEMPLATE.name, language: { code: TEMPLATE.language }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text: cleanParam(text) })) }] },
  }, fetchImpl);
}

export async function sendText(cfg: WaConfig, env: Required<WaEnv>, text: string, fetchImpl: FetchLike = fetch) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, { messaging_product: "whatsapp", to: env.to, type: "text", text: { body: text.slice(0, 4000), preview_url: true } }, fetchImpl);
}

/** Submit the template for Meta's review (once). "already exists" counts as fine. */
export async function createTemplate(cfg: WaConfig, token: string, fetchImpl: FetchLike = fetch): Promise<string> {
  try {
    const r = await post(api(cfg, `${cfg.wabaId}/message_templates`), token, {
      name: TEMPLATE.name, language: TEMPLATE.language, category: TEMPLATE.category,
      components: [{ type: "BODY", text: TEMPLATE.body, example: { body_text: [TEMPLATE.example] } }],
    }, fetchImpl);
    return `submitted (id ${r.id}, status ${r.status})`;
  } catch (e) {
    if (/already exists|2388024|duplicate/i.test((e as Error).message)) return "already exists";
    // Meta may re-file the template under another category (e.g. MARKETING); it still exists.
    if (/2388026|category .* doesn't match/i.test((e as Error).message)) return "already exists (Meta changed its category)";
    throw e;
  }
}

export async function templateStatus(cfg: WaConfig, token: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const r = await fetchImpl(api(cfg, `${cfg.wabaId}/message_templates?name=${TEMPLATE.name}&fields=name,status,category`), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const j = (await r.json()) as { data?: { name: string; status: string; category: string }[]; error?: { message: string } };
  if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${j.error?.message}`);
  const t = j.data?.find((x) => x.name === TEMPLATE.name);
  return t ? `${t.status} (${t.category})` : "not created";
}

/** Best-effort alert: template first, then plain text (works only inside the 24 h window). */
export async function notify(cfg: WaConfig | undefined, envIn: WaEnv, params: [string, string, string], fetchImpl: FetchLike = fetch): Promise<string> {
  if (!cfg || !envIn.token || !envIn.to) return "skipped (WhatsApp not configured)";
  const env = envIn as Required<WaEnv>;
  try {
    await sendTemplate(cfg, env, params, fetchImpl);
    return "sent (template)";
  } catch (e1) {
    try {
      await sendText(cfg, env, `Harness update: ${params[0]}\n\n${params[1]}\n\nWatch and review: ${params[2]}`, fetchImpl);
      return `sent (text; template failed: ${(e1 as Error).message.slice(0, 120)})`;
    } catch (e2) {
      return `failed: ${(e2 as Error).message.slice(0, 200)}`;
    }
  }
}

/** Meta's pre-approved sample template: proves the token, number and recipient are right. */
export async function sendHelloWorld(cfg: WaConfig, env: Required<WaEnv>, fetchImpl: FetchLike = fetch) {
  return post(api(cfg, `${cfg.phoneNumberId}/messages`), env.token, {
    messaging_product: "whatsapp", to: env.to, type: "template", template: { name: "hello_world", language: { code: "en_US" } },
  }, fetchImpl);
}

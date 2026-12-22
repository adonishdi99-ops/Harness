/**
 * harness-relay — the only always-on piece. Lives on Vercel at /api/whatsapp.
 *
 * Meta calls this URL whenever someone messages the Harness number. It does three things and nothing else:
 *   1. GET  = Meta's one-time "is this your webhook?" check (hub.verify_token must match ours).
 *   2. POST = check the X-Hub-Signature-256 header (HMAC of the body with the Meta app secret), so
 *      nobody else can fake a message; drop anything not from Adonis's number.
 *   3. Start the GitHub workflow `whatsapp-command` with the text. All the thinking happens there,
 *      in the repo, where it's tested and every decision is saved in git.
 *
 * Why so dumb: a serverless function has no disk and should answer Meta within a few seconds.
 * Keeping logic out of here means there's nothing to keep in sync and no state to lose.
 *
 * Env (Vercel → Project → Settings → Environment Variables):
 *   WHATSAPP_VERIFY_TOKEN  any long random string; the same one goes into Meta's webhook settings
 *   META_APP_SECRET        Meta app "Harness Agent Employees" → App settings → Basic → App secret
 *   ALLOWED_FROM           your WhatsApp number, digits only with country code (e.g. 2348012345678)
 *   GITHUB_TOKEN           fine-grained token: only repo Harness, permission Actions = Read and write
 *   GITHUB_REPO            adonishdi99-ops/Harness
 *   CRON_SECRET            random; Vercel Cron sends it to /api/cron (relay/api/cron.ts), which refuses anyone else
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;
type WaMessage = {
  id: string; from: string; type: string; context?: { id?: string };
  text?: { body?: string }; button?: { text?: string }; image?: { id?: string; caption?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
};

export function verifySignature(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

const digits = (s: string) => s.replace(/\D/g, "");

/** A delivery receipt Meta sends for a message WE sent: sent → delivered → read, or failed with a reason. */
type WaStatus = { id?: string; status?: string; recipient_id?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] };

/**
 * One log line per failed delivery, so Vercel's logs say WHY a message never arrived (e.g. 131049 "healthy
 * ecosystem" = Meta held back a marketing template; 131047 = outside the 24 h window). Only the message id,
 * the code and Meta's text: no phone number, no message content.
 */
export function failedDeliveries(statuses: WaStatus[]): string[] {
  return statuses.filter((s) => s.status === "failed").map((s) => {
    const e = s.errors?.[0];
    const why = [e?.code, e?.title ?? e?.message, e?.error_data?.details].filter((x) => x !== undefined && x !== "").join(" · ");
    return `delivery failed: ${s.id ?? "?"} · ${why || "no reason given"}`;
  });
}

/** The text to act on; unsupported kinds (voice notes, videos…) become "(unsupported: audio)" so the bot can say so. */
export function messageText(m: WaMessage): string {
  if (m.type === "text") return m.text?.body ?? "";
  if (m.type === "button") return m.button?.text ?? "";
  if (m.type === "interactive") return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
  // a screenshot → a topic idea (src/harness/screenshot.ts); the media id goes separately, the caption is the note
  if (m.type === "image" && m.image?.id) return `(image) ${m.image.caption ?? ""}`.trim();
  return `(unsupported: ${m.type})`;
}

export async function handleGet(url: URL, env: Env): Promise<Response> {
  const ok = url.searchParams.get("hub.mode") === "subscribe" && !!env.WHATSAPP_VERIFY_TOKEN && url.searchParams.get("hub.verify_token") === env.WHATSAPP_VERIFY_TOKEN;
  return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
}

/** Message ids carry the phone number inside them, and GitHub's run logs are public: only a hash leaves this relay.
 *  Same function as src/harness/whatsapp.ts hashId (tested to be equal). */
export const hashId = (id: string) => (/^wa_[0-9a-f]{24}$/.test(id) || !id ? id : `wa_${createHash("sha256").update(id).digest("hex").slice(0, 24)}`);

export async function handlePost(raw: string, signature: string | null, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (!env.META_APP_SECRET || !env.GITHUB_TOKEN || !env.GITHUB_REPO || !env.ALLOWED_FROM) return new Response("relay not configured", { status: 500 });
  if (!verifySignature(raw, signature, env.META_APP_SECRET.trim())) { console.log("rejected: bad signature"); return new Response("bad signature", { status: 401 }); }

  let body: { entry?: { changes?: { value?: { messages?: WaMessage[]; statuses?: WaStatus[] } }[] }[] };
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const values = (body.entry ?? []).flatMap((e) => (e.changes ?? []).map((c) => c.value ?? {}));
  const messages = values.flatMap((v) => v.messages ?? []);
  const statuses = values.flatMap((v) => v.statuses ?? []);
  for (const line of failedDeliveries(statuses)) console.log(line);
  // Vercel keeps logs 1 h, so each failure also goes to the wa-delivery workflow, which saves it in the repo.
  // Best-effort: a receipt that can't be saved isn't worth making Meta retry the whole webhook.
  for (const s of statuses.filter((x) => x.status === "failed" && x.id)) {
    const e = s.errors?.[0];
    const r = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/wa-delivery.yml/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "harness-relay" },
      body: JSON.stringify({ ref: "main", inputs: { message_id: hashId(s.id!), code: String(e?.code ?? ""),
        reason: [e?.title ?? e?.message, e?.error_data?.details].filter(Boolean).join(" · ").slice(0, 300) } }),
      signal: AbortSignal.timeout(8000),
    }).catch((err: Error) => ({ ok: false, status: err.name }) as const);
    if (!r.ok) console.log(`wa-delivery dispatch failed: ${r.status}`);
  }
  const mine = messages.filter((m) => digits(m.from) === digits(env.ALLOWED_FROM!));
  // Receipts (failed ones are logged above) and strangers: nothing to do, but answer 200 so Meta doesn't retry.
  // One log line per webhook (no message text, no numbers) so Vercel's logs show whether Meta is calling at all.
  console.log(`webhook: ${messages.length} message(s), ${mine.length} from Adonis`);

  for (const m of mine) {
    const text = messageText(m).trim();
    if (!text) continue;
    const r = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/whatsapp-command.yml/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "harness-relay" },
      body: JSON.stringify({ ref: "main", inputs: { text: text.slice(0, 4000), context_id: hashId(m.context?.id ?? ""), message_id: hashId(m.id),
        ...(m.type === "image" && m.image?.id ? { media_id: m.image.id } : {}) } }),
      signal: AbortSignal.timeout(8000),
    });
    // 500 makes Meta retry later; the workflow ignores a message id it has already handled.
    if (!r.ok) { console.log(`github dispatch failed: ${r.status}`); return new Response(`github ${r.status}`, { status: 500 }); }
  }
  return new Response("ok", { status: 200 });
}

export async function GET(req: Request) { return handleGet(new URL(req.url), process.env); }
export async function POST(req: Request) { return handlePost(await req.text(), req.headers.get("x-hub-signature-256"), process.env); }

/**
 * buffer.ts — the few Buffer API calls the harness needs, written from Buffer's own docs
 * (docs/vendor/buffer-api.txt, saved by the buffer-docs workflow).
 *
 *   POST https://api.buffer.com   (GraphQL)   Authorization: Bearer $BUFFER_API_KEY
 *
 * - account.organizations → channels(organizationId) → createPost (one per channel) → post(id) for status.
 * - No upload endpoint: the video must sit at a public, stable HTTPS URL until the post is SENT (Buffer fetches it
 *   at publish time, which for queued posts can be days later). publish.ts handles that.
 * - Free plan: 1 key, 150 requests / 15 min, 600 / day. A video uses ~5 requests to queue, ~3 per status check.
 * Values go in GraphQL variables, never pasted into the query text.
 */
import type { ExplainerDraft } from "../explainer.schema.ts";

type FetchLike = typeof fetch;
export const BUFFER_API = "https://api.buffer.com";

export type BufferChannel = { id: string; service: string; name: string; isDisconnected: boolean; isLocked: boolean; isQueuePaused: boolean; timezone?: string };
export type BufferPost = { id: string; status: string; dueAt?: string | null; sentAt?: string | null; externalLink?: string | null; error?: { message: string } | null; metrics?: { type: string; value: number }[] | null };

export class BufferError extends Error {}

export async function gql<T>(query: string, variables: Record<string, unknown>, opts: { key: string; fetchImpl?: FetchLike }): Promise<T> {
  const r = await (opts.fetchImpl ?? fetch)(BUFFER_API, {
    method: "POST", signal: AbortSignal.timeout(30000),
    headers: { authorization: `Bearer ${opts.key}`, "content-type": "application/json", "user-agent": "kobi-explains-harness" },
    body: JSON.stringify({ query, variables }),
  });
  const text = await r.text();
  if (r.status === 401) throw new BufferError("Buffer rejected the API key (401): check the BUFFER_API_KEY secret");
  if (r.status === 429) throw new BufferError("Buffer rate limit reached (429): try again later");
  let j: { data?: T; errors?: { message: string }[] };
  try { j = JSON.parse(text); } catch { throw new BufferError(`Buffer HTTP ${r.status}: ${text.slice(0, 200)}`); }
  if (j.errors?.length) throw new BufferError(`Buffer: ${j.errors.map((e) => e.message).join("; ").slice(0, 300)}`);
  if (!r.ok || !j.data) throw new BufferError(`Buffer HTTP ${r.status}: ${text.slice(0, 200)}`);
  return j.data;
}

export async function organizations(o: { key: string; fetchImpl?: FetchLike }): Promise<{ id: string; name: string }[]> {
  const d = await gql<{ account: { organizations: { id: string; name: string }[] } }>("query { account { organizations { id name } } }", {}, o);
  return d.account.organizations;
}

export async function channels(organizationId: string, o: { key: string; fetchImpl?: FetchLike }): Promise<BufferChannel[]> {
  const d = await gql<{ channels: BufferChannel[] }>(
    "query Channels($input: ChannelsInput!) { channels(input: $input) { id service name isDisconnected isLocked isQueuePaused timezone } }",
    { input: { organizationId } }, o);
  return d.channels;
}

const POST_FIELDS = "id status dueAt sentAt externalLink error { message } metrics { type value }";

export async function createPost(input: Record<string, unknown>, o: { key: string; fetchImpl?: FetchLike }): Promise<{ post?: BufferPost; error?: string }> {
  const d = await gql<{ createPost: { post?: BufferPost; message?: string } }>(
    `mutation Create($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { ${POST_FIELDS} } } ... on MutationError { message } } }`,
    { input }, o);
  return d.createPost.post ? { post: d.createPost.post } : { error: d.createPost.message ?? "unknown Buffer error" };
}

export async function getPost(id: string, o: { key: string; fetchImpl?: FetchLike }): Promise<BufferPost> {
  const d = await gql<{ post: BufferPost }>(`query Post($input: PostInput!) { post(input: $input) { ${POST_FIELDS} } }`, { input: { id } }, o);
  return d.post;
}

// ---------------------------------------------------------------- what each platform gets

/** Platforms we post to (X is Adonis's own promo channel, never auto-posted). */
export const SERVICES = ["tiktok", "instagram", "youtube"] as const;
export type Service = (typeof SERVICES)[number];

const cut = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…");
/** YouTube rejects < and > in titles and descriptions. */
const noAngles = (s: string) => s.replace(/[<>]/g, "");

/** YouTube needs a title (≤ 100). The video's topic is already a short, true headline. */
export function youtubeTitle(d: ExplainerDraft, suffix = ""): string {
  return cut(noAngles(d.topic).trim(), 100 - suffix.length) + suffix;
}

/**
 * createPost input for one channel. Kobi's voice and animation are synthetic, so every network's
 * "AI-generated" disclosure is set (TikTok's rules ask for it; it's honest everywhere).
 * Limits (docs "Character Limits"): TikTok with video 2,200 · Instagram 2,200 (2,196 counted by Buffer) · YouTube
 * description 5,000, title 100.
 */
export function postInput(service: Service, channelId: string, d: ExplainerDraft, videoUrl: string, dueAt?: string, titleSuffix = ""): Record<string, unknown> {
  // dueAt: an exact time chosen by publish.ts (the audience's evening); without one, Buffer's own queue slots decide
  const base = { channelId, schedulingType: "automatic", aiAssisted: true, ...(dueAt ? { mode: "customScheduled", dueAt } : { mode: "addToQueue" }) };
  if (service === "tiktok") return { ...base, text: cut(d.posts.tiktok, 2200),
    assets: [{ video: { url: videoUrl, metadata: { thumbnailOffset: 1500 } } }], metadata: { tiktok: { isAiGenerated: true } } };
  if (service === "instagram") return { ...base, text: cut(d.posts.instagram, 2196),
    assets: [{ video: { url: videoUrl, metadata: { thumbnailOffset: 1500 } } }],
    metadata: { instagram: { type: "reel", shouldShareToFeed: true, isAiGenerated: true } } };
  return { ...base, text: cut(noAngles(d.posts.instagram), 5000), assets: [{ video: { url: videoUrl } }],
    // 27 = Education (Buffer's list of YouTube category ids)
    metadata: { youtube: { title: youtubeTitle(d, titleSuffix), categoryId: "27", type: "short", privacy: "public", madeForKids: false, isAiGenerated: true } } };
}

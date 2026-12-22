/** Publishing after "post": Buffer (GraphQL, faked) + Vercel Blob (faked). No network, nothing real posted. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { postInput, youtubeTitle } from "../src/harness/buffer.ts";
import { handoffMessages, nextSlot, publishRun, refreshPublished, type BlobStore } from "../src/harness/publish.ts";
import { publishPlan } from "../src/harness/series.ts";

const repo = new URL("..", import.meta.url).pathname;
const draft = JSON.parse(readFileSync(join(repo, "fixtures/explainer/tokens-list.draft.json"), "utf8"));
const NOW = new Date("2026-11-30T10:00:00Z");

function sandbox(decision: "post" | "redo" | null = "post"): string {
  const dir = mkdtempSync(join(tmpdir(), "pub-"));
  cpSync(join(repo, "config"), join(dir, "config"), { recursive: true });
  // fixed slots for the tests (the live config's slots are tuned from analytics)
  const cfg = JSON.parse(readFileSync(join(dir, "config/harness.json"), "utf8")); cfg.publish.slots = ["19:00", "21:00"];
  writeFileSync(join(dir, "config/harness.json"), JSON.stringify(cfg));
  mkdirSync(join(dir, "runs/vid_0009"), { recursive: true });
  writeFileSync(join(dir, "runs/vid_0009/draft.json"), JSON.stringify(draft));
  writeFileSync(join(dir, "runs/vid_0009/report.json"), JSON.stringify({ id: "vid_0009", project: "kobi", status: decision === "post" ? "approved" : "awaiting-review",
    topic: { id: "claude-tokens", title: "Stop wasting Claude tokens", kind: "evergreen" }, ...(decision ? { decision: { decision, reason: "", at: NOW.toISOString() } } : {}) }));
  writeFileSync(join(dir, "video.mp4"), Buffer.from("fake mp4 bytes"));
  return dir;
}
const report = (dir: string) => JSON.parse(readFileSync(join(dir, "runs/vid_0009/report.json"), "utf8"));

/** A fake Buffer API: answers by operation; records every createPost input. */
function fakeBuffer(o: { channels?: { id: string; service: string; isDisconnected?: boolean; isQueuePaused?: boolean }[]; failFor?: string[]; posts?: Record<string, unknown>;
  /** answer 429 to these operations (Buffer's quota used up) */ limitOn?: string[]; /** the batched posts list isn't understood */ noList?: boolean } = {}) {
  const created: Record<string, unknown>[] = [], auth: string[] = [], ops: string[] = [];
  let n = 0;
  const f = (async (_u: unknown, init?: RequestInit) => {
    auth.push((init?.headers as Record<string, string>).authorization);
    const { query, variables } = JSON.parse(String(init?.body));
    const op = query.includes("createPost") ? "createPost" : query.includes("posts(input") ? "posts" : query.includes("post(input") ? "post"
      : query.includes("Channels") ? "channels" : query.includes("account") ? "account" : "other";
    ops.push(op);
    if (o.limitOn?.includes(op)) return new Response("Too many requests", { status: 429, headers: { "retry-after": "1064884" } });
    const ok = (data: unknown) => Response.json({ data });
    if (op === "posts") {
      if (o.noList) return Response.json({ errors: [{ message: "Cannot query field" }] });
      return ok({ posts: { edges: Object.values(o.posts ?? {}).map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } });
    }
    if (query.includes("account")) return ok({ account: { organizations: [{ id: "org1", name: "Kobi" }] } });
    if (query.includes("Channels")) return ok({ channels: (o.channels ?? [{ id: "c-tt", service: "tiktok" }, { id: "c-ig", service: "instagram" }, { id: "c-yt", service: "youtube" }, { id: "c-x", service: "twitter" }])
      .map((c) => ({ name: c.service, isLocked: false, isDisconnected: false, isQueuePaused: false, timezone: "Europe/London", ...c })) });
    if (query.includes("createPost")) {
      created.push(variables.input);
      const svc = (o.channels ?? []).find((c) => c.id === variables.input.channelId)?.service ?? variables.input.channelId;
      if (o.failFor?.some((x) => String(svc).includes(x))) return ok({ createPost: { message: "Instagram needs a Business account" } });
      return ok({ createPost: { post: { id: `p${++n}`, status: "scheduled", dueAt: variables.input.dueAt ?? "2026-11-30T19:00:00.000Z" } } });
    }
    if (query.includes("post(input")) return ok({ post: (o.posts ?? {})[variables.input.id] });
    return Response.json({ errors: [{ message: "unknown query" }] });
  }) as typeof fetch;
  return { f, created, auth, ops };
}
function fakeBlob() {
  const puts: string[] = [], dels: string[] = [];
  const blob: BlobStore = { put: async (p) => { puts.push(p); return `https://blob.example.com/${p}`; }, del: async (u) => { dels.push(u); } };
  return { blob, puts, dels };
}
const ENV = { BUFFER_API_KEY: "buf_test" };

test("only an approved video publishes; nothing is uploaded or sent otherwise", async () => {
  for (const d of [null, "redo"] as const) {
    const dir = sandbox(d), b = fakeBuffer(), bl = fakeBlob();
    await assert.rejects(publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f }), /isn't approved/);
    assert.equal(bl.puts.length + b.created.length, 0);
  }
  const dir = sandbox(), b = fakeBuffer(), bl = fakeBlob();
  await assert.rejects(publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: {}, blob: bl.blob, fetchImpl: b.f }), /BUFFER_API_KEY/);
  const cfg = JSON.parse(readFileSync(join(dir, "config/harness.json"), "utf8")); cfg.publish.enabled = false;
  writeFileSync(join(dir, "config/harness.json"), JSON.stringify(cfg));
  await assert.rejects(publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f }), /switched off/);
});

test("approved: video uploaded once, queued on TikTok, Instagram and YouTube (never X) with each network's settings", async () => {
  const dir = sandbox(), b = fakeBuffer(), bl = fakeBlob();
  const r = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f, now: NOW });
  assert.deepEqual(bl.puts, ["kobi/vid_0009.mp4"]);
  assert.ok(b.auth.every((a) => a === "Bearer buf_test"));
  assert.deepEqual(b.created.map((i) => i.channelId), ["c-tt", "c-ig", "c-yt"], "X (twitter) is never auto-posted");
  const [tt, ig, yt] = b.created as Record<string, any>[];
  // NOW = 05:00 New York → today's 19:00 New York slot (= 00:00 UTC next day), the same moment on every platform
  for (const i of [tt, ig, yt]) { assert.equal(i.mode, "customScheduled"); assert.equal(i.dueAt, "2026-12-01T00:00:00.000Z"); assert.equal(i.schedulingType, "automatic"); assert.equal(i.assets[0].video.url, "https://blob.example.com/kobi/vid_0009.mp4"); }
  assert.deepEqual(tt.metadata, { tiktok: { isAiGenerated: true } });
  assert.equal(tt.text, draft.posts.tiktok);
  assert.deepEqual(ig.metadata.instagram, { type: "reel", shouldShareToFeed: true, isAiGenerated: true });
  assert.deepEqual(yt.metadata.youtube, { title: "Stop wasting Claude tokens", categoryId: "27", type: "short", privacy: "public", madeForKids: false, isAiGenerated: true });
  assert.equal(yt.assets[0].video.metadata, undefined, "YouTube takes no thumbnail offset");
  assert.deepEqual(report(dir).publish.posts.map((p: any) => [p.service, p.postId, p.status]), [["tiktok", "p1", "scheduled"], ["instagram", "p2", "scheduled"], ["youtube", "p3", "scheduled"]]);
  assert.match(r.summary, /TikTok: queued for Mon 30 Nov, 19:00 New York \(01:00 Lagos\)/);
  // sending "post" again changes nothing
  const again = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f });
  assert.match(again.summary, /already queued everywhere/);
  assert.equal(b.created.length, 3); assert.equal(bl.puts.length, 1);
});

test("a missing or failing platform is reported, and a retry sends only that one (no duplicates, no re-upload)", async () => {
  const dir = sandbox(), bl = fakeBlob();
  const first = fakeBuffer({ channels: [{ id: "c-tt", service: "tiktok" }, { id: "c-ig", service: "instagram" }], failFor: ["instagram"] });
  const r = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: first.f });
  assert.match(r.summary, /Instagram: NOT queued: Instagram needs a Business account/);
  assert.match(r.summary, /YouTube: NOT queued: no connected youtube channel in Buffer/);
  assert.match(r.summary, /send "post vid_0009" again/);
  // he fixes Buffer (connects YouTube, switches Instagram to Business) and says post again
  const second = fakeBuffer({ channels: [{ id: "c-tt", service: "tiktok" }, { id: "c-ig", service: "instagram" }, { id: "c-yt", service: "youtube" }] });
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: second.f });
  assert.deepEqual(second.created.map((i) => i.channelId), ["c-ig", "c-yt"], "Instagram + the newly connected YouTube; TikTok is not sent twice");
  assert.deepEqual(report(dir).publish.posts.map((p: any) => p.service).sort(), ["instagram", "tiktok", "youtube"]);
  assert.equal(bl.puts.length, 1, "the video was uploaded once");
});

test("status check: live links + metrics recorded, failures reported once, temporary video deleted only when every platform is done", async () => {
  const dir = sandbox(), bl = fakeBlob();
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: fakeBuffer().f });
  // TikTok sent, Instagram still queued, YouTube failed
  const mid = fakeBuffer({ posts: {
    p1: { id: "p1", status: "sent", sentAt: "2026-11-30T19:00:00Z", externalLink: "https://www.tiktok.com/@kobiexplains/video/1", metrics: [{ type: "views", value: 120 }, { type: "saves", value: 9 }] },
    p2: { id: "p2", status: "scheduled", dueAt: "2026-12-01T19:00:00Z" },
    p3: { id: "p3", status: "error", error: { message: "YouTube channel needs phone verification for Shorts" } } } });
  const m1 = await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: mid.f, now: NOW });
  assert.deepEqual(m1, ["vid_0009 is live on TikTok: https://www.tiktok.com/@kobiexplains/video/1", "vid_0009 FAILED on YouTube: YouTube channel needs phone verification for Shorts"]);
  assert.deepEqual(report(dir).publish.posts[0].metrics, { views: 120, saves: 9 });
  assert.equal(bl.dels.length, 0, "Instagram hasn't gone out yet: Buffer still needs the file");
  assert.deepEqual(await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: mid.f, now: NOW }), [], "no repeated messages");
  const end = fakeBuffer({ posts: { p1: { id: "p1", status: "sent", sentAt: "2026-11-30T19:00:00Z", metrics: [{ type: "views", value: 300 }] },
    p2: { id: "p2", status: "sent", sentAt: "2026-12-01T19:00:00Z", externalLink: "https://www.instagram.com/reel/abc" } } });
  const m2 = await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: end.f, now: new Date("2026-12-01T20:00:00Z") });
  assert.deepEqual(m2, ["vid_0009 is live on Instagram: https://www.instagram.com/reel/abc"]);
  assert.deepEqual(bl.dels, ["https://blob.example.com/kobi/vid_0009.mp4"]);
  assert.equal(report(dir).publish.posts[0].metrics.views, 300, "metrics keep updating for 30 days");
});

test("captions fit each network's limit; YouTube titles/descriptions lose < and >", () => {
  const long = { ...draft, topic: "Use <script> tags? " + "x".repeat(150), posts: { tiktok: "t".repeat(3000), instagram: "Use <b> " + "i".repeat(6000), x: "" } };
  const tt = postInput("tiktok", "c", long, "u"), ig = postInput("instagram", "c", long, "u"), yt = postInput("youtube", "c", long, "u") as any;
  assert.equal((tt.text as string).length, 2200);
  assert.equal((ig.text as string).length, 2196);
  assert.ok((yt.text as string).length <= 5000 && !/[<>]/.test(yt.text));
  assert.ok(youtubeTitle(long).length <= 100 && !/[<>]/.test(youtubeTitle(long)));
});

test("slots: next free 19:00/21:00 New York, 20 min lead, never two videos at once, daylight saving handled", () => {
  const S = ["21:00", "19:00"], NY = "America/New_York", iso = (d: Date) => d.toISOString();
  // 05:00 New York (winter, UTC-5) → 19:00 the same day
  assert.equal(iso(nextSlot(new Date("2026-11-30T10:00:00Z"), NY, S, new Set())), "2026-12-01T00:00:00.000Z");
  // 18:50 New York: 19:00 is under 20 min away → 21:00
  assert.equal(iso(nextSlot(new Date("2026-11-30T23:50:00Z"), NY, S, new Set())), "2026-12-01T02:00:00.000Z");
  // both of today's slots held by other videos → tomorrow 19:00
  const taken = new Set([Date.parse("2026-12-01T00:00:00Z"), Date.parse("2026-12-01T02:00:00Z")]);
  assert.equal(iso(nextSlot(new Date("2026-11-30T10:00:00Z"), NY, S, taken)), "2026-12-02T00:00:00.000Z");
  // summer (UTC-4): 19:00 New York = 23:00 UTC; the clock-change day itself (8 Mar 2026) too
  assert.equal(iso(nextSlot(new Date("2026-07-01T12:00:00Z"), NY, S, new Set())), "2026-07-01T23:00:00.000Z");
  assert.equal(iso(nextSlot(new Date("2026-03-08T12:00:00Z"), NY, S, new Set())), "2026-03-08T23:00:00.000Z");
});

test("a second approved video takes the next slot; a retry keeps its video's time", async () => {
  const dir = sandbox(), bl = fakeBlob();
  // another video already holds tonight's 19:00 New York
  mkdirSync(join(dir, "runs/vid_0008"), { recursive: true });
  writeFileSync(join(dir, "runs/vid_0008/report.json"), JSON.stringify({ id: "vid_0008", publish: { at: "", posts: [{ service: "tiktok", postId: "x", status: "scheduled", dueAt: "2026-12-01T00:00:00.000Z" }] } }));
  const b = fakeBuffer({ channels: [{ id: "c-tt", service: "tiktok" }] });
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f, now: NOW });
  assert.equal((b.created[0] as any).dueAt, "2026-12-01T02:00:00.000Z", "21:00 New York");
  const b2 = fakeBuffer({ channels: [{ id: "c-tt", service: "tiktok" }, { id: "c-ig", service: "instagram" }] });
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b2.f, now: NOW });
  assert.equal((b2.created[0] as any).dueAt, "2026-12-01T02:00:00.000Z", "the retried platform goes out with the others");
});

test("two-parters: nothing posts until both parts are approved; then Part 1 first, Part 2 in a later slot; edits stay linked", async () => {
  const dir = sandbox(), bl = fakeBlob();
  const mk = (id: string, part: number, status: string) => {
    mkdirSync(join(dir, "runs", id), { recursive: true });
    writeFileSync(join(dir, "runs", id, "draft.json"), JSON.stringify(draft));
    writeFileSync(join(dir, "runs", id, "report.json"), JSON.stringify({ id, project: "kobi", status, topic: { id: "t", title: "Two parts", kind: "evergreen" },
      series: { group: "t@1", part, of: 2 }, ...(status === "approved" ? { decision: { decision: "post", reason: "", at: "" } } : {}) }));
  };
  mk("vid_0020", 1, "approved"); mk("vid_0021", 2, "awaiting-review");
  const b = fakeBuffer();
  const pub = (id: string, f = b.f) => publishRun({ root: dir, runId: id, videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: f, now: NOW });
  await assert.rejects(pub("vid_0020"), /Nothing posts until every part is approved[\s\S]*Part 2 \(vid_0021\) isn't approved yet: reply "post vid_0021"/);
  assert.equal(b.created.length + bl.puts.length, 0);
  assert.ok("wait" in publishPlan(dir, "vid_0020"));
  // he edits Part 2 (new run id, same series) and approves the edit
  const old = JSON.parse(readFileSync(join(dir, "runs/vid_0021/report.json"), "utf8")); old.status = "edited";
  writeFileSync(join(dir, "runs/vid_0021/report.json"), JSON.stringify(old));
  mk("vid_0022", 2, "approved");
  assert.deepEqual(publishPlan(dir, "vid_0022"), { runs: ["vid_0020", "vid_0022"] });
  // Part 2 can't jump the queue
  await assert.rejects(pub("vid_0022"), /Part 1 \(vid_0020\) must be queued first/);
  await pub("vid_0020"); await pub("vid_0022");
  const due = (id: string) => JSON.parse(readFileSync(join(dir, "runs", id, "report.json"), "utf8")).publish.posts[0].dueAt;
  assert.equal(due("vid_0020"), "2026-12-01T00:00:00.000Z", "Part 1: tonight 19:00 New York");
  assert.equal(due("vid_0022"), "2026-12-01T02:00:00.000Z", "Part 2: the next slot after it");
  const titles = (b.created as any[]).filter((i) => i.metadata?.youtube).map((i) => i.metadata.youtube.title);
  assert.deepEqual(titles, ["Stop wasting Claude tokens (Part 1)", "Stop wasting Claude tokens (Part 2)"]);
});

test("YouTube spacing: one YouTube post per 24 h 30 min (Buffer free plan since mid-December: 1 per 24 h)", async () => {
  const { youtubeSlot } = await import("../src/harness/publish.ts"), T = (s: string) => Date.parse(s), iso = (t: number) => new Date(t).toISOString();
  // the 18 Dec failure (vid_0086): vid_0085 went out 17 Dec 19:02:34, the next was asked for at 00:00
  assert.equal(iso(youtubeSlot(T("2026-12-18T00:00:00Z"), [T("2026-12-17T19:02:34Z")])), "2026-12-18T19:32:34.000Z");
  // two videos a day: each YouTube post waits for the one before it, queued ones included
  assert.equal(iso(youtubeSlot(T("2026-12-24T19:00:00Z"), [T("2026-12-24T20:00:00Z"), T("2026-12-25T20:30:00Z")])), "2026-12-26T21:00:00.000Z");
  assert.equal(iso(youtubeSlot(T("2026-12-22T19:00:00Z"), [T("2026-12-17T19:02:34Z"), T("2026-12-24T20:00:00Z")])), "2026-12-22T19:00:00.000Z", "room already: the shared slot is kept");
});

test("YouTube spacing with a limit of 2 (what the free plan was before): never 3 within 24 h 30 min", async () => {
  const pub = await import("../src/harness/publish.ts"), { YT_GAP_MS } = pub, youtubeSlot = (b: number, o: number[]) => pub.youtubeSlot(b, o, YT_GAP_MS, 2);
  const H = 3600000, T = (s: string) => Date.parse(s);
  // the 13 Dec failure: sent 12 Dec 00:01 and 19:05, then 13 Dec 00:00 asked for → moved to 24.5 h after 00:01
  assert.equal(new Date(youtubeSlot(T("2026-12-13T00:00:00Z"), [T("2026-12-12T00:01:45Z"), T("2026-12-12T19:05:03Z")])).toISOString(), "2026-12-13T00:31:45.000Z");
  // room already: the shared slot is kept
  assert.equal(youtubeSlot(T("2026-12-15T19:00:00Z"), [T("2026-12-14T16:45:00Z"), T("2026-12-14T20:30:00Z")]), T("2026-12-15T19:00:00Z") > T("2026-12-14T16:45:00Z") + YT_GAP_MS ? T("2026-12-15T19:00:00Z") : NaN);
  // a later post already queued counts too: t must not make a triple with posts after it
  const later = [T("2026-12-20T10:00:00Z"), T("2026-12-20T20:00:00Z")];
  const t = youtubeSlot(T("2026-12-20T00:00:00Z"), later);
  const all = [...later, t].sort((a, b) => a - b);
  assert.ok(all[2] - all[0] >= YT_GAP_MS);
  // an old clash between other posts doesn't block the search
  assert.equal(youtubeSlot(T("2026-12-25T19:00:00Z"), [T("2026-12-20T01:00:00Z"), T("2026-12-20T02:00:00Z"), T("2026-12-20T03:00:00Z")]), T("2026-12-25T19:00:00Z"));
  assert.ok(24 * H < YT_GAP_MS);
});

test("publish: YouTube moves off the shared slot when it would be a second YouTube post in 24 h (live Buffer times win)", async () => {
  const dir = sandbox(), bl = fakeBlob();
  // two YouTube posts from other videos: the report says one is far away, but it was moved by hand in Buffer
  mkdirSync(join(dir, "runs/vid_0007"), { recursive: true });
  writeFileSync(join(dir, "runs/vid_0007/report.json"), JSON.stringify({ id: "vid_0007", publish: { at: "", posts: [
    { service: "youtube", postId: "y1", status: "sent", sentAt: "2026-11-30T00:05:00.000Z" },
    { service: "youtube", postId: "y2", status: "scheduled", dueAt: "2026-12-05T00:00:00.000Z" }] } }));
  const b = fakeBuffer({ posts: { y1: { id: "y1", status: "sent", sentAt: "2026-11-30T00:05:00.000Z" }, y2: { id: "y2", status: "scheduled", dueAt: "2026-11-30T12:00:00.000Z" } } });
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: b.f, now: NOW });
  const by = (c: string) => (b.created.find((x: any) => x.channelId === c) as any).dueAt;
  assert.equal(by("c-tt"), "2026-12-01T00:00:00.000Z", "TikTok keeps 19:00 New York");
  assert.equal(by("c-ig"), "2026-12-01T00:00:00.000Z");
  assert.equal(by("c-yt"), "2026-12-01T12:30:00.000Z", "YouTube waits until 24.5 h after the last one");
});

test("status check: ONE list request for every post (not one per post); view counts still recorded", async () => {
  const dir = sandbox(), bl = fakeBlob();
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: fakeBuffer().f });
  const b = fakeBuffer({ posts: {
    p1: { id: "p1", status: "sent", sentAt: "2026-11-30T19:00:00Z", metrics: [{ type: "views", value: 50 }] },
    p2: { id: "p2", status: "scheduled", dueAt: "2026-12-01T19:00:00Z" }, p3: { id: "p3", status: "scheduled", dueAt: "2026-12-01T19:00:00Z" } } });
  await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: b.f, now: NOW });
  assert.deepEqual(b.ops, ["posts"], "organization id comes from config; one list covers all three posts");
  assert.equal(report(dir).publish.posts[0].metrics.views, 50);
});

test("status check: Buffer's limit used up stops at the first 429; if the list isn't understood, only waiting posts are asked", async () => {
  const dir = sandbox(), bl = fakeBlob();
  await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: fakeBuffer().f });
  const lim = fakeBuffer({ limitOn: ["posts", "post"] });
  assert.deepEqual(await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: lim.f, now: NOW }), []);
  assert.deepEqual(lim.ops, ["posts"], "no per-post retries after a 429");
  // a sent one (p1) and two waiting ones; the list query fails for another reason → fallback asks p2, p3 only
  const rep = report(dir); rep.publish.posts[0].status = "sent"; rep.publish.posts[0].sentAt = "2026-11-30T09:00:00Z";
  writeFileSync(join(dir, "runs/vid_0009/report.json"), JSON.stringify(rep));
  const fb = fakeBuffer({ noList: true, posts: { p2: { id: "p2", status: "sent", sentAt: "2026-11-30T19:00:00Z" }, p3: { id: "p3", status: "scheduled" } } });
  const msgs = await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: fb.f, now: NOW });
  assert.deepEqual(fb.ops, ["posts", "post", "post"]);
  assert.ok(msgs.includes("vid_0009 is live on Instagram"));
});

test("publish with Buffer's limit used up: handed off to Adonis (WhatsApp texts), never queued again automatically", async () => {
  const dir = sandbox(), bl = fakeBlob();
  const lim = fakeBuffer({ limitOn: ["channels"] });
  const r = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: lim.f, now: NOW });
  assert.deepEqual(r.handedOff, ["tiktok", "instagram", "youtube"]);
  assert.match(r.summary, /TikTok: for you to schedule in the Buffer app/);
  assert.doesNotMatch(r.summary, /send "post vid_0009" again/);
  assert.equal(bl.puts.length, 1, "the video is still uploaded (its link is the fallback when WhatsApp can't take the file)");
  const m = handoffMessages("vid_0009", draft, r.state, "America/New_York");
  assert.match(m.videoCaption, /Planned time: Mon 30 Nov, 19:00 New York/);
  assert.equal(m.texts.length, 3);
  assert.equal(m.texts[0], `TikTok caption:\n${draft.posts.tiktok}`);
  assert.match(m.texts[2], /^YouTube title:\n.+\n\nYouTube description:\n/s);
  // the limit resets and he says "post vid_0009" again: nothing is queued twice
  const later = fakeBuffer();
  const again = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: later.f, now: NOW });
  assert.equal(later.created.length, 0);
  assert.deepEqual(again.handedOff, []);
  // the status check keeps the file 3 days, then deletes it
  await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: fakeBuffer().f, now: new Date(NOW.getTime() + 86400000) });
  assert.equal(bl.dels.length, 0);
  await refreshPublished({ root: dir, env: ENV, blob: bl.blob, fetchImpl: fakeBuffer().f, now: new Date(NOW.getTime() + 4 * 86400000) });
  assert.equal(bl.dels.length, 1);
});

test("a 429 halfway: the platforms already queued stay queued, the rest are handed off", async () => {
  const dir = sandbox(), bl = fakeBlob();
  let calls = 0;
  const base = fakeBuffer();
  const f = (async (u: unknown, init?: RequestInit) => {
    if (String(init?.body).includes("createPost") && ++calls > 1) return new Response("", { status: 429 });
    return base.f(u as string, init);
  }) as typeof fetch;
  const r = await publishRun({ root: dir, runId: "vid_0009", videoPath: join(dir, "video.mp4"), env: ENV, blob: bl.blob, fetchImpl: f, now: NOW });
  assert.deepEqual(r.state.posts.map((p) => [p.service, p.status]), [["tiktok", "scheduled"], ["instagram", "handed-off"], ["youtube", "handed-off"]]);
  assert.deepEqual(r.handedOff, ["instagram", "youtube"]);
});

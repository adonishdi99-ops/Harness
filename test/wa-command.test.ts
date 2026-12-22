/** WhatsApp replies: rules, model reading (scripted fake LLM), which-video logic, the relay. No network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeFetch } from "../src/harness/fake.ts";
import { handleCommand, listRuns, parseRules } from "../src/harness/wa-command.ts";
import { DELIVERY_LOG, recordDeliveryFailure } from "../src/harness/wa-delivery.ts";
import { Store } from "../src/harness/store.ts";
import { messageId, notify, sendVideo, hashId } from "../src/harness/whatsapp.ts";
import { hashId as relayHashId } from "../relay/api/whatsapp.ts";
import { failedDeliveries, handleGet, handlePost, verifySignature } from "../relay/api/whatsapp.ts";

const repo = new URL("..", import.meta.url).pathname;
const KEYS = { GROQ_API_KEY: "k" };
const NOW = () => new Date("2026-11-26T18:00:00Z");

function sandbox(runs: { id: string; status?: string; title?: string; wamids?: string[] }[]): string {
  const dir = mkdtempSync(join(tmpdir(), "wa-"));
  for (const p of ["config", "prompts"]) cpSync(join(repo, p), join(dir, p), { recursive: true });
  for (const r of runs) {
    mkdirSync(join(dir, "runs", r.id), { recursive: true });
    writeFileSync(join(dir, "runs", r.id, "report.json"), JSON.stringify({
      id: r.id, briefId: `topic-${r.id}`, project: "kobi", pillar: "evergreen", createdAt: "2026-11-26T10:00:00Z",
      status: r.status ?? "awaiting-review", topic: { id: `topic-${r.id}`, title: r.title ?? `Title ${r.id}`, kind: "evergreen" },
      rewrites: 0, llmCalls: 0, llmLog: [], whatsappMessageIds: r.wamids,
    }));
  }
  mkdirSync(join(dir, "memory"), { recursive: true });
  writeFileSync(join(dir, "memory/topics.json"), JSON.stringify({ done: runs.map((r) => ({ topicId: `topic-${r.id}`, runId: r.id, status: "awaiting-review" })) }));
  return dir;
}
const status = (dir: string, id: string) => JSON.parse(readFileSync(join(dir, "runs", id, "report.json"), "utf8")).status;
const noModel = (async () => { throw new Error("no network in tests"); }) as unknown as typeof fetch;

test("rules: exact commands are read without a model", () => {
  assert.deepEqual(parseRules("post")?.action, "post");
  assert.deepEqual(parseRules("Post it!")?.action, "post");
  assert.equal(parseRules("post vid_0003")?.runId, "vid_0003");
  assert.equal(parseRules("post it but change the hook"), null, "approval with a change is not a plain post");
  assert.deepEqual([parseRules("redo: hook is boring")?.action, parseRules("redo: hook is boring")?.text], ["redo", "hook is boring"]);
  assert.deepEqual([parseRules("kill vid_0004 - off brand")?.runId, parseRules("kill vid_0004 - off brand")?.text], ["vid_0004", "off brand"]);
  assert.equal(parseRules("edit: shorter hook")?.text, "shorter hook");
  assert.equal(parseRules("yes")?.action, "yes");
  assert.equal(parseRules("nope")?.action, "no");
  assert.equal(parseRules("0005")?.runId, "vid_0005");
  assert.equal(parseRules("lesson: never say unleash")?.text, "never say unleash");
  assert.equal(parseRules("the hook is too slow, start with the leak"), null);
});

test("'post' approves the only waiting video and starts publishing (Buffer); 'post' again only retries", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const calls: [string, Record<string, string>][] = [];
  const dispatch = async (w: string, i: Record<string, string>) => { calls.push([w, i]); };
  const r = await handleCommand({ root: dir, text: "post", env: {}, fetchImpl: noModel, now: NOW, dispatch });
  assert.equal(status(dir, "vid_0002"), "approved");
  assert.match(r.reply!, /Approved vid_0002.*Queuing it on TikTok, Instagram and YouTube/s);
  // publishing is REQUESTED, not started here: the workflow starts it after saving the approval (no race)
  assert.equal(r.publish, "vid_0002");
  assert.equal(calls.length, 0);
  const again = await handleCommand({ root: dir, text: "post vid_0002", env: {}, fetchImpl: noModel, now: NOW, dispatch });
  assert.match(again.reply!, /already approved\. Retrying the platforms that weren't queued yet; nothing is posted twice/);
  assert.equal(again.publish, "vid_0002");
  const redo = await handleCommand({ root: sandbox([{ id: "vid_0003" }]), text: "redo: weak hook", env: {}, fetchImpl: noModel, now: NOW, dispatch });
  assert.equal(redo.publish, undefined, "only post publishes");
});

test("normal typing → model reads it → asks to confirm → 'yes' runs it", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const calls: [string, Record<string, string>][] = [];
  const dispatch = async (w: string, i: Record<string, string>) => { calls.push([w, i]); };
  const llm = fakeFetch({ worker: [{ action: "edit", runId: null, text: "say git rm --cached does not remove history" }], judge: [] });
  const r1 = await handleCommand({ root: dir, text: "bro the history part is wrong, rm --cached doesn't clean history", env: KEYS, fetchImpl: llm, now: NOW, dispatch });
  assert.match(r1.reply!, /I read that as: edit vid_0002.*Reply yes/s);
  assert.equal(calls.length, 0, "nothing runs before yes");
  const r2 = await handleCommand({ root: dir, text: "yes", env: KEYS, fetchImpl: noModel, now: NOW, dispatch });
  assert.deepEqual(calls, [["kobi-edit.yml", { run_id: "vid_0002", note: "say git rm --cached does not remove history" }]]);
  assert.match(r2.reply!, /Editing vid_0002/);
});

test("a model reading of 'post' also waits for yes; 'no' cancels", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const llm = fakeFetch({ worker: [{ action: "post", runId: null, text: "" }], judge: [] });
  await handleCommand({ root: dir, text: "this one is fire, send it", env: KEYS, fetchImpl: llm, now: NOW });
  assert.equal(status(dir, "vid_0002"), "awaiting-review");
  const r = await handleCommand({ root: dir, text: "no", env: KEYS, fetchImpl: noModel, now: NOW });
  assert.match(r.reply!, /Cancelled/);
  assert.equal(status(dir, "vid_0002"), "awaiting-review");
});

test("the model can't invent a run id", async () => {
  const dir = sandbox([{ id: "vid_0002" }, { id: "vid_0003" }]);
  const llm = fakeFetch({ worker: [{ action: "post", runId: "vid_0003", text: "" }], judge: [] });
  const r = await handleCommand({ root: dir, text: "ship the newest one", env: KEYS, fetchImpl: llm, now: NOW });
  assert.match(r.reply!, /Which video\?/);
});

test("swipe-reply picks the video; several waiting + no reply → asks, then the id answers", async () => {
  const dir = sandbox([{ id: "vid_0002", wamids: ["wamid.A"] }, { id: "vid_0003", wamids: ["wamid.B"] }]);
  await handleCommand({ root: dir, text: "post", contextId: "wamid.B", env: {}, fetchImpl: noModel, now: NOW });
  assert.equal(status(dir, "vid_0003"), "approved");
  assert.equal(status(dir, "vid_0002"), "awaiting-review");

  const dir2 = sandbox([{ id: "vid_0002" }, { id: "vid_0003" }]);
  const ask = await handleCommand({ root: dir2, text: "kill: off topic", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(ask.reply!, /Which video\?\n• vid_0002.*\n• vid_0003/s);
  await handleCommand({ root: dir2, text: "vid_0003", env: {}, fetchImpl: noModel, now: NOW });
  assert.equal(status(dir2, "vid_0003"), "killed");
  assert.match(readFileSync(join(dir2, "memory/lessons-learned.md"), "utf8"), /off topic/);
});

test("redo/kill need a reason; repeated deliveries run once; voice notes get a clear answer", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const r = await handleCommand({ root: dir, text: "redo", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(r.reply!, /needs a reason/);
  assert.equal(status(dir, "vid_0002"), "awaiting-review");

  const once = await handleCommand({ root: dir, text: "redo: weak hook", messageId: "wamid.X", env: {}, fetchImpl: noModel, now: NOW });
  const twice = await handleCommand({ root: dir, text: "redo: weak hook", messageId: "wamid.X", env: {}, fetchImpl: noModel, now: NOW });
  assert.equal(status(dir, "vid_0002"), "redo");
  assert.match(once.reply!, /scrapped/);
  assert.equal(twice.reply, null);

  const v = await handleCommand({ root: dir, text: "(unsupported: audio)", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(v.reply!, /only read typed messages/);
});

test("no model key + free text → help, not a guess", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const r = await handleCommand({ root: dir, text: "hmm not sure about this one", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(r.reply!, /didn't get that/);
  assert.equal(status(dir, "vid_0002"), "awaiting-review");
});

test("alerts record WhatsApp message ids; preview video is uploaded then sent", async () => {
  const cfg = { phoneNumberId: "1", wabaId: "2", apiVersion: "v24.0" };
  const out = { messageIds: [] as string[] };
  const ok = (async () => Response.json({ messages: [{ id: "wamid.T" }] })) as unknown as typeof fetch;
  await notify(cfg, { token: "t", to: "234" }, ["a", "b", "c"], ok, out);
  assert.deepEqual(out.messageIds, [hashId("wamid.T")]);

  const seen: string[] = [];
  const meta = (async (url: unknown, init?: RequestInit) => {
    seen.push(String(url));
    if (String(url).endsWith("/media")) { assert.ok(init?.body instanceof FormData); return Response.json({ id: "media1" }); }
    assert.equal(JSON.parse(String(init?.body)).video.id, "media1");
    return Response.json({ messages: [{ id: "wamid.V" }] });
  }) as unknown as typeof fetch;
  const r = await sendVideo(cfg, { token: "t", to: "234" }, { bytes: new Uint8Array([1, 2, 3]), name: "v.mp4" }, "cap", meta);
  assert.equal(messageId(r), hashId("wamid.V"));
  assert.deepEqual(seen.map((u) => u.split("/").pop()), ["media", "messages"]);
});

// ---------------------------------------------------------------- relay
const ENV = { META_APP_SECRET: "s3cret", GITHUB_TOKEN: "gh", GITHUB_REPO: "adonishdi99-ops/Harness", ALLOWED_FROM: "+234 801 234 5678", WHATSAPP_VERIFY_TOKEN: "vt" };
const sign = (raw: string) => "sha256=" + createHmac("sha256", ENV.META_APP_SECRET).update(raw).digest("hex");
const hook = (msgs: unknown[]) => JSON.stringify({ entry: [{ changes: [{ value: { messages: msgs } }] }] });

test("relay: webhook check, signature, only Adonis, dispatches whatsapp-command", async () => {
  assert.equal((await handleGet(new URL("https://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42"), ENV)).status, 200);
  assert.equal(await (await handleGet(new URL("https://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42"), ENV)).text(), "42");
  assert.equal((await handleGet(new URL("https://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42"), ENV)).status, 403);

  const raw = hook([
    { id: "wamid.1", from: "2348012345678", type: "text", text: { body: "post" }, context: { id: "wamid.A" } },
    { id: "wamid.2", from: "15550000000", type: "text", text: { body: "post" } }, // a stranger
    { id: "wamid.3", from: "2348012345678", type: "audio" },
  ]);
  assert.equal(verifySignature(raw, sign(raw), ENV.META_APP_SECRET), true);
  assert.equal((await handlePost(raw, "sha256=" + "0".repeat(64), ENV)).status, 401);

  const sent: { url: string; body: { inputs: Record<string, string> } }[] = [];
  const gh = (async (url: unknown, init?: RequestInit) => { sent.push({ url: String(url), body: JSON.parse(String(init?.body)) }); return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
  const r = await handlePost(raw, sign(raw), ENV, gh);
  assert.equal(r.status, 200);
  assert.equal(sent.length, 2, "stranger dropped");
  assert.match(sent[0].url, /actions\/workflows\/whatsapp-command\.yml\/dispatches$/);
  assert.deepEqual(sent[0].body.inputs, { text: "post", context_id: hashId("wamid.A"), message_id: hashId("wamid.1") });
  assert.equal(sent[1].body.inputs.text, "(unsupported: audio)");

  // a screenshot: the picture's media id goes to the workflow, the caption becomes the text
  const img = hook([{ id: "wamid.4", from: "2348012345678", type: "image", image: { id: "MEDIA123", caption: "make this one" } }]);
  const sentImg: { body: { inputs: Record<string, string> } }[] = [];
  const gh2 = (async (_u: unknown, init?: RequestInit) => { sentImg.push({ body: JSON.parse(String(init?.body)) }); return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
  assert.equal((await handlePost(img, sign(img), ENV, gh2)).status, 200);
  assert.deepEqual(sentImg[0].body.inputs, { text: "(image) make this one", context_id: "", message_id: hashId("wamid.4"), media_id: "MEDIA123" });

  const down = (async () => new Response("no", { status: 502 })) as unknown as typeof fetch;
  assert.equal((await handlePost(raw, sign(raw), ENV, down)).status, 500, "GitHub down → 500 so Meta retries");
});

test("relay: a failed delivery is logged with Meta's reason, no phone number; receipts dispatch nothing", async () => {
  const statuses = [
    { id: "wamid.T", status: "failed", recipient_id: "2348012345678", errors: [{ code: 131049, title: "This message was not delivered to maintain healthy ecosystem engagement.", error_data: { details: "marketing limit" } }] },
    { id: "wamid.U", status: "delivered", recipient_id: "2348012345678" },
    { id: "wamid.V", status: "failed" },
  ];
  const lines = failedDeliveries(statuses);
  assert.deepEqual(lines, [
    "delivery failed: wamid.T · 131049 · This message was not delivered to maintain healthy ecosystem engagement. · marketing limit",
    "delivery failed: wamid.V · no reason given",
  ]);
  assert.ok(lines.every((l) => !l.includes("2348012345678")), "never logs the number");

  const raw = JSON.stringify({ entry: [{ changes: [{ value: { statuses } }] }] });
  const logged: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => { logged.push(a.join(" ")); };
  const sent: { url: string; body: { inputs: Record<string, string> } }[] = [];
  const gh = (async (url: unknown, init?: RequestInit) => { sent.push({ url: String(url), body: JSON.parse(String(init?.body)) }); return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
  try { assert.equal((await handlePost(raw, sign(raw), ENV, gh)).status, 200); } finally { console.log = log; }
  assert.ok(logged.some((l) => l.includes("131049")));
  // each failure (not the "delivered" one) goes to wa-delivery to be saved; never to whatsapp-command
  assert.equal(sent.length, 2);
  assert.ok(sent.every((x) => /actions\/workflows\/wa-delivery\.yml\/dispatches$/.test(x.url)));
  assert.deepEqual(sent[0].body.inputs, { message_id: hashId("wamid.T"), code: "131049", reason: "This message was not delivered to maintain healthy ecosystem engagement. · marketing limit" });
  assert.ok(!JSON.stringify(sent).includes("2348012345678"), "no phone number leaves the relay");
  // GitHub down: still 200 (a receipt isn't worth a Meta retry)
  const down = (async () => new Response("no", { status: 502 })) as unknown as typeof fetch;
  console.log = () => {};
  try { assert.equal((await handlePost(raw, sign(raw), ENV, down)).status, 200); } finally { console.log = log; }
});

test("wa-delivery: a failed alert is saved on its video, once, and \"status\" mentions it for 48 h", async () => {
  const dir = sandbox([{ id: "vid_0001", wamids: ["wamid.A", "wamid.B"] }, { id: "vid_0002" }]);
  const store = new Store(dir);
  const f = recordDeliveryFailure(store, listRuns(store), { at: "2026-11-26T17:00:00Z", messageId: "wamid.B", code: 131049, reason: "healthy ecosystem" });
  assert.equal(f.runId, "vid_0001");
  const report = JSON.parse(readFileSync(join(dir, "runs/vid_0001/report.json"), "utf8"));
  assert.deepEqual(report.whatsappFailed, { at: "2026-11-26T17:00:00Z", messageId: hashId("wamid.B"), code: 131049, reason: "healthy ecosystem" });
  assert.equal(report.status, "awaiting-review", "the rest of the report is kept");
  recordDeliveryFailure(store, listRuns(store), { at: "2026-11-26T17:01:00Z", messageId: "wamid.B", code: 131049, reason: "again" });
  assert.equal(JSON.parse(readFileSync(join(dir, DELIVERY_LOG), "utf8")).length, 1, "Meta's resent receipt is ignored");

  const r = await handleCommand({ root: dir, text: "status", env: KEYS, now: NOW, dispatch: async () => {} });
  assert.match(r.reply!, /Waiting for you:/);
  assert.match(r.reply!, /Missed alert: the one for vid_0001 wasn't delivered, 11-26 17:00 UTC: Meta held back a marketing message \(131049\)\./);
  const later = await handleCommand({ root: dir, text: "status", env: KEYS, now: () => new Date("2026-11-29T18:00:00Z"), dispatch: async () => {} });
  assert.doesNotMatch(later.reply!, /Missed alert/, "older than 48 h: not mentioned");
});

test("a model-read 'make' waits for yes (\"I said okay\" once started a render)", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const calls: string[] = [];
  const llm = fakeFetch({ worker: [{ action: "make", runId: null, text: "" }], judge: [] });
  const r = await handleCommand({ root: dir, text: "I said okay", env: KEYS, fetchImpl: llm, now: NOW, dispatch: async (w) => { calls.push(w); } });
  assert.match(r.reply!, /make a new video now.*Reply yes/s);
  assert.equal(calls.length, 0);
  await handleCommand({ root: dir, text: "yes", env: KEYS, fetchImpl: noModel, now: NOW, dispatch: async (w) => { calls.push(w); } });
  assert.deepEqual(calls, ["kobi.yml"]);
});

test("'light version' asks for a same-audio restyle of the video", async () => {
  assert.equal(parseRules("light version")?.action, "restyle");
  assert.equal(parseRules("dark look vid_0007")?.runId, "vid_0007");
  const dir = sandbox([{ id: "vid_0007" }]);
  const calls: [string, Record<string, string>][] = [];
  const r = await handleCommand({ root: dir, text: "light version", env: {}, fetchImpl: noModel, now: NOW, dispatch: async (w, i) => { calls.push([w, i]); } });
  assert.deepEqual(calls, [["kobi-edit.yml", { run_id: "vid_0007", look: "paper" }]]);
  assert.match(r.reply!, /light version of vid_0007 with the same audio/);
});

test("questions get real answers from a read-only snapshot; answering never changes anything", async () => {
  const dir = sandbox([{ id: "vid_0004", title: "Give Claude your project rules" }, { id: "vid_0007", status: "approved", title: "AI made self-hosting fun again" }]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n- ai-slop-tells | Your site looks AI-made | angle | https://e.com/a | list\n");
  writeFileSync(join(dir, "memory/topic-ideas.json"), JSON.stringify({ history: [], lastScoutAt: "2026-11-26T08:00:00Z", batch: { at: "2026-11-26T08:00:00Z", ideas: [
    { n: 1, id: "doctor", title: "claude doctor now checks if the API is reachable", angle: "Run claude doctor to see if the API is reachable.", pillar: "ai-workflow", list: false, save: 4, why: "turns a vague failure into a status code", url: "https://e.com/changelog" }] } }));
  const sent: string[] = [];
  const llm = fakeFetch({ worker: [{ action: "ask", runId: null, text: "" }, { answer: "Idea 1 teaches one command: claude doctor. Send add 1 if you want it." }], judge: [] });
  const spy = (async (u: unknown, init?: RequestInit) => { sent.push(String(init?.body)); return llm(u as string, init); }) as typeof fetch;
  const r = await handleCommand({ root: dir, text: "explain the first idea a bit more so I can pick", env: KEYS, fetchImpl: spy, now: NOW });
  assert.equal(r.reply, "Idea 1 teaches one command: claude doctor. Send add 1 if you want it.");
  assert.equal(r.did, "answered a question");
  const shown = JSON.parse(sent[1]).messages[1].content as string;
  assert.match(shown, /vid_0004 \[awaiting-review\] "Give Claude your project rules"/);
  assert.match(shown, /vid_0007 \[approved\]/);
  assert.match(shown, /design: 1 left \(next: "Your site looks AI-made" \[list\]\)/);
  assert.match(shown, /1\) "claude doctor now checks[\s\S]*angle: Run claude doctor[\s\S]*source: https:\/\/e\.com\/changelog/);
  assert.match(shown, /COMMANDS HE CAN SEND/);
  assert.match(shown, /TOTALS \(use these, don't count yourself\): 2 runs; 1 awaiting-review, 1 approved\. Finished videos \(not failed\): 2\. Approved: 1\. Queued on Buffer: 0\. Live on at least one platform: 0\./);
  assert.equal(status(dir, "vid_0004"), "awaiting-review", "a question never changes a video");
  assert.equal(JSON.parse(readFileSync(join(dir, "memory/topic-ideas.json"), "utf8")).batch.ideas.length, 1, "or the ideas");
});

test("'unknown' is answered too; no model for the answer → a clear fallback", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  const llm = fakeFetch({ worker: [{ action: "unknown", runId: null, text: "" }, { answer: "Nothing is published yet: approved videos wait for posting, which isn't connected." }], judge: [] });
  const r = await handleCommand({ root: dir, text: "how many videos have been posted?", env: KEYS, fetchImpl: llm, now: NOW });
  assert.match(r.reply!, /Nothing is published yet/);
  const once = fakeFetch({ worker: [{ action: "ask", runId: null, text: "" }], judge: [] }); // the answer call fails
  const r2 = await handleCommand({ root: dir, text: "which pillar does best?", env: KEYS, fetchImpl: once, now: NOW });
  assert.match(r2.reply!, /couldn't answer that right now/);
});

test("'post' on a part waits for the other part; approving the last part publishes both, in order", async () => {
  const dir = sandbox([{ id: "vid_0030", title: "Two parts" }, { id: "vid_0031", title: "Two parts" }]);
  for (const [id, part] of [["vid_0030", 1], ["vid_0031", 2]] as const) {
    const p = join(dir, "runs", id, "report.json"), r = JSON.parse(readFileSync(p, "utf8"));
    r.series = { group: "g@1", part, of: 2 }; writeFileSync(p, JSON.stringify(r));
  }
  const r1 = await handleCommand({ root: dir, text: "post vid_0030", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(r1.reply!, /Approved vid_0030\. vid_0030 is Part 1 of 2\. Nothing posts until every part is approved[\s\S]*Part 2 \(vid_0031\) isn't approved yet/);
  assert.equal(r1.publish, undefined, "nothing is published yet");
  const r2 = await handleCommand({ root: dir, text: "post vid_0031", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(r2.reply!, /Every part is approved: queuing Part 1 \(vid_0030\), then Part 2 \(vid_0031\)/);
  assert.equal(r2.publish, "vid_0031");
});

test("a FAILED video: redo / retry / edit remake the same topic, kill drops it (2 Dec: the bot looped 'send redo' ↔ 'left it alone')", async () => {
  const mk = () => {
    const dir = sandbox([{ id: "vid_0022", status: "approved" }, { id: "vid_0023", status: "failed", title: "You shipped without a privacy policy", wamids: ["wamid.FAIL"] }]);
    const rep = join(dir, "runs/vid_0023/report.json"), r = JSON.parse(readFileSync(rep, "utf8"));
    r.failure = "fact-check after rewrite: not in the source"; r.topic.id = "privacy-policy";
    writeFileSync(rep, JSON.stringify(r));
    writeFileSync(join(dir, "memory/topics.json"), JSON.stringify({ done: [{ id: "privacy-policy", title: r.topic.title, kind: "evergreen", runId: "vid_0023", status: "failed" }] }));
    return dir;
  };
  for (const [text, ctx] of [["redo", "wamid.FAIL"], ["retry", undefined], ["Redo", undefined]] as const) {
    const dir = mk(), calls: [string, Record<string, string>][] = [];
    const r = await handleCommand({ root: dir, text, contextId: ctx, env: {}, fetchImpl: noModel, now: NOW, dispatch: async (w, i) => { calls.push([w, i]); } });
    assert.deepEqual(calls, [["kobi.yml", { topic: "privacy-policy" }]], text);
    assert.match(r.reply!, /Remaking "You shipped without a privacy policy" from a fresh script now \(it failed: fact-check/);
  }
  // an edit note on a failed video: remade, and the note becomes a lesson the writer reads
  const dir = mk(), calls: [string, Record<string, string>][] = [];
  const e = await handleCommand({ root: dir, text: "edit: don't say app stores pull apps", contextId: "wamid.FAIL", env: {}, fetchImpl: noModel, now: NOW, dispatch: async (w, i) => { calls.push([w, i]); } });
  assert.deepEqual(calls, [["kobi.yml", { topic: "privacy-policy" }]]);
  assert.match(e.reply!, /Lesson saved: "don't say app stores pull apps"/);
  assert.match(readFileSync(join(dir, "memory/lessons-learned.md"), "utf8"), /don't say app stores pull apps/);
  // kill: the topic is never picked again; nothing is made
  const k = mk(), kcalls: unknown[] = [];
  const kr = await handleCommand({ root: k, text: "kill: off brand", contextId: "wamid.FAIL", env: {}, fetchImpl: noModel, now: NOW, dispatch: async (...a) => { kcalls.push(a); } });
  assert.equal(kcalls.length, 0);
  assert.match(kr.reply!, /Dropped "You shipped without a privacy policy" for good/);
  assert.equal(JSON.parse(readFileSync(join(k, "memory/topics.json"), "utf8")).done.find((d: { id: string }) => d.id === "privacy-policy").status, "killed");
  // a later "redo" on it now explains instead of remaking
  const again = await handleCommand({ root: k, text: "redo", contextId: "wamid.FAIL", env: {}, fetchImpl: noModel, now: NOW, dispatch: async (...a) => { kcalls.push(a); } });
  assert.equal(kcalls.length, 0);
  assert.match(again.reply!, /was dropped with kill, so I won't make it again/);
});

test("a SCREENSHOT becomes a topic idea: tools read from the picture, official pages checked, 'add 1' queues it", async () => {
  const dir = sandbox([]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n> Making sites look designed.\n- old | Old | angle | https://old.example.com\n\n## pillar: skills-plugins\n> Claude skills and plugins.\n");
  const page = `<html><body><main>${"Hallmark is an open-source design skill with 22 themes for Claude Code. ".repeat(30)}</main></body></html>`;
  const seen: { image: boolean; system: string }[] = [];
  const f = (async (u: unknown, init?: RequestInit) => {
    const url = String(u);
    if (url.includes("generativelanguage") || url.includes("openrouter")) {
      const body = JSON.parse(String(init?.body));
      const system = String(body.messages[0].content), last = body.messages[body.messages.length - 1].content;
      seen.push({ image: Array.isArray(last) && last.some((p: { type: string }) => p.type === "image_url"), system });
      // the same-tool check: the look-alike repo found for "Ghostkit" is a different project
      if (/OFFICIAL page of the tool/.test(system)) return new Response(JSON.stringify({ model: "fake", choices: [{ message: { content: JSON.stringify(/ghostkit/.test(String(last)) ? { same: false, why: "a game engine" } : { same: true }) }, finish_reason: "stop" }] }));
      const reply = /social media post/.test(system)
        ? { about: "5 plugins that make Claude design better", tools: [
            { name: "Hallmark", what: "design themes", url: "hallmark.example.com", guess: "" },
            { name: "Unslop", what: "fixes AI design", url: "unslop.example.com", guess: "" },
            { name: "Astryx", what: "design system", url: "", guess: "astryx.example.com" },
            { name: "Ghostkit", what: "mystery", url: "", guess: "" }] }
        : { pillar: "skills-plugins", id: "claude-design-plugins", title: "Make Claude design like a designer", angle: "Claude's UI looks generic; Hallmark, Unslop and Astryx, the moment you'd reach for each, Astryx last.", countdown: false };
      return new Response(JSON.stringify({ model: "fake", choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }] }));
    }
    if (url.includes("api.github.com/search")) return new Response(JSON.stringify({ items: /Ghostkit/i.test(decodeURIComponent(url)) ? [{ html_url: "https://ghostkit-engine.example.com", name: "ghostkit", stargazers_count: 900 }] : [] }));
    if (/hallmark|unslop|astryx|ghostkit-engine/.test(url)) return new Response(page, { headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const r = await handleCommand({ root: dir, text: "(image)", mediaId: "MEDIA123", env: { GEMINI_API_KEY: "k" }, fetchImpl: f, now: NOW,
    loadImage: async (id) => { assert.equal(id, "MEDIA123"); return { mime: "image/jpeg", base64: "AAAA" }; } });
  assert.equal(seen[0].image, true, "the picture went to a vision model");
  assert.equal(seen.at(-1)!.image, false, "the topic writer gets text only");
  assert.ok(seen.some((x) => /OFFICIAL page of the tool/.test(x.system)), "every page was checked against the post");
  assert.match(r.reply!, /From your screenshot I found: Hallmark, Unslop, Astryx\./);
  assert.match(r.reply!, /Left out \(no official page I can fact-check from\): Ghostkit/);
  assert.match(r.reply!, /1\) Make Claude design like a designer \(skills-plugins, save-this list\)/);
  assert.match(r.reply!, /https:\/\/astryx\.example\.com/);
  assert.doesNotMatch(r.reply!, /already in your queue/);
  // nothing is queued until he says so
  assert.doesNotMatch(readFileSync(join(dir, "knowledge/topics/evergreen.md"), "utf8"), /claude-design-plugins/);
  const add = await handleCommand({ root: dir, text: "add 1", env: {}, fetchImpl: noModel, now: NOW });
  assert.match(add.reply!, /Added 1 topic/);
  assert.match(readFileSync(join(dir, "knowledge/topics/evergreen.md"), "utf8"),
    /## pillar: skills-plugins\n> Claude skills and plugins\.\n- claude-design-plugins \| Make Claude design like a designer \| .* \| https:\/\/hallmark\.example\.com https:\/\/unslop\.example\.com https:\/\/astryx\.example\.com \| list/);
});

test("a screenshot of something already queued says so (he decides; 'skip' drops it)", async () => {
  const dir = sandbox([]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n> Design.\n- claude-design-plugins | Make Claude design | Hallmark, Unslop and Astryx | https://x.example.com\n");
  const page = `<html><body>${"A real docs page with enough words to count as a source. ".repeat(30)}</body></html>`;
  const f = (async (u: unknown, init?: RequestInit) => {
    const url = String(u);
    if (url.includes("api.groq.com")) {
      const system = String(JSON.parse(String(init?.body)).messages[0].content);
      const reply = /OFFICIAL page of the tool/.test(system) ? { same: true } : /social media post/.test(system)
        ? { about: "plugins", tools: [{ name: "Hallmark", what: "", url: "hallmark.example.com" }, { name: "Unslop", what: "", url: "unslop.example.com" }, { name: "Hairline", what: "", url: "hairline.example.com" }] }
        : { pillar: "design", id: "design-plugins", title: "Design plugins", angle: "a", countdown: false };
      return new Response(JSON.stringify({ model: "fake", choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }] }));
    }
    return url.includes("api.github.com/search") ? new Response(JSON.stringify({ items: [] })) : new Response(page, { headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  const r = await handleCommand({ root: dir, text: "topic: Hallmark, Unslop, Hairline", env: KEYS, fetchImpl: f, now: NOW });
  assert.match(r.reply!, /Heads up: Hallmark, Unslop are already in your queue as "claude-design-plugins"; new here: Hairline\. Reply "skip" if it's a repeat\./);
  // checklist steps: matched on their meaningful words ("Add a sitemap" ↔ a topic that mentions sitemaps)
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n> Design.\n- before-you-publish | Before you publish | favicon, title, meta description, sitemap | https://x.example.com\n");
  const steps = (async (u: unknown, init?: RequestInit) => {
    if (!String(u).includes("api.groq.com")) return f(u as string, init);
    const system = String(JSON.parse(String(init?.body)).messages[0].content);
    const reply = /OFFICIAL page of the tool/.test(system) ? { same: true } : /social media post/.test(system)
      ? { about: "checklist", tools: [{ name: "Add a sitemap", what: "", url: "a.example.com" }, { name: "Add your title and description", what: "", url: "b.example.com" }, { name: "Set up analytics", what: "", url: "c.example.com" }] }
      : { pillar: "design", id: "launch-checklist", title: "Launch checklist", angle: "a", countdown: false };
    return new Response(JSON.stringify({ model: "fake", choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }] }));
  }) as typeof fetch;
  const s2 = await handleCommand({ root: dir, text: "topic: launch checklist", env: KEYS, fetchImpl: steps, now: NOW });
  assert.match(s2.reply!, /Heads up: Add a sitemap, Add your title and description are already in your queue as "before-you-publish"; new here: Set up analytics\./);
});

test("'topic: …' typed works the same; nothing found → says so, adds nothing", async () => {
  const dir = sandbox([]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n> Making sites look designed.\n");
  const f = (async (u: unknown) => String(u).includes("api.groq.com")
    ? new Response(JSON.stringify({ model: "fake", choices: [{ message: { content: JSON.stringify({ about: "x", tools: [{ name: "Nothingburger", what: "?", url: "", guess: "nothing.example.com" }] }) }, finish_reason: "stop" }] }))
    : String(u).includes("api.github.com/search") ? new Response(JSON.stringify({ items: [] })) : new Response("gone", { status: 404 })) as typeof fetch;
  const r = await handleCommand({ root: dir, text: "topic: Nothingburger is the best tool", env: KEYS, fetchImpl: f, now: NOW });
  assert.match(r.reply!, /I read: Nothingburger\. But I couldn't find an official page/);
  assert.equal(r.did, "message: no sources");
  // and a picture that can't be downloaded explains itself
  const bad = await handleCommand({ root: dir, text: "(image)", mediaId: "M", env: {}, fetchImpl: f, now: NOW, loadImage: async () => { throw new Error("not a picture (video/mp4)"); } });
  assert.match(bad.reply!, /I couldn't open that picture \(not a picture \(video\/mp4\)\)/);
});

test("'queue' shows the next topics in the order they'll be made (one per pillar, in turn)", async () => {
  const dir = sandbox([{ id: "vid_0002" }]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), "## pillar: design\n> D.\n- d1 | Design one | a | https://a.example.com | countdown\n- d2 | Design two | a | https://a.example.com\n\n## pillar: clients\n> C.\n- c1 | Clients one | a | https://a.example.com | list\n");
  writeFileSync(join(dir, "memory/topics.json"), JSON.stringify({ done: [{ id: "d1", title: "Design one", kind: "evergreen", runId: "vid_0001", status: "approved", pillar: "design", at: "2026-11-25T10:00:00Z" }] }));
  const r = await handleCommand({ root: dir, text: "queue", env: {}, fetchImpl: noModel, now: NOW });
  assert.equal(r.did, "queue");
  // design was used last, so clients goes first; d1 is made already
  assert.match(r.reply!, /Next videos, in order \(2 a day\):\n1\. Clients one \(list, 30–45 s\) \[clients\]\n2\. Design two \(30–45 s\) \[design\]/);
  assert.match(r.reply!, /2 topics left: design 1, clients 1\./);
  assert.match(r.reply!, /Waiting for your review: vid_0002\./);
  assert.equal((await handleCommand({ root: dir, text: "what's next?", env: {}, fetchImpl: noModel, now: NOW })).did, "queue");
});

test("queue edits: drop / undo / move up / next, by the numbers of the last 'queue' list", async () => {
  const dir = sandbox([]);
  mkdirSync(join(dir, "knowledge/topics"), { recursive: true });
  const md = "## pillar: design\n> D.\n- d1 | Design one | a | https://a.example.com\n- d2 | Design two | a | https://a.example.com\n- d3 | Design three | a | https://a.example.com\n\n## pillar: clients\n> C.\n- c1 | Clients one | a | https://a.example.com\n";
  writeFileSync(join(dir, "knowledge/topics/evergreen.md"), md);
  writeFileSync(join(dir, "memory/topics.json"), JSON.stringify({ done: [] }));
  const say = async (text: string) => (await handleCommand({ root: dir, text, env: {}, fetchImpl: noModel, now: NOW })).reply!;
  const file = () => readFileSync(join(dir, "knowledge/topics/evergreen.md"), "utf8");
  assert.match(await say("queue"), /1\. Design one \(30–45 s\) \[design\]\n2\. Clients one \(30–45 s\) \[clients\]\n3\. Design two \(30–45 s\) \[design\]\n4\. Design three \(30–45 s\) \[design\]/);
  // drop 3 = "Design two" from the list he saw
  const dropped = await say("drop 3");
  assert.match(dropped, /^Dropped "Design two"\. \(Changed your mind\? Send "undo"\.\)/);
  assert.doesNotMatch(file(), /d2 \|/);
  assert.match(dropped, /3\. Design three \(30–45 s\) \[design\]/, "the reply is the new numbered list");
  assert.match(await say("undo"), /^Brought back "Design two"/);
  assert.equal(file(), md, "undo puts the line back exactly where it was");
  // move: within its group
  await say("queue");
  assert.match(await say("move 4 up"), /^Moved "Design three" ahead of "Design two" \(both design\)/);
  assert.ok(file().indexOf("- d3 |") < file().indexOf("- d2 |"));
  assert.match(await say("move 1 up"), /already first in its group \(design\)\. To make it the very next video, send "next 1"/);
  // next: pinned before the rotation, and the picker takes it first
  await say("queue");
  const pinned = await say("next 2");
  assert.match(pinned, /^"Clients one" is now the very next video\.[\s\S]*1\. Clients one \(30–45 s\) \[clients\] \(pinned\)/);
  const { Topics } = await import("../src/harness/topics.ts");
  const page = `<html><body>${"Real docs text. ".repeat(100)}</body></html>`;
  const t = await new Topics(dir).pick({ trendingEvery: 0, fetchImpl: (async () => new Response(page, { headers: { "content-type": "text/html" } })) as typeof fetch });
  assert.equal(t?.id, "c1");
  assert.doesNotMatch(await say("queue"), /pinned/, "the pin is used up once picked");
  assert.match(await say("drop 9"), /There's no 9 in the queue list/);
  assert.equal(parseRules("next video"), null);
});

test("a failed Part 2 while Part 1 waits: 'redo vid_0027' remakes ONLY Part 2 and leaves Part 1 alone (3 Dec)", async () => {
  const dir = sandbox([{ id: "vid_0026", title: "Your database might be wide open" }, { id: "vid_0027", status: "failed", title: "Your database might be wide open", wamids: ["wamid.P2"] }]);
  for (const [id, part] of [["vid_0026", 1], ["vid_0027", 2]] as const) {
    const p = join(dir, "runs", id, "report.json"), r = JSON.parse(readFileSync(p, "utf8"));
    r.topic.id = "supabase-rls"; r.series = { group: "supabase-rls@x", part, of: 2 }; if (part === 2) r.failure = "fact-check: split command";
    writeFileSync(p, JSON.stringify(r));
  }
  for (const [text, ctx] of [["redo vid_0027", undefined], ["redo", "wamid.P2"]] as const) {
    const calls: [string, Record<string, string>][] = [];
    const r = await handleCommand({ root: dir, text, contextId: ctx, env: {}, fetchImpl: noModel, now: NOW, dispatch: async (w, i) => { calls.push([w, i]); } });
    assert.deepEqual(calls, [["kobi.yml", { topic: "vid_0027" }]], text);
    assert.match(r.reply!, /Remaking only Part 2 of "Your database might be wide open" now .*continuing from Part 1 \(vid_0026/);
    assert.equal(status(dir, "vid_0026"), "awaiting-review", "Part 1 untouched");
  }
});

test("message ids are stored and sent only as hashes: the phone number inside a wamid never reaches the public repo or its logs", () => {
  const raw = `wamid.${Buffer.from("\x1d\x05\x0d2348012345678\x15\x02").toString("base64")}`, h = hashId(raw);
  assert.match(h, /^wa_[0-9a-f]{24}$/);
  assert.equal(relayHashId(raw), h, "relay and harness must agree, or replies stop matching their video");
  assert.equal(hashId(h), h, "hashing twice changes nothing");
  assert.equal(hashId(""), "");
});

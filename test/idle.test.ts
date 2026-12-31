/** idle.ts: posting can't stop silently again (27–30 Dec: 4 days without a post and without a word). No network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../src/harness/store.ts";
import { idleAlert, videoLink } from "../src/harness/idle.ts";
import { handleCommand } from "../src/harness/wa-command.ts";
import type { KobiReport } from "../src/harness/kobi.ts";

const NOW = new Date("2026-12-30T12:00:00Z"), REPO = "adonishdi99-ops/Harness";
const store = () => { const s = new Store(mkdtempSync(join(tmpdir(), "idle-"))); mkdirSync(s.p("memory"), { recursive: true }); return s; };
const run = (id: string, status: string, created: string, posts: { service: string; status: string; dueAt?: string }[] = []) =>
  ({ id, project: "kobi", status, createdAt: created, topic: { title: `Title ${id}` }, ...(posts.length ? { publish: { at: created, posts } } : {}) }) as unknown as KobiReport;

test("idle: the real 27–30 Dec case gives one reminder a day, with a link to the video itself", () => {
  const s = store(), runs = [run("vid_0118", "approved", "2026-12-24T10:00:00Z", [{ service: "tiktok", status: "sent", dueAt: "2026-12-27T00:00:00Z" }]), run("vid_0142", "awaiting-review", "2026-12-29T01:00:00Z"), run("vid_0143", "awaiting-review", "2026-12-30T08:00:00Z")];
  const a = idleAlert(s, runs, NOW, REPO)!;
  assert.equal(a[0], "Nothing has posted for 3 days: 2 videos waiting for your decision");
  assert.match(a[1], /^Newest: vid_0143 Title vid_0143 · vid_0142/);
  assert.equal(a[2], "https://github.com/adonishdi99-ops/Harness/releases/download/kobi-media/vid_0143__video.mp4");
  assert.equal(idleAlert(s, runs, new Date(NOW.getTime() + 6 * 3600000), REPO), null, "not again 6 h later");
  assert.ok(idleAlert(s, runs, new Date(NOW.getTime() + 24 * 3600000), REPO), "again the next day");
});

test("idle: quiet when something posted, is scheduled, or nothing waits; a failed or YouTube-only post doesn't count as posting", () => {
  const w = run("vid_0143", "awaiting-review", "2026-12-30T08:00:00Z"), p = (service: string, status: string, dueAt: string) => run("vid_0140", "approved", "2026-12-29T08:00:00Z", [{ service, status, dueAt }]);
  assert.equal(idleAlert(store(), [], NOW, REPO), null);
  assert.equal(idleAlert(store(), [w, p("tiktok", "sent", "2026-12-30T00:00:00Z")], NOW, REPO), null);
  assert.equal(idleAlert(store(), [w, p("instagram", "scheduled", "2026-12-31T00:00:00Z")], NOW, REPO), null);
  assert.ok(idleAlert(store(), [w, p("tiktok", "error", "2026-12-30T00:00:00Z")], NOW, REPO));
  assert.ok(idleAlert(store(), [w, p("youtube", "sent", "2026-12-30T00:00:00Z")], NOW, REPO));
  assert.equal(idleAlert(store(), [run("vid_0058", "awaiting-review", "2026-11-20T00:00:00Z")], NOW, REPO), null, "its file is deleted after 30 days");
  assert.equal(videoLink("../x", REPO), undefined);
});

test('idle: "status" on WhatsApp lists what waits, newest first, each with its video', async () => {
  const s = store();
  for (const r of [run("vid_0142", "awaiting-review", "2026-12-29T01:00:00Z"), run("vid_0143", "awaiting-review", "2026-12-30T08:00:00Z")]) { mkdirSync(s.p(`runs/${r.id}`), { recursive: true }); s.writeJson(`runs/${r.id}/report.json`, r); }
  const { reply } = await handleCommand({ root: s.root, text: "status", env: { GITHUB_REPOSITORY: REPO }, now: () => NOW, dispatch: async () => {} } as Parameters<typeof handleCommand>[0]);
  assert.match(reply!, /^Waiting for you: 2\. Reply e\.g\. "post vid_0143"\.\n• vid_0143: [^\n]*\n  https:\S+vid_0143__video\.mp4\n• vid_0142/);
});

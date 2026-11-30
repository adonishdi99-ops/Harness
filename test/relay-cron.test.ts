/** The Vercel cron endpoint: only Vercel may call it; it starts the right workflows. No network. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AFTERNOON, handleCron, jobsFor, MORNING } from "../relay/api/cron.ts";
import { readFileSync } from "node:fs";

const env = { CRON_SECRET: "s3cret", GITHUB_TOKEN: "gh", GITHUB_REPO: "o/r" };

test("cron: refuses anyone without Vercel's secret; starts kobi (scheduled) + status; scout only in the morning", async () => {
  const calls: { url: string; body: unknown; auth: string }[] = [];
  const f = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: (init?.headers as Record<string, string>).authorization });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  assert.equal((await handleCron(null, MORNING, env, f)).status, 401);
  assert.equal((await handleCron("Bearer wrong", MORNING, env, f)).status, 401);
  assert.equal((await handleCron("Bearer s3cret", MORNING, {}, f)).status, 401, "no secret configured = nobody gets in");
  assert.equal(calls.length, 0);

  const r = await handleCron("Bearer s3cret", MORNING, env, f);
  assert.equal(r.status, 200);
  assert.deepEqual(calls.map((c) => c.url.split("/workflows/")[1]), ["kobi.yml/dispatches", "publish-status.yml/dispatches", "topic-scout.yml/dispatches"]);
  assert.deepEqual(calls[0].body, { ref: "main", inputs: { scheduled: "true" } }, "the video run still checks 'is one due today?'");
  assert.deepEqual(calls[2].body, { ref: "main", inputs: { force: "false" } }, "the scout still decides if it's due");
  assert.ok(calls.every((c) => c.auth === "Bearer gh"));
  assert.deepEqual(jobsFor(AFTERNOON).map((j) => j.workflow), ["kobi.yml", "publish-status.yml"]);
});

test("cron: vercel.json schedules match the handler's", () => {
  const v = JSON.parse(readFileSync(new URL("../relay/vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(v.crons.map((c: { schedule: string }) => c.schedule), [MORNING, AFTERNOON]);
  assert.ok(v.crons.every((c: { path: string }) => c.path === "/api/cron"));
});

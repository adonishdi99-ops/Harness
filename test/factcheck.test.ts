/** Stage 2: the command lab runs real git (no network); the fact-check uses the scripted fake LLM. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fakeFetch } from "../src/harness/fake.ts";
import { extractCommands, factCheck, labTranscript, refusal, runCommandLab, tokenize } from "../src/harness/factcheck.ts";
import { LlmClient, type HarnessConfig } from "../src/harness/llm.ts";
import type { ExplainerDraft } from "../src/explainer.schema.ts";

const repo = new URL("..", import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(`${repo}config/harness.json`, "utf8")) as HarnessConfig;
const hasFilterRepo = spawnSync("git", ["filter-repo", "--version"]).status === 0;

test("lab refuses anything that isn't a plain, allowlisted git command", () => {
  assert.match(refusal(tokenize("rm -rf /"))!, /only git/);
  assert.match(refusal(tokenize("git log | head"))!, /shell/);
  assert.match(refusal(tokenize("git -c alias.x=!sh x"))!, /options before/);
  assert.match(refusal(tokenize("git clone https://evil.example/x"))!, /allowlist|URLs/);
  assert.match(refusal(tokenize("git push https://github.com/me/repo main"))!, /URLs/);
  assert.match(refusal(tokenize("git remote add origin git@github.com:me/x.git"))!, /URLs|remote/);
  assert.match(refusal(tokenize("git commit -m $(whoami)"))!, /shell/);
  assert.equal(refusal(tokenize('git commit -m "remove .env"')), null);
  assert.deepEqual(tokenize('git commit -m "remove .env"'), ["git", "commit", "-m", "remove .env"]);
});

test("lab: git rm --cached + push does NOT remove .env from history (the vid_0002 mistake)", () => {
  const lab = runCommandLab(["git rm --cached .env", 'git commit -m "stop tracking .env"', "git push --force"]);
  assert.deepEqual(lab.steps.map((s) => [s.ran, s.exit]), [[true, 0], [true, 0], [true, 0]]);
  assert.equal(lab.after?.localHistoryHasEnv, true);
  assert.equal(lab.after?.remoteHistoryHasEnv, true);
  assert.equal(lab.after?.workingTreeHasEnv, true, "--cached keeps the file on disk");
  assert.match(labTranscript(lab), /in origin's history: YES/);
});

test("lab: git filter-repo really scrubs local history (and removes the origin remote)", { skip: !hasFilterRepo && "git-filter-repo not installed here (it is in CI)" }, () => {
  const lab = runCommandLab(["git filter-repo --path .env --invert-paths", "git push --force"]);
  assert.equal(lab.steps[0].exit, 0, lab.steps[0].output);
  assert.equal(lab.after?.localHistoryHasEnv, false);
  assert.notEqual(lab.steps[1].exit, 0, "filter-repo drops 'origin', so a plain push fails until it's re-added");
  assert.equal(lab.after?.remoteHistoryHasEnv, true);
});

test("lab: the split filter-repo command (the vid_0003 mistake) shows what it really does", { skip: !hasFilterRepo && "git-filter-repo not installed here" }, () => {
  const lab = runCommandLab(["git filter-repo --path .env"]);
  assert.equal(lab.steps[0].exit, 0);
  assert.deepEqual(lab.after?.trackedFiles, [".env"], "everything EXCEPT .env is gone: the opposite of what the viewer wanted");
  assert.match(labTranscript(lab), /tracked files now: \.env \(started as/);
});

const draft = (lines: string[]) => ({ beats: [{ say: "x", card: { kind: "terminal", lines } }] }) as unknown as ExplainerDraft;

test("extractCommands takes only the typed $ lines of terminal cards", () => {
  assert.deepEqual(extractCommands(draft(["$ git status", "On branch main", "$ git rm --cached .env"])), ["git status", "git rm --cached .env"]);
});

const topic = { id: "t", title: "Your .env file is on GitHub", angle: "a", kind: "evergreen" as const,
  source: { url: "https://docs.example/x", title: "x", site: "docs.example", points: 0, text: "Use git filter-repo to remove a file from history." } };

test("fact-check: a contradicted claim fails; with a source, 'unsupported' fails too", async () => {
  const lab = runCommandLab(["git rm --cached .env"]);
  const llm = new LlmClient(cfg, { GROQ_API_KEY: "k" }, fakeFetch({ worker: [], judge: [], check: [
    { claims: [{ claim: "git rm --cached removes .env from history", verdict: "contradicted", why: "lab: still in history" },
      { claim: "rotate keys", verdict: "supported", why: "" }] },
  ] }));
  const r = await factCheck({ llm, system: readFileSync(`${repo}prompts/fact-check.md`, "utf8"), topic, draft: draft(["$ git rm --cached .env"]), lab, avoidProvider: "gemini" });
  assert.equal(r.status, "checked");
  assert.equal(r.pass, false);
  assert.match(r.status === "checked" ? r.problems[0] : "", /^WRONG: "git rm --cached removes \.env from history"/);

  const llm2 = new LlmClient(cfg, { GROQ_API_KEY: "k" }, fakeFetch({ worker: [], judge: [], check: [{ claims: [{ claim: "x", verdict: "unsupported" }] }] }));
  const r2 = await factCheck({ llm: llm2, system: "technical fact-checker", topic, draft: draft(["$ git status"]), lab, avoidProvider: "gemini" });
  assert.equal(r2.pass, false);
  const llm3 = new LlmClient(cfg, { GROQ_API_KEY: "k" }, fakeFetch({ worker: [], judge: [], check: [{ claims: [{ claim: "x", verdict: "unsupported" }] }] }));
  const r3 = await factCheck({ llm: llm3, system: "technical fact-checker", topic: { ...topic, source: undefined }, draft: draft(["$ git status"]), lab, avoidProvider: "gemini" });
  assert.equal(r3.pass, true, "no source: only contradictions fail");
});

test("fact-check fails closed when no model is reachable", async () => {
  const llm = new LlmClient(cfg, {}, fakeFetch({ worker: [], judge: [] }));
  const r = await factCheck({ llm, system: "technical fact-checker", topic, draft: draft(["$ git status"]), lab: { steps: [] }, avoidProvider: "gemini" });
  assert.equal(r.status, "unavailable");
  assert.equal(r.pass, false);
});

test("fact-check waits out a per-minute 429 once, then succeeds", async () => {
  // groq is the only key: first call 429s (one Groq model per this test's config would fall through; failFirst covers all 3)
  let slept = 0;
  const llm = new LlmClient(cfg, { GROQ_API_KEY: "k" }, fakeFetch({ worker: [], judge: [], failFirst: [429, 429, 429], check: [{ claims: [] }] }));
  const r = await factCheck({ llm, system: "technical fact-checker", topic, draft: draft(["$ git status"]), lab: { steps: [] }, avoidProvider: "gemini", sleep: async (ms) => { slept = ms; } });
  assert.equal(slept, 65_000);
  assert.equal(r.status, "checked");
});

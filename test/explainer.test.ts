/** Explainer: draft checks (E1–E5), beat timing and pacing (E6). No network, no render. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkDraft, checkTiming, explainerScript, previewVoice, timeBeats } from "../src/harness/explainer.ts";
import { parseFacts } from "../src/validate_scene.ts";

const repo = new URL("..", import.meta.url).pathname;
const facts = parseFacts(readFileSync(`${repo}knowledge/facts.md`, "utf8"));
const sample = () => JSON.parse(readFileSync(`${repo}fixtures/explainer/api-key.draft.json`, "utf8"));
const failing = (d: unknown) => checkDraft(d, { facts, root: repo }).checks.filter((c) => !c.pass);

test("the sample explainer draft passes E1–E5", () => {
  assert.deepEqual(failing(sample()), []);
});

test("E1 rejects text that would overflow a card", () => {
  const d = sample(); d.beats[1].card.lines[0] = "x".repeat(40);
  assert.equal(failing(d)[0].id, "E1");
});

test("E2: hook first, highlight in range, caption keys must be spoken", () => {
  const d = sample(); [d.beats[0], d.beats[1]] = [d.beats[1], d.beats[0]];
  assert.match(failing(d)[0].details.join(), /beat 1 must be a hook/);
  const e = sample(); e.beats[1].card.highlight = 9; e.beats[2].keys = ["banana"];
  const det = failing(e).find((c) => c.id === "E2")!.details.join("\n");
  assert.match(det, /highlight 9/); assert.match(det, /"banana"/);
});

test("E3: invented numbers and stats are rejected, code lines may contain numbers", () => {
  const d = sample(); d.beats[3].say = "Someone used 4000 dollars of credits on your bill overnight.";
  d.beats[2].card = { kind: "stat", value: "73%", label: "of apps leak keys", source: "trust me" };
  const det = failing(d).find((c) => c.id === "E3")!.details.join("\n");
  assert.match(det, /"4000"/); assert.match(det, /stat "73%"/);
  const ok = sample(); ok.beats[5].card.lines[2] = "  const port = 3000;";
  assert.deepEqual(failing(ok), []);
});

test("E4 keyword and E5 screenshot files", () => {
  const d = sample(); d.posts.x = "Check this out\nYour API key is public.";
  d.beats[2].card = { kind: "screenshot", asset: "shots/missing.png" };
  const ids = failing(d).map((c) => c.id);
  assert.deepEqual(ids, ["E4", "E5"]);
});

test("timeBeats puts each card on its first spoken word; E6 catches rushed cards", () => {
  const d = checkDraft(sample(), { facts, root: repo }).draft!;
  const { voice } = previewVoice(explainerScript(d));
  const beats = timeBeats(d, voice);
  assert.equal(beats[0].t0, 0);
  assert.equal(beats.at(-1)!.t1, voice.duration);
  for (let i = 1; i < beats.length; i++) {
    assert.equal(beats[i].t0, beats[i - 1].t1);
    assert.ok(Math.abs(beats[i].t0 - (voice.words[beats[i].w0].start - 0.12)) < 1e-3);
  }
  assert.equal(checkTiming(beats, voice).check.pass, true);
  const short = sample(); short.beats[2].say = "Easy to find.";
  const d2 = checkDraft(short, { facts, root: repo }).draft!, v2 = previewVoice(explainerScript(d2)).voice;
  assert.match(checkTiming(timeBeats(d2, v2), v2).check.details.join(), /beat 3 is on screen/);
});

test("timeBeats refuses a voice that doesn't match the script", () => {
  const d = checkDraft(sample(), { facts, root: repo }).draft!;
  const { voice } = previewVoice(explainerScript(d) + " extra words");
  assert.throws(() => timeBeats(d, voice), /words but the voice has/);
});

test("E2: exactly one CTA, last; a comment CTA must ask a question", () => {
  const d = sample(); d.beats.pop();
  assert.match(failing(d).find((c) => c.id === "E2")!.details.join(), /last beat must be the only "cta"/);
  const q = sample(); q.beats.at(-1).card.text = "Tell me below";
  assert.match(failing(q).find((c) => c.id === "E2")!.details.join(), /must be a question/);
  const two = sample(); two.beats[3].card = { kind: "cta", action: "save", text: "Save this" };
  assert.match(failing(two).find((c) => c.id === "E2")!.details.join(), /found 2/);
});

test("V2.2 picture cards: the example uses flow + verdict + chapters and passes; bad shapes are caught", async () => {
  const { checkDraft } = await import("../src/harness/explainer.ts");
  const facts = { allowedNumbers: new Set<string>(), bannedPhrases: [] } as unknown as Parameters<typeof checkDraft>[1]["facts"];
  const ok = checkDraft(sample(), { facts, root: repo });
  assert.ok(ok.checks.every((c) => c.pass), JSON.stringify(ok.checks.filter((c) => !c.pass)));
  const d = sample();
  d.beats[3].card.bad = 4; d.beats[3].card.nodes = d.beats[3].card.nodes.slice(0, 3);
  d.beats[2].chapter = "THE HOOK";
  const r = checkDraft(d, { facts, root: repo });
  assert.match(JSON.stringify(r.checks), /flow \\"bad\\" is 4 but there are 3 nodes/);
  assert.match(JSON.stringify(r.checks), /production jargon/);
  const logo = sample(); logo.beats[3].card.nodes[0].icon = "github";
  assert.equal(checkDraft(logo, { facts, root: repo }).checks[0].pass, false, "only the fixed icon set");
});

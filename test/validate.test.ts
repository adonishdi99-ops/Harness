/**
 * Each test breaks ONE rule on a copy of the good fixture and asserts that exactly
 * the expected check fails. This proves each check catches its own failure mode and
 * that the good scene isn't passing by accident.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseFacts, parseLicenses, validateScene, type Report } from "../src/validate_scene.ts";

const dir = new URL("../fixtures/", import.meta.url);
const good = JSON.parse(readFileSync(new URL("good.scene.json", dir), "utf8"));
const facts = parseFacts(readFileSync(new URL("knowledge/facts.md", dir), "utf8"));
const licenses = parseLicenses(readFileSync(new URL("assets/music/LICENSES.md", dir), "utf8"));

const clone = () => structuredClone(good);
const run = (scene: unknown) => validateScene(scene, { facts, licenses });
const failed = (r: Report) => r.checks.filter((c) => !c.pass).map((c) => c.id);
const detail = (r: Report, id: string) => r.checks.find((c) => c.id === id)?.details.join(" | ") ?? "";

test("good fixture passes every hard check", () => {
  const r = run(clone());
  assert.deepEqual(failed(r), [], JSON.stringify(r.checks, null, 2));
  assert.equal(r.pass, true);
});

test("H0: wrong fps and an off-brand colour are rejected by the schema", () => {
  const s = clone();
  s.fps = 25;
  s.segments[0].texts[0].color = "purple";
  const r = run(s);
  assert.deepEqual(failed(r), ["H0"]);
  assert.match(detail(r, "H0"), /fps/);
  assert.match(detail(r, "H0"), /color/);
});

test("H0: a gap in the timeline is rejected", () => {
  const s = clone();
  s.segments[1].from = 80;
  assert.match(detail(run(s), "H0"), /expected 75/);
});

test("H0: unknown fields are rejected (workers can't smuggle in props)", () => {
  const s = clone();
  s.segments[0].texts[0].gradient = "linear-gradient(purple, blue)";
  assert.deepEqual(failed(run(s)), ["H0"]);
});

test("H0: media templates need assets; BeforeAfter needs assetAfter", () => {
  const s = clone();
  delete s.segments[2].asset;
  assert.match(detail(run(s), "H0"), /ScreenDemo needs an asset/);
  const ba = clone();
  ba.segments[3].template = "BeforeAfter";
  assert.match(detail(run(ba), "H0"), /BeforeAfter needs assetAfter/);
  ba.segments[3].assetAfter = { path: "recordings/after.mp4", origin: "own-screen-capture" };
  assert.deepEqual(failed(run(ba)), []);
});

test("H4: text below the safe zone fails", () => {
  const s = clone();
  s.segments[2].texts[0].box.y = 1450; // 1450 + 120 = 1570 > 1500
  assert.deepEqual(failed(run(s)), ["H4"]);
});

test("H4: caption under the right-hand buttons fails", () => {
  const s = clone();
  s.captions[0].box.w = 960; // 60 + 960 = 1020 > 940
  assert.deepEqual(failed(run(s)), ["H4"]);
});

test("H5: a voice line without captions fails", () => {
  const s = clone();
  s.captions = s.captions.filter((c: { voiceId: string }) => c.voiceId !== "v2");
  assert.deepEqual(failed(run(s)), ["H5"]);
});

test("H5: caption text that doesn't match the speech fails; punctuation is ignored", () => {
  const s = clone();
  s.captions[2].text = "stop losing money in chats";
  assert.deepEqual(failed(run(s)), ["H5"]);
  const ok = clone();
  ok.captions[2].text = "Stop losing orders, in chats!";
  assert.deepEqual(failed(run(ok)), []);
});

test("H6: hook that arrives late or runs long fails", () => {
  const s = clone();
  s.segments[0].texts[0].from = 10;
  s.segments[0].texts[0].durationInFrames = 65;
  assert.match(detail(run(s), "H6"), /frame 10/);
  const long = clone();
  long.hook.variants[1] = "This one AI WhatsApp agent never ever sleeps";
  assert.match(detail(run(long), "H6"), /8 words/);
});

test("H6: a video that opens on a ScreenDemo fails", () => {
  const s = clone();
  s.segments[0].template = "ScreenDemo";
  s.segments[0].asset = { path: "recordings/x.mp4", origin: "own-screen-capture" };
  assert.deepEqual(failed(run(s)), ["H6"]);
});

test("H7: body text below 64px fails", () => {
  const s = clone();
  s.segments[2].texts[0].fontSize = 40;
  assert.deepEqual(failed(run(s)), ["H7"]);
});

test("H8: music with no licence row, or a non-commercial licence, fails", () => {
  const s = clone();
  s.music.file = "assets/music/random.mp3";
  assert.deepEqual(failed(run(s)), ["H8"]);
  const meta = clone();
  meta.music.file = "assets/music/meta-only.mp3";
  assert.match(detail(run(meta), "H8"), /not marked commercial/);
});

test("H9: banned phrases, unverified numbers, testimonials and client claims fail", () => {
  const cases: [string, RegExp][] = [
    ["This bot is production-ready", /production-ready/],
    ["Fully automated order handling", /fully automated/],
    ["Used by 500 shops", /500/],
    ["“Best bot ever, saved my business” — Tunde", /testimonial/],
    ["Trusted by shops in Lagos", /client\/user claim/],
  ];
  for (const [text, re] of cases) {
    const s = clone();
    s.segments[5].texts[0].content = text.split(" ").slice(0, 7).join(" ");
    s.posts.x = `AI WhatsApp agent. ${text}`;
    const r = run(s);
    assert.ok(failed(r).includes("H9"), `expected H9 to fail for: ${text}`);
    assert.match(detail(r, "H9"), re);
  }
});

test("H9: numbers listed in facts.md are allowed", () => {
  const s = clone();
  s.posts.x = "AI WhatsApp agent: blank folder to working bot in 60 seconds.";
  assert.deepEqual(failed(run(s)), []);
});

test("H10: missing keyword in a post's first line fails", () => {
  const s = clone();
  s.posts.x = "Built a bot for shops.\nAI WhatsApp agent inside.";
  assert.deepEqual(failed(run(s)), ["H10"]);
});

test("H11: an asset downloaded from a platform fails", () => {
  const s = clone();
  s.segments[2].asset.path = "downloads/ssstik_7712.mp4";
  assert.deepEqual(failed(run(s)), ["H11"]);
});

test("H12: a link in any post fails", () => {
  const s = clone();
  s.posts.instagram = "AI WhatsApp agent for shops. Try it: adonisbuilds.vercel.app";
  assert.deepEqual(failed(run(s)), ["H12"]);
});

test("aiVoice adds the TikTok AI-label action; long holds produce warnings, not failures", () => {
  const s = clone();
  s.aiVoice = true;
  s.segments[4].durationInFrames = 150; // 5 s A-roll with no cut
  s.segments[5].from = 480;
  s.segments[5].texts[0].from = 480;
  s.segments[6].from = 570;
  s.segments[6].texts[0].from = 570;
  s.durationInFrames = 660;
  const r = run(s);
  assert.equal(r.pass, true, JSON.stringify(failed(r)));
  assert.ok(r.actions.some((a) => /AI-generated/.test(a)));
  assert.ok(r.warnings.some((w) => w.id === "W1"));
});

test("parseFacts strips human notes and ignores '(none yet)'", () => {
  assert.ok(facts.allowedNumbers.has("60"));
  assert.deepEqual(facts.clients, []);
  assert.ok(facts.bannedPhrases.includes("fully automated"));
});

test("CLI exit codes: 0 pass, 1 fail, 2 bad input", () => {
  const cli = (args: string[]) => {
    try {
      execFileSync("npx", ["tsx", "src/validate_scene.ts", ...args], { cwd: new URL("..", import.meta.url), stdio: "pipe" });
      return 0;
    } catch (e) {
      return (e as { status: number }).status;
    }
  };
  const f = ["--facts", "fixtures/knowledge/facts.md", "--licenses", "fixtures/assets/music/LICENSES.md"];
  assert.equal(cli(["fixtures/good.scene.json", ...f]), 0);
  assert.equal(cli(["fixtures/bad.scene.json", ...f]), 1);
  assert.equal(cli(["fixtures/nope.json", ...f]), 2);
  assert.equal(cli(["fixtures/good.scene.json"]), 2);
});

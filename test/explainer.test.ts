/** Explainer: draft checks (E1–E5), beat timing and pacing (E6). No network, no render. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkDraft, checkHashtags, checkTiming, explainerScript, namedInSource, parseHashtagRules, previewVoice, timeBeats } from "../src/harness/explainer.ts";
import { parseFacts } from "../src/validate_scene.ts";
import { demoFlipAt } from "../src/remotion/explainer/timing.ts";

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

const list = () => JSON.parse(readFileSync(`${repo}fixtures/explainer/tokens-list.draft.json`, "utf8"));
const COSTS = "## Reduce token usage. Use /clear to start fresh. /compact Focus on code samples. Use plan mode for complex tasks. Delegate verbose operations to subagents.";
const listTopic = { format: "list" as const, source: { text: COSTS } };

test("E7: a 'save this' list needs 3–5 pick cards, each named in the sources (no invented tools)", () => {
  const ok = checkDraft(list(), { facts, root: repo, topic: listTopic }).checks.filter((c) => !c.pass);
  assert.deepEqual(ok, []);
  // invented tool → rejected before any model sees it
  const d = list(); d.beats[4].card.name = "TokenSaver Pro";
  assert.match(checkDraft(d, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E7")!.details.join(), /"TokenSaver Pro" is not named in the source/);
  // too few picks for a list
  const few = list(); few.beats.splice(4, 2);
  assert.match(checkDraft(few, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E7")!.details.join(), /use 3–5 "pick" cards.*found 2/);
  // the same tool twice
  const dup = list(); dup.beats[3].card.name = "/clear";
  assert.match(checkDraft(dup, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E7")!.details.join(), /already a pick/);
  // pick cards with no source at all
  assert.match(checkDraft(list(), { facts, root: repo }).checks.find((c) => c.id === "E7")!.details.join(), /need a topic with source pages/);
});

test("E7 name matching: whole words, case and punctuation tolerant", () => {
  assert.equal(namedInSource("Plan Mode", COSTS), true);
  assert.equal(namedInSource("/clear", COSTS), true);
  assert.equal(namedInSource("clear", "Use /clear to start"), true);
  assert.equal(namedInSource("Piper", "a pipe and a piper1-gpl repo"), false);
  assert.equal(namedInSource("piper1-gpl", "github.com/OHF-Voice/piper1-gpl."), true);
});

test("E3 + picks: the list's own count and item numbers may be digits; other numbers still need facts.md", () => {
  assert.deepEqual(checkDraft(list(), { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E3")!.details, []); // "4 fixes", "1. /clear"
  const d = list(); d.beats[0].card.kicker = "Save 9 hours a week";
  assert.match(checkDraft(d, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E3")!.details.join(), /number "9"/);
  const n = list(); n.beats[2].say = "Number one. " + n.beats[2].say.slice("First. ".length);
  assert.match(checkDraft(n, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E3")!.details.join(), /banned phrase "number one"/);
});

test("E8 hashtags: your rules in knowledge/hashtags.md — 3–5 specific tags, a community tag, nothing generic", () => {
  const rules = parseHashtagRules(readFileSync(`${repo}knowledge/hashtags.md`, "utf8"));
  assert.ok(rules.community.has("claudecode") && rules.community.has("vibecoding"));
  assert.ok(rules.banned.has("fyp") && rules.banned.has("viral") && rules.banned.has("ai"));
  const e8 = (posts: Record<string, string>) => { const d = list(); d.posts = { ...d.posts, ...posts }; return checkHashtags(d, rules).join("\n"); };
  assert.equal(e8({}), "", "the sample list draft follows the rules");
  assert.match(e8({ tiktok: "Stop wasting Claude tokens\n#fyp #viral #claudecode" }), /"#fyp" is banned[\s\S]*"#viral" is banned/);
  assert.match(e8({ tiktok: "Stop wasting Claude tokens\n#claudecode" }), /posts\.tiktok: use 3–5 hashtags \(found 1\)/);
  assert.match(e8({ instagram: "Claude tokens\n#a1 #b2 #c3 #d4 #e5 #f6" }), /posts\.instagram: use 3–5 hashtags \(found 6\)/);
  assert.match(e8({ tiktok: "Claude tokens\n#Claude #tokens #promptengineering" }), /"#Claude" must be lowercase[\s\S]*include at least one community tag/);
  assert.match(e8({ x: "Claude tokens #claudecode #vibecoding #webdev" }), /posts\.x: use 0–2 hashtags \(found 3\)/);
  assert.match(e8({ tiktok: "Claude tokens\n#claudecode #tokens #claudecode" }), /repeated/);
  // and it's part of checkDraft (the writer gets these errors back and fixes them)
  const d = list(); d.posts.tiktok = "Claude tokens going fast?\n#fyp #foryou #viral";
  assert.match(checkDraft(d, { facts, root: repo, topic: listTopic }).checks.find((c) => c.id === "E8")!.details.join(), /banned/);
});

// ---------------------------------------------------------------- countdown + two-parters
const part1 = () => {
  const d = sample();
  const last = d.beats[d.beats.length - 1];
  last.say = "That's the leak. In part two, I'll show you how to move the key to a server route.";
  last.card = { kind: "cta", action: "follow", text: "Part 2: the fix. Follow!" };
  last.keys = [];
  return d;
};
const part2 = () => {
  const d = sample();
  d.beats[0].say = "In part one, we saw your API key sitting in the browser. Today, let's move it somewhere safe."; // recap replaces the hook (≤ 28 words a beat, E10)
  return d;
};

test("E9 two-parters: Part 1 ends on a follow + says what Part 2 shows; Part 2 opens with a recap", () => {
  const p1 = { part: { n: 1, of: 2 } }, p2 = { part: { n: 2, of: 2 } };
  const fail = (d: unknown, topic: object) => checkDraft(d, { facts, root: repo, topic }).checks.filter((c) => !c.pass);
  assert.deepEqual(fail(part1(), p1), [], "a good Part 1 passes (incl. 'part two' allowed, E2 follow allowed)");
  assert.deepEqual(fail(part2(), p2), [], "a good Part 2 passes");
  const noFollow = part1(); noFollow.beats[noFollow.beats.length - 1].card = { kind: "cta", action: "save", text: "Save this" };
  assert.match(fail(noFollow, p1).map((c) => c.details.join()).join(), /last card must be a "follow" cta/);
  const noPromise = part1(); noPromise.beats[noPromise.beats.length - 1].say = "That's the leak. Follow so you don't miss what's next.";
  assert.match(fail(noPromise, p1).map((c) => c.details.join()).join(), /must say what Part 2 shows/);
  assert.match(fail(sample(), p2).map((c) => c.details.join()).join(), /open with a one-line recap of Part 1/);
  // "follow" is only for Part 1; a normal video can't use it
  assert.match(fail(part1(), {}).map((c) => c.details.join()).join(), /"follow" is only for Part 1/);
  // digits for the part number are fine in a two-parter ("Part 2") and still not invented elsewhere
  const digits = part1(); digits.beats[digits.beats.length - 1].say = "In part 2, I'll show you the fix.";
  assert.deepEqual(fail(digits, p1), []);
});

test("countdown topics are lists too: 3–5 picks named in the sources (E7)", () => {
  const d = list(); d.beats.splice(4, 2);
  const e7 = checkDraft(d, { facts, root: repo, topic: { format: "countdown", source: { text: COSTS } } }).checks.find((c) => c.id === "E7")!;
  assert.match(e7.details.join(), /use 3–5 "pick" cards/);
});

test("E10 length: the day's ~1 min video and the 30–45 s one each get a word budget, checked before any voice", () => {
  const words = (d: { beats: { say: string }[] }) => d.beats.reduce((n, b) => n + b.say.split(/\s+/).filter(Boolean).length, 0);
  const d = sample(), w = words(d);
  const e10 = (len: "long" | "short", draft: unknown = d) => checkDraft(draft, { facts, root: repo, topic: { length: len } }).checks.find((c) => c.id === "E10")!;
  assert.ok(w >= 135 && w <= 210, `sample is a long script (${w} words)`);
  assert.equal(e10("long").pass, true);
  assert.match(e10("short").details.join(), new RegExp(`short video: 85–115 words .* has ${w} spoken words \\(allowed 75–125\\)`));
  // no length given (older runs, CLI previews) → no word budget, but the per-beat limit still applies
  assert.equal(checkDraft(d, { facts, root: repo }).checks.find((c) => c.id === "E10")!.pass, true);
});

test("E10 per beat: a beat over 28 words is sent back to the writer BEFORE the voice is made (vid_0020/0021 held a card 15 s)", () => {
  const d = sample();
  d.beats[1].say = "VoiceStudio is a whole voice studio on your laptop: clone a voice, design a new one, dub a video. The catch? Its default voice weights are non-commercial. Fun projects, yes. Client work, no.";
  const e10 = checkDraft(d, { facts, root: repo, topic: {} }).checks.find((c) => c.id === "E10")!;
  assert.equal(e10.pass, false);
  assert.match(e10.details.join(), /beat 2 says 33 words \(max 28 per beat, or its card stays up over 14 s\): split it into two beats with two different cards/);
  d.beats[1].say = "VoiceStudio is a whole voice studio on your laptop: clone a voice, design a new one, dub a video.";
  assert.equal(checkDraft(d, { facts, root: repo, topic: {} }).checks.find((c) => c.id === "E10")!.pass, true);
});

test("E11: chatbot phrases ('let's dive in', 'game-changer', 'first up'…) are sent back before the voice is made", () => {
  const d = sample();
  assert.equal(checkDraft(d, { facts, root: repo }).checks.find((c) => c.id === "E11")!.pass, true, "the sample sounds like a person");
  d.beats[0].say = "In today's video, let's dive in to a real game-changer for your API keys.";
  d.beats[2].card = { kind: "pick", name: "First up", does: "a seamless way to hide keys", icon: "lock" };
  const e11 = checkDraft(d, { facts, root: repo }).checks.find((c) => c.id === "E11")!;
  assert.equal(e11.pass, false);
  assert.match(e11.details.join(" | "), /beat 1: "let's dive in".*beat 1: "in today's…".*beat 1: "game-changer".*beat 3: "seamless".*beat 3: "first up \/ next up"/);
  // ordinary words that only look similar are fine
  d.beats[0].say = "You asked Claude for one button. It rewrote your whole app, and now the key is in the browser.";
  d.beats[2] = sample().beats[2];
  assert.equal(checkDraft(d, { facts, root: repo }).checks.find((c) => c.id === "E11")!.pass, true);
});

// ---------------------------------------------------------------- Phase 2: "then" (stamp / chips)

test("then: a stamp or 1–3 chips, short; checked like card text (E2 placement, E3 numbers, E11 chatbot)", () => {
  assert.deepEqual(failing(sample()), [], "the sample uses a stamp and chips");
  const long = sample(); long.beats[3].then = { stamp: "THIS IS FAR TOO LONG" };
  assert.equal(failing(long)[0].id, "E1");
  const both = sample(); both.beats[3].then = { stamp: "OK", chips: ["x"] };
  assert.equal(failing(both)[0].id, "E1", "one or the other, not both");
  const hook = sample(); hook.beats[0].then = { stamp: "WAIT" };
  assert.match(failing(hook).find((c) => c.id === "E2")!.details.join(), /no "then" on a hook/);
  const num = sample(); num.beats[5].then = { chips: ["saves 4000 dollars"] };
  assert.match(failing(num).find((c) => c.id === "E3")!.details.join(), /chip: number "4000"/);
  const bot = sample(); bot.beats[3].then = { stamp: "GAME-CHANGER" };
  const det = failing(bot).map((c) => c.details.join()).join();
  assert.match(det, /game-changer/);
});

test("thenTimes: the stamp lands on the second sentence, chips on their words, never before the card lands", async () => {
  const { thenTimes } = await import("../src/remotion/explainer/timing.ts");
  const words = "Now they use your account. Every request goes on your bill.".split(" ");
  const W = words.map((w, i) => ({ w, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const beat = { say: words.join(" "), card: { kind: "concept", icon: "money", word: "BILL", tone: "bad" }, kobi: "auto", keys: ["bill"], t0: 0, t1: 5, w0: 0, w1: words.length - 1 } as never;
  const [stamp] = thenTimes({ ...(beat as object), then: { stamp: "ON YOUR BILL" } } as never, W as never);
  assert.ok(Math.abs(stamp - (5 * 0.4 - 0.05)) < 1e-9, `stamp at "Every" (got ${stamp})`);
  const chips = thenTimes({ ...(beat as object), then: { chips: ["every request", "your bill"] } } as never, W as never);
  assert.equal(chips[0], stamp);
  assert.ok(Math.abs(chips[1] - (10 * 0.4 - 0.05)) < 1e-9, `second chip when "bill." is said (got ${chips[1]})`);
  const one = "Your server holds the key and the browser never sees it at all".split(" ").map((w, i) => ({ w, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const t1 = thenTimes({ say: "", card: { kind: "concept" }, keys: [], t0: 0, t1: 4, w0: 0, w1: one.length - 1, then: { stamp: "SERVER ONLY" } } as never, one as never);
  assert.equal(t1[0], 2, "one sentence, no key: halfway");
  const early = thenTimes({ say: "", card: { kind: "concept" }, keys: [], t0: 0, t1: 4, w0: 0, w1: 2, then: { stamp: "X" } } as never,
    [{ w: "Yes.", start: 0, end: 0.2 }, { w: "Really", start: 0.25, end: 0.5 }, { w: "true", start: 0.5, end: 0.7 }] as never);
  assert.equal(early[0], 0.8, "never before the card has landed");
});

test("list items land in order on their own words (Adonis 3 Dec: 'saying the second one, the third one showed')", async () => {
  const { itemCues } = await import("../src/remotion/explainer/timing.ts");
  const say = "First, search Maps for your business. Then pick the listing that matches your business. Finally, claim it.";
  const W = say.split(" ").map((w, i) => ({ w, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const b = { t0: 0, t1: W.length * 0.4, w0: 0, w1: W.length - 1 };
  const at = (w: string) => W.findIndex((x) => x.w.toLowerCase().startsWith(w)) * 0.4 - 0.12;
  const items = ["Search your business", "Pick your listing", "Claim your business"];
  const cues = itemCues(items, b, W, true) as number[];
  // before the fix item 3 matched "business" in item 2's sentence and showed while Kobi was still on item 2
  assert.ok(Math.abs(cues[2] - at("claim")) < 1e-9, `item 3 on "claim" (got ${cues[2]})`);
  assert.ok(Math.abs(cues[1] - at("pick")) < 1e-9);
  // item 2 said in other words: lands between items 1 and 3, never after item 3
  const other = itemCues(["Search your business", "Choose the right one", "Claim your business"], b, W, true) as number[];
  assert.ok(other[0] < other[1] && other[1] < other[2], `in order: ${other.join(", ")}`);
  assert.ok(Math.abs(other[2] - at("claim")) < 1e-9);
  // nothing said word for word: the card keeps its own even timing
  assert.equal(itemCues(["Alpha", "Beta"], b, W, true), undefined);
});

test("E2 (3 Dec): what Kobi counts must match the card; a long command continues on an indented line, not a second '$ '", async () => {
  const d = sample();
  d.beats[2].say = "You only need to do two things to find it. Open your site, inspect it, and search for your key."; d.beats[2].keys = ["two"];
  const det = failing(d).find((c) => c.id === "E2")!.details.join("\n");
  assert.match(det, /beat 3: Kobi says "two things" but the steps card shows 4/);
  const ok = sample(); ok.beats[2].card.items = ok.beats[2].card.items.slice(0, 2); ok.beats[2].say = d.beats[2].say; ok.beats[2].keys = ["two"];
  assert.equal(failing(ok).find((c) => c.id === "E2"), undefined, "two things, two items");
  const t = sample(); t.beats[6].card = { kind: "terminal", lines: ["$ revoke all on public.reports", "$ from anon, authenticated;"] };
  assert.match(failing(t).find((c) => c.id === "E2")!.details.join(), /terminal line 2 "\$ from anon, authenticated;" is the rest of the command above/);
  const cont = sample(); cont.beats[6].card = { kind: "terminal", lines: ["$ revoke all on public.reports", "  from anon, authenticated;", "REVOKE"] };
  assert.equal(failing(cont).find((c) => c.id === "E2"), undefined);
  const { extractCommands } = await import("../src/harness/factcheck.ts");
  assert.deepEqual(extractCommands(cont), ["revoke all on public.reports from anon, authenticated;"], "the lab and fact-check read it as one command");
});

test("Phase 5 chapter wipes: from the 2nd chapter on, never the CTA; the last chapter is the one accent flash", async () => {
  const { chapterWipes, wipeX, WIPE_IN, WIPE_HOLD, WIPE_OUT } = await import("../src/remotion/explainer/timing.ts");
  const beat = (t0: number, kind: string, chapter?: string) => ({ t0, t1: t0 + 5, w0: 0, w1: 0, say: "x", keys: [], kobi: "auto", card: { kind }, ...(chapter ? { chapter } : {}) });
  // vid_0052's shape: THE PROBLEM (right after the hook: the push, no wipe), THE FIX = payoff
  const two = [beat(0, "hook"), beat(7, "concept", "THE PROBLEM"), beat(15.6, "compare", "THE FIX"), beat(22, "chat"), beat(38, "cta", "YOUR TURN")];
  assert.deepEqual(chapterWipes(two as never), [{ at: 15.6, label: "THE FIX", payoff: true }]);
  // a list: every pick a chapter → ink wipes, the last pick is the payoff
  const list = [beat(0, "hook"), beat(5, "pick", "ANIMATION"), beat(10, "pick", "TYPOGRAPHY"), beat(15, "pick", "LAYOUTS"), beat(20, "cta")];
  assert.deepEqual(chapterWipes(list as never).map((w) => [w.label, w.payoff]), [["TYPOGRAPHY", false], ["LAYOUTS", true]]);
  // one chapter or none: no wipe (no accent flash on a video without a payoff section)
  assert.deepEqual(chapterWipes([beat(0, "hook"), beat(5, "concept", "THE IDEA"), beat(9, "cta")] as never), []);
  assert.deepEqual(chapterWipes([beat(0, "hook"), beat(5, "concept"), beat(9, "cta")] as never), []);
  // motion: off screen outside its window, covering at the chapter start, ~0.3 s in all, out faster than in
  const w = { at: 10, label: "X", payoff: false };
  assert.equal(wipeX(w, 10 - WIPE_IN - 0.01), null);
  assert.equal(wipeX(w, 10), 0);
  assert.equal(wipeX(w, 10 + WIPE_HOLD + WIPE_OUT + 0.01), null);
  assert.ok(WIPE_OUT < WIPE_IN && Math.abs(WIPE_IN + WIPE_HOLD + WIPE_OUT - 0.32) < 1e-9);
  assert.ok(wipeX(w, 10 - WIPE_IN / 2)! > 0 && wipeX(w, 10 + WIPE_HOLD + WIPE_OUT / 2)! < 0, "in from the right, out to the left");
});

test("outro clips are made from the current outro (else run `npx tsx src/harness/cli.ts outro-clips`)", async () => {
  const { outroFingerprint, OUTRO_CLIPS_JSON } = await import("../src/harness/outro-clips.ts");
  const { WARDROBE } = await import("../src/brand.ts");
  const { existsSync } = await import("node:fs");
  const j = JSON.parse(readFileSync(OUTRO_CLIPS_JSON, "utf8")) as { fingerprint: string };
  assert.equal(j.fingerprint, outroFingerprint("."), "the outro, Kobi's drawing, the brand or the outro voice changed: run `npx tsx src/harness/cli.ts outro-clips` and commit public/_fx/outro-*.mp4");
  for (const o of Object.keys(WARDROBE)) assert.ok(existsSync(`public/_fx/outro-${o}.mp4`), `public/_fx/outro-${o}.mp4 missing`);
});

test("Phase 4 acting: gestures come from the video's shape, never the same one twice in a row; the writer still wins", async () => {
  const { pickActs } = await import("../src/remotion/explainer/timing.ts");
  const beat = (t0: number, kind: string, chapter?: string, kobi = "auto") => ({ t0, t1: t0 + 5, w0: 0, w1: 0, say: "x", keys: [], kobi, card: { kind }, ...(chapter ? { chapter } : {}) });
  // vid_0052's shape: the compare is the payoff → oh no, then thumbs up; the next beat doesn't thumbs-up again
  const v52 = [beat(0, "hook"), beat(7, "concept", "THE PROBLEM"), beat(15.6, "compare", "THE FIX"), beat(22, "verdict"), beat(30, "chat"), beat(38, "cta", "YOUR TURN")];
  assert.deepEqual(pickActs(v52 as never), ["wave", "point", "ohNoThenFix", "point", "point", "point"]);
  // the payoff chapter on a plain card → thumbs up; a list's picks alternate thumbs up / point
  const fix = [beat(0, "hook"), beat(5, "concept", "THE LEAK"), beat(10, "code", "WHY"), beat(15, "terminal", "THE FIX"), beat(20, "cta")];
  assert.deepEqual(pickActs(fix as never), ["wave", "point", "point", "thumbsUp", "point"]);
  const list = [beat(0, "hook"), beat(5, "pick", "A"), beat(10, "pick", "B"), beat(15, "pick", "C"), beat(20, "stat"), beat(25, "stat")];
  assert.deepEqual(pickActs(list as never), ["wave", "thumbsUp", "point", "thumbsUp", "shocked", "point"]);
  // the writer's choice is kept, even twice in a row
  const own = [beat(0, "hook"), beat(5, "concept", undefined, "shrug"), beat(10, "code", undefined, "shrug"), beat(15, "flow", undefined, "handsOnHead")];
  assert.deepEqual(pickActs(own as never), ["wave", "shrug", "shrug", "handsOnHead"]);
});

test("Phase 4 timing: a gesture hits just before the loudest word near the start of the beat", async () => {
  const { hitTime, GESTURE_LEAD } = await import("../src/remotion/explainer/timing.ts");
  const W = [{ w: "so", start: 10, end: 10.2 }, { w: "this", start: 10.2, end: 10.5 }, { w: "LEAKS", start: 10.5, end: 10.9 }, { w: "your", start: 10.9, end: 11.1 }, { w: "key", start: 11.1, end: 11.4 }, { w: "everywhere", start: 13, end: 13.6 }];
  const env = Array.from({ length: 30 * 15 }, (_, f) => (f >= 316 && f <= 327 ? 0.9 : f >= 390 ? 1 : 0.3)); // "LEAKS" loud; a louder word later, outside the window
  const b = { t0: 10, t1: 16, w0: 0, w1: 5 } as never;
  assert.ok(Math.abs(hitTime(b, W, env, 30, 10) - (10.5 - GESTURE_LEAD)) < 1e-9);
  // never before he has arrived at his spot; short and filler words ("so", "your") don't count
  assert.equal(hitTime(b, W, env, 30, 10.55), 11.1 - GESTURE_LEAD);
  // all equally quiet → the first real word ("this" is filler)
  assert.ok(Math.abs(hitTime(b, W, env.map(() => 0), 30, 10) - (10.5 - GESTURE_LEAD)) < 1e-9);
});

test("Phase 4 poses: every pose draws, and the new ones exist", async () => {
  const { POSE_NAMES, useMascotSvg } = await import("../src/remotion/mascot/Mascot.tsx");
  for (const n of ["shrug", "handsOnHead", "thumbsUp", "thumbsUpL"]) assert.ok(POSE_NAMES.includes(n as never), n);
  for (const n of POSE_NAMES) {
    const { svg } = useMascotSvg({ frame: 30, fps: 30, poses: [[0, "neutral"], [0.1, n]], looks: [[0, [0, 0]]], mouthCues: [], env: [], place: { left: 0, top: 0, width: 320 } });
    assert.ok(svg.startsWith("<svg") && !/NaN|undefined/.test(svg), n);
  }
});

test("Phase 3 counter: code counts the marked beats (or a list's picks), ticks when Kobi names the item, gone at the CTA", async () => {
  const { counterTicks } = await import("../src/remotion/explainer/timing.ts");
  const W = [{ w: "first,", start: 5.1, end: 5.4 }, { w: "secrets", start: 5.6, end: 6 }, { w: "then", start: 10.1, end: 10.3 }, { w: "logs", start: 10.9, end: 11.2 }, { w: "and", start: 15.1, end: 15.3 }];
  const beat = (t0: number, kind: string, w0: number, w1: number, extra = {}) => ({ t0, t1: t0 + 5, w0, w1, say: "x", keys: [], kobi: "auto", card: { kind }, ...extra });
  const beats = [beat(0, "hook", 0, -1), beat(5, "code", 0, 1, { count: true, keys: ["secrets"] }), beat(10, "terminal", 2, 3, { count: true, keys: ["logs"] }),
    beat(15, "concept", 4, 4, { count: true }), beat(20, "cta", 5, 4)];
  const up = counterTicks(beats as never, { label: "MISTAKES", mode: "up" }, W)!;
  assert.deepEqual(up, { label: "MISTAKES", until: 20, ticks: [{ at: 5.6, value: "1" }, { at: 10.9, value: "2" }, { at: 15.35, value: "3" }] });
  assert.deepEqual(counterTicks(beats as never, { label: "TIPS LEFT", mode: "left" }, W)!.ticks.map((x) => x.value), ["2", "1", "LAST ONE"]);
  // no counter: nothing counts unless it's a list (pick cards → "LEFT")
  assert.equal(counterTicks(beats as never, undefined, W), null);
  const list = [beat(0, "hook", 0, -1), beat(5, "pick", 0, 1), beat(10, "pick", 2, 3), beat(15, "pick", 4, 4), beat(20, "cta", 5, 4)];
  assert.deepEqual(counterTicks(list as never, undefined, W)!.ticks.map((x) => x.value), ["2", "1", "LAST ONE"]);
  // one counted beat isn't a count
  assert.equal(counterTicks([beat(0, "hook", 0, -1), beat(5, "pick", 0, 1), beat(10, "cta", 2, 1)] as never, undefined, W), null);
  // a key said late in the beat: the tick still comes by 1.5 s in
  const late = [beat(0, "hook", 0, -1), beat(5, "code", 0, 1, { count: true }), beat(10, "code", 2, 4, { count: true, keys: ["and"] })];
  assert.deepEqual(counterTicks(late as never, { label: "X", mode: "up" }, [...W.slice(0, 4), { w: "and", start: 13.9, end: 14 }])!.ticks.map((x) => x.at), [5.35, 11.5]);
});

test("E12: the counter's numbers come from code; at least 2 counted beats, never hook/CTA, no digits, none on lists", () => {
  const e12 = (d: unknown, topic?: object) => checkDraft(d, { facts, root: repo, topic: topic as never }).checks.find((c) => c.id === "E12")!;
  const d = sample();
  assert.equal(e12(d).pass, true, "no counter, nothing marked: fine");
  d.counter = { label: "MISTAKES", mode: "up" }; d.beats[1].count = true; d.beats[2].count = true;
  assert.equal(e12(d).pass, true);
  d.counter.label = "3 MISTAKES";
  assert.match(e12(d).details.join(), /number in it/);
  d.counter.label = "MISTAKES"; delete d.beats[2].count;
  assert.match(e12(d).details.join(), /counts 1 beat/);
  d.beats[0].count = true;
  assert.match(e12(d).details.join(), /beat 1 is the hook/);
  const m = sample(); m.beats[1].count = true;
  assert.match(e12(m).details.join(), /no "counter"/);
  const l = sample(); l.counter = { label: "TOOLS", mode: "up" }; l.beats[1].count = true; l.beats[2].count = true;
  assert.match(e12(l, { format: "list" }).details.join(), /list videos get their counter/);
});

test("Phase 2c objects: the browser / pr / settings sample passes every draft check", () => {
  const d = JSON.parse(readFileSync(`${repo}fixtures/explainer/objects.draft.json`, "utf8"));
  assert.deepEqual(failing(d), []);
  assert.deepEqual(d.beats.slice(1, 4).map((b: { card: { kind: string } }) => b.card.kind), ["browser", "pr", "settings"]);
});

test("E13: a browser card shows a placeholder site or one the sources name, never a made-up real address", () => {
  const d = JSON.parse(readFileSync(`${repo}fixtures/explainer/objects.draft.json`, "utf8"));
  const e13 = (url: string, topic?: object) => { d.beats[1].card.url = url; return checkDraft(d, { facts, root: repo, topic: topic as never }).checks.find((c) => c.id === "E13")!; };
  for (const ok of ["yoursite.com/.well-known/security.txt", "localhost:3000/admin", "app.yourapp.com/settings", "example.com"]) assert.equal(e13(ok).pass, true, ok);
  assert.match(e13("stripe-dashboard.io/keys").details.join(), /isn't a placeholder/);
  // a site the sources name is fine; a lookalike isn't
  const topic = { source: { url: "https://securitytxt.org", text: "Put the file at https://www.rfc-editor.org/rfc/rfc9116 ..." } };
  assert.equal(e13("securitytxt.org", topic).pass, true);
  assert.equal(e13("rfc-editor.org/rfc/rfc9116", topic).pass, true);
  assert.equal(e13("editor.org", topic).pass, false);
  assert.equal(e13("notsecuritytxt.org", topic).pass, false);
});

test("Phase 2c objects: schema limits, row/line numbers point at something, card text is checked like any other", () => {
  const d = JSON.parse(readFileSync(`${repo}fixtures/explainer/objects.draft.json`, "utf8"));
  d.beats[1].card.url = "https://yoursite.com";
  assert.match(failing(d)[0].details.join(), /url: host\/path without https/);
  const h = JSON.parse(readFileSync(`${repo}fixtures/explainer/objects.draft.json`, "utf8"));
  h.beats[1].card.highlight = 4; h.beats[1].card.lines = ["a page", "one line"]; h.beats[3].card.flip = 3;
  const e2 = failing(h).find((c) => c.id === "E2")!.details.join();
  assert.match(e2, /highlight 4 but the page has 2 lines/);
  assert.match(e2, /flip 3 but there are 2 rows/);
  // a settings hint is a claim: numbers in it must be allowed (E3); diff lines are code, so versions/ports are fine
  const n = JSON.parse(readFileSync(`${repo}fixtures/explainer/objects.draft.json`, "utf8"));
  n.beats[3].card.rows[0].hint = "Blocks 93% of abuse"; n.beats[2].card.diff[1].text = "listen(8080)";
  assert.deepEqual(failing(n).map((c) => c.id), ["E3"]);
});

test("Phase 2c timing: a merged PR flips after its last diff line; a settings row flips on its words", async () => {
  const { prMergeAt, settingsFlipAt, urlDoneAt } = await import("../src/remotion/explainer/timing.ts");
  assert.equal(prMergeAt({ status: "open", diff: [1] }, 6), undefined);
  assert.equal(prMergeAt({ status: "merged", diff: [1, 2] }, 8, [1, 2.5]), 4.4); // max(2.5 + 0.7, 8 × 0.55)
  assert.equal(prMergeAt({ status: "merged", diff: [1, 2] }, 6, [1, 5.8]), 5.4, "never in the last 0.6 s");
  assert.equal(settingsFlipAt({}, 6), undefined);
  assert.equal(settingsFlipAt({ flip: 2 }, 8, [0.3, 3.1]), 3.1);
  assert.equal(settingsFlipAt({ flip: 1 }, 8, [0.1]), 0.7, "not before the card has landed");
  assert.ok(urlDoneAt({ url: "yoursite.com/a" }) < 1, "a short url types in well under a second");
});

test("the card highlighter is one unbroken line (9 Dec: a stroke dash on a stretched line came out in pieces)", () => {
  const src = readFileSync(`${repo}src/remotion/explainer/cards.tsx`, "utf8");
  const marked = src.slice(src.indexOf("const Marked"), src.indexOf("export const CardView"));
  assert.ok(marked.includes("clipPath"), "the underline is uncovered by a clip");
  assert.ok(!/(pathLength|strokeDash\w*)=\{/.test(marked), "no dash-based drawing: Chrome breaks it on non-scaling strokes");
});

test("22 Dec cards: hook show, demo and meter pass the checks; what they show is held to the same rules", () => {
  const facts = parseFacts("## Allowed numbers\n- (none yet)\n"), d = JSON.parse(readFileSync(`${repo}fixtures/explainer/show.draft.json`, "utf8"));
  const run = (x: unknown) => checkDraft(x, { facts, root: repo });
  assert.deepEqual(run(d).checks.filter((c) => !c.pass), []);
  const edit = (f: (x: any) => void) => { const x = structuredClone(d); f(x); return run(x).checks.filter((c) => !c.pass).map((c) => c.id); };
  assert.deepEqual(edit((x) => { x.beats[0].card.show.messages[1].text = "Done! 90% cleaner."; }), ["E3"], "a number in the hook's chat is a claim");
  assert.deepEqual(edit((x) => { x.beats[0].card.show = { kind: "browser", url: "realbank.com/login", title: "Bank", lines: ["Log in"] }; }), ["E13"]);
  assert.deepEqual(edit((x) => { x.beats[0].card.show = { kind: "code", file: "a.js", lines: ["x"], highlight: 3 }; }), ["E2"]);
  assert.deepEqual(edit((x) => { x.beats[3].card.rows[0].label = "Costs 40 more"; }), ["E3"]);
  assert.deepEqual(edit((x) => { x.beats[1].card.what = "hologram"; }), ["E1"], "only the demos code can draw");
  assert.deepEqual(edit((x) => { x.beats[3].card.rows[0].to = "80%"; }), ["E1"], "levels are words, never numbers");
});

test("\"#1\" is a boast, \"#1b1d1f\" is a colour", () => {
  const facts = parseFacts("## Allowed numbers\n- (none yet)\n"), d = JSON.parse(readFileSync(`${repo}fixtures/explainer/show.draft.json`, "utf8"));
  const e3 = (line: string) => { const x = structuredClone(d); x.beats[4].card.lines[1] = line; return checkDraft(x, { facts, root: repo }).checks.find((c) => c.id === "E3")!.pass; };
  assert.equal(e3("  color: #1b1d1f;"), true);
  assert.equal(e3("// the #1 tool"), false);
});

test("a demo card leaves time to read both the broken and the fixed screen", () => {
  assert.equal(demoFlipAt(6, 3), 3);
  assert.equal(demoFlipAt(6, 0.4), 6 * 0.45, "a key said at the start would fix it before anyone saw it broken");
  assert.ok(demoFlipAt(5, 4.9) <= 3.6);
});

test("a highlight written as a phrase is split into its words when it's said that way, and still fails when it isn't", () => {
  const d = sample() as { beats: { say: string; keys?: string[] }[] };
  const words = d.beats[1].say.split(/\s+/).slice(0, 2);
  d.beats[1].keys = [words.join(" ")];
  const r = checkDraft(d, { facts, root: repo });
  assert.deepEqual(r.checks.filter((c) => !c.pass), []);
  assert.deepEqual(r.draft!.beats[1].keys, words);
  d.beats[1].keys = ["purple elephants"];
  assert.match(failing(d)[0].details.join(), /key "purple elephants" is not a word/);
});

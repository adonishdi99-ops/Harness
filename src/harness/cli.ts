/**
 * cli.ts — entry points used by the GitHub Actions workflows (and locally).
 *
 *   npx tsx src/harness/cli.ts produce [--no-render] [--fake-llm fixtures/fake-llm.json]
 *   npx tsx src/harness/cli.ts review --run vid_0003 --decision redo --reason "hook overpromises"
 *   npx tsx src/harness/cli.ts voice --text-file fixtures/voice/script.txt --out runs/voice-test [--render]
 *   npx tsx src/harness/cli.ts takes --file fixtures/voice/takes.txt --out runs/takes
 *   npx tsx src/harness/cli.ts explainer --draft fixtures/explainer/api-key.draft.json --out runs/explainer [--render] [--preview]
 *     (Kobi explainer: checks E1–E5 → one voice request → beat timing → E6 → render; --preview = silent fake voice, layout only)
 *   npx tsx src/harness/cli.ts kobi [--topic id] [--no-render] [--preview]   (one automatic Kobi Explains video, for review)
 *   npx tsx src/harness/cli.ts kobi-edit --run vid_0002 --note "..." [--voice-dir dir]   (your edit → new version)
 *   npx tsx src/harness/cli.ts outro --wav <chosen take.wav> --text "Kobi here." [--provider gemini]
 *     (installs the signature outro line used at the end of every video)
 *     (several ways of saying a line with the real voice, in one labelled video to pick by ear)
 *     (voiceover + word timings + lip-sync; --render also renders the MascotTest scene with it)
 *
 * Exit: 0 ok (including "nothing to do"), 1 the run failed, 2 bad usage.
 */
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { produce, review } from "./pipeline.ts";
import { fakeFetch } from "./fake.ts";
import { makeVoice, readWav, rhubarb } from "./voice.ts";
import { makeTakes, parseTakes } from "./takes.ts";
import { renderScene } from "./render.ts";
import type { HarnessConfig } from "./llm.ts";
import { checkDraft } from "./explainer.ts";
import { buildExplainer, makeKobiVideo } from "./kobi.ts";
import { parseFacts } from "../validate_scene.ts";
import type { Topic } from "./topics.ts";

const args = process.argv.slice(2);
const flag = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = resolve(flag("--root") ?? ".");

async function main(): Promise<number> {
  switch (args[0]) {
    case "produce": {
      const fake = flag("--fake-llm");
      const r = await produce({
        root,
        render: !args.includes("--no-render"),
        chrome: process.env.CHROME || undefined,
        ...(fake
          ? { fetchImpl: fakeFetch(JSON.parse(readFileSync(fake, "utf8"))), env: { OPENROUTER_API_KEY: "fake", GROQ_API_KEY: "fake", GEMINI_API_KEY: "fake" } }
          : {}),
      });
      if (!r) return 0;
      console.log(JSON.stringify({ id: r.id, status: r.status, failure: r.failure, llmCalls: r.llmCalls }, null, 2));
      return r.status === "awaiting-review" ? 0 : 1;
    }
    case "review": {
      const runId = flag("--run");
      const decision = flag("--decision") as "post" | "redo" | "kill" | undefined;
      if (!runId || !decision || !["post", "redo", "kill"].includes(decision)) {
        console.error('usage: review --run vid_0001 --decision post|redo|kill [--reason "..."]');
        return 2;
      }
      const r = review({ root, runId, decision, reason: flag("--reason") ?? "" });
      console.log(`${r.id} → ${r.status}`);
      return 0;
    }
    case "voice": {
      const textFile = flag("--text-file"), out = flag("--out") ?? "runs/voice-test";
      if (!textFile) { console.error("usage: voice --text-file <script.txt> [--out runs/voice-test] [--render]"); return 2; }
      const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
      const v = await makeVoice({ root, text: readFileSync(join(root, textFile), "utf8"), outDir: out, cfg: cfg.voice });
      console.log(JSON.stringify({ provider: v.provider, voice: v.voice, fallbackReason: v.fallbackReason, duration: v.duration,
        transcriptMatch: v.transcriptMatch, transcript: v.transcript, checks: v.checks }, null, 2));
      let ok = v.checks.every((c) => c.pass);
      if (args.includes("--render")) {
        // Remotion reads audio from public/, so the voice is copied there for the render.
        mkdirSync(join(root, "public/_voice"), { recursive: true });
        copyFileSync(join(root, out, "voice.wav"), join(root, "public/_voice/run.wav"));
        const outro = JSON.parse(readFileSync(join(root, "assets/voice/outro.json"), "utf8"));
        writeFileSync(join(root, out, "props.json"), JSON.stringify({ voice: v, audio: "_voice/run.wav", outro }));
        const r = await renderScene({ root, scenePath: join(out, "props.json"), outDir: out, minSeconds: 0, maxSeconds: 600,
          chrome: process.env.CHROME || undefined, composition: "MascotTest" });
        console.log(JSON.stringify(r.check, null, 2));
        ok = ok && r.check.pass;
      }
      return ok ? 0 : 1;
    }
    case "takes": {
      const file = flag("--file"), out = flag("--out") ?? "runs/takes";
      if (!file) { console.error("usage: takes --file <takes.txt> [--out runs/takes]"); return 2; }
      const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
      // --voice NAME reads the takes with another Gemini voice (e.g. Adonis's own promo), not Kobi's Mako.
      const voice = flag("--voice"), vcfg = voice ? { ...cfg.voice, voiceName: voice } : cfg.voice;
      const r = await makeTakes({ root, takes: parseTakes(readFileSync(join(root, file), "utf8")), outDir: out, cfg: vcfg });
      console.log(JSON.stringify(r, null, 2));
      return 0;
    }
    case "explainer": {
      const draftPath = flag("--draft"), out = flag("--out") ?? "runs/explainer", preview = args.includes("--preview");
      if (!draftPath) { console.error("usage: explainer --draft <draft.json> [--topic <evergreen id>] [--out runs/explainer] [--render] [--preview]"); return 2; }
      let facts = parseFacts(readFileSync(join(root, "knowledge/facts.md"), "utf8"));
      // --topic: check the draft against that topic's real sources (pick cards need them: E7), like a run does
      let topic: import("./topics.ts").Topic | undefined;
      const topicId = flag("--topic");
      if (topicId) {
        const { Topics } = await import("./topics.ts"), { factsFor } = await import("./kobi.ts"), T = new Topics(root);
        const ever = T.evergreen().find((t) => t.id === topicId);
        if (!ever) { console.error(`no topic "${topicId}" in knowledge/topics/evergreen.md`); return 2; }
        topic = await T.load(ever);
        facts = factsFor(facts, topic);
      }
      // 1. word-only checks first, so a bad draft never spends a voice request
      const pre = checkDraft(JSON.parse(readFileSync(join(root, draftPath), "utf8")), { facts, root, topic });
      console.log(JSON.stringify(pre.checks));
      if (!pre.draft || pre.checks.some((c) => !c.pass)) return 1;
      const built = await buildExplainer({ root, draft: pre.draft, out, preview, render: args.includes("--render"), look: flag("--look"),
        id: flag("--id") ?? `exp_${draftPath.replace(/\W+/g, "_")}` });
      const v = built.voice;
      console.log(JSON.stringify({ provider: v.provider, voice: v.voice, fallbackReason: v.fallbackReason, duration: v.duration, transcriptMatch: v.transcriptMatch }));
      console.log(JSON.stringify({ checks: built.checks, warnings: built.warnings }, null, 2));
      return built.pass ? 0 : 1;
    }
    case "kobi-due": {
      // scheduled wake-up: make a video now? (writes due=true|false for the workflow; manual runs skip this)
      const { scheduleDue } = await import("./kobi.ts");
      const d = scheduleDue(root);
      console.log(`kobi-due: ${d.due} (${d.why})`);
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${d.due}\n`);
      return 0;
    }
    case "kobi": {
      // one fully automatic Kobi Explains video: topic → worker → checks → judge → voice → render → review
      // --topic <id>: remake that evergreen topic (WhatsApp "redo" on a failed video) instead of the next one
      // --remake <vid_N>: a failed Part 2 of a two-parter → make only that part again, continuing the live Part 1
      const remake = flag("--remake");
      const r = remake
        ? await (await import("./kobi.ts")).remakeKobiPart({ root, runId: remake, render: !args.includes("--no-render"), preview: args.includes("--preview") })
        : await makeKobiVideo({ root, render: !args.includes("--no-render"), preview: args.includes("--preview"), topicId: flag("--topic") || undefined, nextOnFail: true });
      if (!r) return 0;
      console.log(JSON.stringify({ id: r.id, status: r.status, topic: r.topic, worker: r.worker && { provider: r.worker.provider, model: r.worker.model, drafts: r.worker.attempts.length },
        judge: r.judge, voice: r.voice, failure: r.failure }, null, 2));
      return r.status === "awaiting-review" ? 0 : 1;
    }
    case "kobi-edit": {
      // your plain-words edit on a reviewed video → revised version (voice reused if the words didn't change)
      const runId = flag("--run"), note = flag("--note") ?? process.env.EDIT_NOTE;
      if (!runId || !note) { console.error('usage: kobi-edit --run vid_0002 --note "what to change" [--voice-dir dir] [--no-render] [--preview]'); return 2; }
      const { editKobiVideo } = await import("./kobi.ts");
      const r = await editKobiVideo({ root, runId, note, voiceDir: flag("--voice-dir"), render: !args.includes("--no-render"), preview: args.includes("--preview") });
      console.log(JSON.stringify({ id: r.id, status: r.status, editOf: r.editOf, judge: r.judge, voice: r.voice && { provider: r.voice.provider, duration: r.voice.duration }, failure: r.failure }, null, 2));
      return r.status === "awaiting-review" ? 0 : 1;
    }
    case "kobi-restyle": {
      // same draft + same recording in another look (compare dark vs light), no writer, no new voice
      const runId = flag("--run"), look = flag("--look");
      if (!runId || !look) { console.error("usage: kobi-restyle --run vid_0007 --look paper [--voice-dir dir] [--no-render]"); return 2; }
      const { restyleKobiVideo } = await import("./kobi.ts");
      const r = await restyleKobiVideo({ root, runId, look, voiceDir: flag("--voice-dir"), render: !args.includes("--no-render"), preview: args.includes("--preview") });
      console.log(JSON.stringify({ id: r.id, status: r.status, restyleOf: r.restyleOf, look: r.look, failure: r.failure }, null, 2));
      return r.status === "awaiting-review" ? 0 : 1;
    }
    case "whatsapp": {
      // whatsapp setup → submit any template Meta doesn't have yet, show every template's status, send a test
      //   --status: no test messages; still submits a missing template (idempotent, sends nothing to anyone)
      const { createTemplate, notify, sendHelloWorld, subscribedApps, templateStatus, TEMPLATES } = await import("./whatsapp.ts");
      const cfg = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { whatsapp: import("./whatsapp.ts").WaConfig }).whatsapp;
      const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
      if (!token || !to) { console.error("WHATSAPP_TOKEN and WHATSAPP_TO must be set (GitHub Secrets)"); return 2; }
      console.log("apps receiving this WABA's messages:", await subscribedApps(cfg, token, args.includes("--subscribe")));
      for (const tpl of TEMPLATES) {
        if ((await templateStatus(cfg, token, fetch, tpl)) === "not created") console.log(`${tpl.name}: ${await createTemplate(cfg, token, fetch, tpl)}`);
        console.log(`${tpl.name} status:`, await templateStatus(cfg, token, fetch, tpl));
      }
      if (args.includes("--status")) return 0;
      console.log("hello_world:", JSON.stringify(await sendHelloWorld(cfg, { token, to }).catch((e: Error) => e.message)).slice(0, 300));
      console.log("test message:", await notify(cfg, { token, to }, ["WhatsApp is connected", "This is a test from the Harness setup workflow.", "https://github.com/adonishdi99-ops/Harness/actions"]));
      return 0;
    }
    case "topics": {
      // topics --check: load every evergreen topic the way a real run does (every URL, sections, GitHub repo
      // checks), so a dead, thin or archived source is caught before a run skips it
      const { Topics } = await import("./topics.ts");
      const topics = new Topics(root);
      let bad = 0;
      console.log(`pillar rotation (next first): ${topics.pillarOrder().join(" → ")}`);
      // --show=<id>: also print what that topic's sources give the writer (to see if a page has what the angle needs)
      const show = args.find((a) => a.startsWith("--show="))?.slice(7);
      for (const t of topics.evergreen()) {
        const label = `${t.id}${t.format === "list" ? " [list]" : ""} (${t.pillar})`;
        if (!t.sourceUrl) { console.log(`NO SOURCE  ${label}`); bad++; continue; }
        try {
          const loaded = await topics.load(t);
          console.log(`ok         ${label}  ${loaded.source!.text.length} chars from ${loaded.sources!.length} page(s)`);
          if (t.id === show) console.log(`\n----- ${t.id}: the source text the writer and fact-check see -----\n${loaded.source!.text}\n-----\n`);
        } catch (e) { console.log(`FAILED     ${label}  ${(e as Error).message}  ${(t.sourceUrls ?? []).join(" ")}`); bad++; }
      }
      return bad ? 1 : 0;
    }
    case "publish": {
      // after "post": queue the approved video on Buffer (TikTok, Instagram, YouTube); never twice
      // --video-dir: where the publish workflow downloaded the runs' artifacts (a two-parter publishes every part, in order)
      const runId = flag("--run"), video = flag("--video"), videoDir = flag("--video-dir");
      if (!runId || (!video && !videoDir)) { console.error("usage: publish --run vid_0009 (--video file.mp4 | --video-dir dir)"); return 2; }
      const { publishPlan } = await import("./series.ts");
      const { execFileSync } = await import("node:child_process");
      const findVideo = (id: string) => video && id === runId ? video
        : execFileSync("find", [videoDir ?? ".", "-path", `*${id}/video.mp4`]).toString().split("\n").filter(Boolean)[0];
      const { publishRun } = await import("./publish.ts");
      const { sendText } = await import("./whatsapp.ts");
      const wa = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { whatsapp?: import("./whatsapp.ts").WaConfig }).whatsapp;
      const tell = async (t: string) => { const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
        if (wa && token && to) console.log("whatsapp:", await sendText(wa, { token, to }, t).then(() => "sent", (e: Error) => `failed: ${e.message.slice(0, 120)}`)); };
      // Buffer's API limit used up: the video + each platform's caption go to him on WhatsApp, for the Buffer app.
      // He just replied "post", so the free-form 24 h window is open. WhatsApp takes videos up to 16 MB; a bigger one
      // goes as its temporary link (kept 3 days, see publish.ts HANDOFF_KEEP_MS).
      const handOff = async (id: string, path: string, state: import("./publish.ts").PublishState) => {
        const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
        if (!wa || !token || !to) { console.log("handoff: WhatsApp not configured"); return; }
        const { handoffMessages } = await import("./publish.ts");
        const { sendVideo } = await import("./whatsapp.ts");
        const rep = JSON.parse(readFileSync(join(root, `runs/${id}/report.json`), "utf8")) as { series?: { part: number } };
        const draft = JSON.parse(readFileSync(join(root, `runs/${id}/draft.json`), "utf8"));
        const tz = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { publish?: { audienceTimezone?: string } }).publish?.audienceTimezone;
        const m = handoffMessages(id, draft, state, tz, rep.series ? ` (Part ${rep.series.part})` : "");
        const bytes = readFileSync(path);
        const result = bytes.length <= 15.5 * 1024 * 1024
          ? await sendVideo(wa, { token, to }, { bytes, name: `${id}.mp4` }, m.videoCaption).then(() => "video sent", (e: Error) => `video failed: ${e.message.slice(0, 120)}`)
          : "too big for WhatsApp";
        console.log("handoff:", result);
        if (result !== "video sent") await tell(`${m.videoCaption}\nVideo (${result}): ${state.blobUrl ?? "no link"}`);
        for (const t of m.texts) await tell(t);
      };
      try {
        const plan = publishPlan(root, runId);
        if ("wait" in plan) { console.log(plan.wait); await tell(plan.wait); return 0; }
        let allOk = true;
        for (const id of plan.runs) {
          const path = findVideo(id);
          if (!path) throw new Error(`no video.mp4 for ${id} (not on the kobi-media release or in an Actions artifact: it may never have been saved)`);
          const r = await publishRun({ root, runId: id, videoPath: path, env: process.env });
          console.log(r.summary); await tell(r.summary);
          if (r.handedOff.length) await handOff(id, path, r.state);
          allOk &&= r.state.posts.every((p) => p.postId || p.status === "handed-off");
        }
        return allOk ? 0 : 1;
      } catch (e) {
        console.error(`publish failed: ${(e as Error).message}`);
        await tell(`Couldn't queue ${runId}: ${(e as Error).message.slice(0, 300)}`);
        return 1;
      }
    }
    case "publish-status": {
      // every 6 h: what Buffer did with queued posts (live links, errors, metrics); deletes temporary videos when done
      const { refreshPublished } = await import("./publish.ts");
      const { notify } = await import("./whatsapp.ts");
      const { idleAlert } = await import("./idle.ts");
      const { listRuns } = await import("./wa-command.ts");
      const { Store } = await import("./store.ts");
      const msgs = await refreshPublished({ root, env: process.env });
      const wa = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { whatsapp?: import("./whatsapp.ts").WaConfig }).whatsapp;
      const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
      console.log(msgs.length ? msgs.join("\n") : "publish-status: nothing new");
      // templates, not plain text: "live"/"failed" news usually comes more than 24 h after his last message, when Meta drops plain text
      if (msgs.length) console.log("whatsapp:", await notify(wa, { token, to }, [msgs[0], msgs.slice(1).join(" · ") || "Checked with Buffer just now", "https://publish.buffer.com"]));
      const store = new Store(root), idle = idleAlert(store, listRuns(store), new Date(), process.env.GITHUB_REPOSITORY);
      if (idle) console.log("idle reminder:", idle[0], "→", await notify(wa, { token, to }, idle));
      return 0;
    }
    case "publish-plan": {
      // which runs "post" on this run publishes (one per line; nothing if it must wait): the publish workflow downloads their videos
      const runId = flag("--run");
      if (!runId) { console.error("usage: publish-plan --run vid_0009"); return 2; }
      const { publishPlan } = await import("./series.ts");
      const plan = publishPlan(root, runId);
      console.log("wait" in plan ? "" : plan.runs.join("\n"));
      return 0;
    }
    case "buffer-check": {
      // after adding the secrets: is the Buffer key valid, which channels are connected, does the Blob store work?
      // Posts nothing. The Blob test uploads a tiny text file and deletes it again.
      const { organizations, channels } = await import("./buffer.ts");
      const { vercelBlob } = await import("./publish.ts");
      let ok = true;
      const key = process.env.BUFFER_API_KEY;
      if (!key) { console.log("Buffer: BUFFER_API_KEY not set"); ok = false; }
      else try {
        const orgs = await organizations({ key });
        console.log(`Buffer: key OK; organizations: ${orgs.map((o) => o.name).join(", ") || "none"}`);
        for (const o of orgs) for (const c of await channels(o.id, { key }))
          console.log(`  ${c.service.padEnd(10)} ${c.name}${c.isDisconnected ? " DISCONNECTED (reconnect it in Buffer)" : ""}${c.isLocked ? " LOCKED" : ""}${c.isQueuePaused ? " queue PAUSED" : ""} · timezone ${c.timezone ?? "?"}`);
      } catch (e) { console.log(`Buffer: ${(e as Error).message}`); ok = false; }
      const tok = process.env.BLOB_READ_WRITE_TOKEN;
      if (!tok) { console.log("Blob: BLOB_READ_WRITE_TOKEN not set"); ok = false; }
      else try {
        const b = await vercelBlob(tok), url = await b.put("kobi/check.txt", Buffer.from("ok"));
        const r = await fetch(url); console.log(`Blob: upload OK, public fetch HTTP ${r.status}`); await b.del(url); console.log("Blob: delete OK");
        if (r.status !== 200) ok = false;
      } catch (e) { console.log(`Blob: ${(e as Error).message}`); ok = false; }
      return ok ? 0 : 1;
    }
    case "llm-check": {
      // Which free models answer right now? One tiny request to EVERY configured model of every provider that has a
      // key (with a system message, like real runs: some models refuse those), then the provider's own model list,
      // so a new or renamed model can be put into config/harness.json without guessing.
      const { LlmClient, baseUrlOf } = await import("./llm.ts");
      const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
      // --models=gemini:gemma-x,nvidia:y also tries models that aren't in the config yet
      const extra = (args.find((a) => a.startsWith("--models="))?.slice(9) ?? "").split(",").map((x) => x.trim().split(":")).filter((x) => x.length >= 2);
      // --hooks=vid_0100: run only the opening round on a script that exists, on the real models (makes and saves nothing)
      const hooksFor = args.find((a) => a.startsWith("--hooks="))?.slice(8).trim();
      if (hooksFor) {
        const { pickHook } = await import("./kobi.ts"), { Store } = await import("./store.ts"), { Topics } = await import("./topics.ts"), store = new Store(root), topics = new Topics(root);
        const rep = store.readJson<{ topic: Topic; worker?: { provider: string } }>(`runs/${hooksFor}/report.json`);
        const brief = topics.evergreen().find((t) => t.id === rep.topic.id), topic = brief ? await topics.load(brief) : rep.topic; // with its source text, like a real run
        const llm = new LlmClient(cfg, process.env);
        const h = await pickHook({ llm, store, topic, draft: store.readJson(`runs/${hooksFor}/draft.json`), facts: parseFacts(store.readText("knowledge/facts.md")), writer: rep.worker?.provider ?? "" });
        console.log(JSON.stringify(h.pick ?? "no pick: the writer's own opening stays", null, 2));
        for (const l of llm.log) console.log(`${l.model}: ${l.status}`);
        return h.pick ? 0 : 1;
      }
      let ok = 0;
      for (const [name, p] of Object.entries(cfg.providers)) {
        if (!process.env[p.keyEnv]) { console.log(`${name.padEnd(11)} no key (${p.keyEnv})`); continue; }
        if (!baseUrlOf(p, process.env)) { console.log(`${name.padEnd(11)} no ${p.baseUrl.match(/\$\{([A-Z0-9_]+)\}/)?.[1]} for its URL`); continue; }
        for (const model of [...p.models, ...extra.filter(([prov]) => prov === name).map(([, ...m]) => m.join(":"))].filter((m, i, all) => all.indexOf(m) === i)) {
          // 60 s per model (a hung model would otherwise eat the whole check)
          const one = new LlmClient({ ...cfg, limits: { ...cfg.limits, requestTimeoutMs: 60_000 }, providers: { [name]: { ...p, models: [model] } }, roles: { worker: [name], judge: [name] } }, process.env);
          try {
            const c = await one.complete({ role: "worker", maxTokens: 400, temperature: 0, messages: [
              { role: "system", content: "You answer with JSON only." }, { role: "user", content: 'Reply with exactly {"ok":true}' }] });
            console.log(`${name.padEnd(11)} OK      ${model}${c.model !== model ? ` (served by ${c.model})` : ""}`);
            ok++;
          } catch (e) {
            console.log(`${name.padEnd(11)} FAILED  ${model}: ${(e as Error).message.replace(/^all providers failed: /, "").slice(0, 220)}`);
            // a reply that isn't JSON (GitHub Models' bare "OK"): show what really came back, to see why
            if (/non-JSON/.test((e as Error).message)) {
              const raw = await fetch(`${baseUrlOf(p, process.env)}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${process.env[p.keyEnv]}`, ...(p.headers ?? {}) },
                body: JSON.stringify({ model, messages: [{ role: "user", content: "Say hi" }], max_tokens: 20 }) }).catch((x: Error) => x);
              if (raw instanceof Error) console.log(`${"".padEnd(11)} raw: ${raw.message}`);
              else console.log(`${"".padEnd(11)} raw: HTTP ${raw.status} ${raw.url} | ${(() => { const h: string[] = []; raw.headers.forEach((v, k) => { if (/content-type|server|x-github|x-ms|location|via/i.test(k)) h.push(`${k}=${v}`); }); return h.join(" "); })()} | ${(await raw.text()).slice(0, 300)}`);
            }
          }
        }
        // what else this key can use (most providers answer GET /models)
        const r = await fetch(`${baseUrlOf(p, process.env)}/models`, { headers: { authorization: `Bearer ${process.env[p.keyEnv]}`, accept: "application/json", ...(p.headers ?? {}) } }).catch(() => null);
        const list = r?.ok ? ((await r.json().catch(() => ({}))) as { data?: { id: string }[] }).data?.map((m) => m.id).sort((a, b) => Number(b.endsWith(":free")) - Number(a.endsWith(":free"))) : undefined; // free ones first (OpenRouter)
        console.log(`${"".padEnd(11)} models this key lists: ${list ? `${list.length}: ${list.join(", ").slice(0, 3000)}` : `none (HTTP ${r?.status ?? "error"})`}`);
      }
      return ok ? 0 : 1;
    }
    case "scout": {
      // topic scout: new topic ideas → WhatsApp (weekly, or sooner when a pillar is low). --force runs it anyway.
      const { Scout } = await import("./scout.ts");
      const { sendText } = await import("./whatsapp.ts");
      const scout = new Scout(root), due = scout.due(new Date());
      if (!args.includes("--force") && !due.due) { console.log(`scout: not due (${due.why})`); return 0; }
      console.log(`scout: running (${args.includes("--force") ? "forced" : due.why})`);
      const r = await scout.run({ env: process.env });
      console.log(`scout: ${r.why}`);
      if (!r.message) return 0;
      console.log(r.message);
      const wa = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { whatsapp?: import("./whatsapp.ts").WaConfig }).whatsapp;
      const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
      // plain text only reaches you inside WhatsApp's 24 h window; the ideas are saved either way ("ideas" shows them)
      if (wa && token && to) console.log("whatsapp:", await sendText(wa, { token, to }, r.message).then(() => "sent", (e: Error) => `failed (send "ideas" to see them): ${e.message.slice(0, 200)}`));
      return 0;
    }
    case "screenshot": {
      // try the WhatsApp screenshot → topic idea flow on a local picture, without saving (Actions → screenshot-test)
      // --media <id>: a picture Adonis sent on WhatsApp (Meta keeps it 30 days), to see why it gave what it gave
      const file = flag("--file"), media = flag("--media");
      if (!file && !media) { console.error("usage: screenshot --file picture.jpg | --media <whatsapp media id> [--note \"…\"]"); return 2; }
      const { screenshotToIdea } = await import("./screenshot.ts");
      const { LlmClient } = await import("./llm.ts");
      const cfg = JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as HarnessConfig;
      const llm = new LlmClient(cfg, process.env);
      let image;
      if (media) {
        const { downloadMedia } = await import("./whatsapp.ts");
        const wa = (cfg as { whatsapp?: import("./whatsapp.ts").WaConfig }).whatsapp;
        if (!wa || !process.env.WHATSAPP_TOKEN) { console.error("needs config whatsapp + WHATSAPP_TOKEN"); return 2; }
        image = await downloadMedia(wa, process.env.WHATSAPP_TOKEN, media);
        console.log(`downloaded ${image.mime}, ${Math.round(image.base64.length * 0.75 / 1024)} KB`);
      } else {
        const mime = /\.png$/i.test(file!) ? "image/png" : /\.webp$/i.test(file!) ? "image/webp" : "image/jpeg";
        image = { mime, base64: readFileSync(file!).toString("base64") };
      }
      const r = await screenshotToIdea({ root, llm, image, text: flag("--note"), save: false });
      console.log(`did: ${r.did}\n\nWhatsApp reply would be:\n${r.reply}\n\nmodel calls: ${llm.log.map((a) => `${a.provider}/${a.model}=${a.status.slice(0, 40)}`).join(" | ")}`);
      return 0;
    }
    case "wa-delivery": {
      // Meta reported an alert as not delivered (relay → wa-delivery workflow): save it so "status" can say so.
      // Values come through env, never the command line.
      const { recordDeliveryFailure } = await import("./wa-delivery.ts");
      const { listRuns } = await import("./wa-command.ts");
      const { Store } = await import("./store.ts");
      const messageId = process.env.WA_STATUS_ID ?? "";
      if (!messageId) { console.error("WA_STATUS_ID is empty"); return 2; }
      const code = Number(process.env.WA_ERROR_CODE) || undefined;
      const store = new Store(root);
      const f = recordDeliveryFailure(store, listRuns(store), { at: new Date().toISOString(), messageId, code, reason: process.env.WA_ERROR_REASON ?? "" });
      console.log("saved:", JSON.stringify(f));
      return 0;
    }
    case "wa-command": {
      // one WhatsApp message from Adonis (via the Vercel relay → whatsapp-command workflow) → act → reply
      // Text comes through env (WA_TEXT), never the command line, so quotes/newlines in his message can't break anything.
      const { handleCommand } = await import("./wa-command.ts");
      const { sendText } = await import("./whatsapp.ts");
      const text = process.env.WA_TEXT ?? "";
      if (!text.trim()) { console.error("WA_TEXT is empty"); return 2; }
      const r = await handleCommand({ root, text, contextId: process.env.WA_CONTEXT_ID || undefined, messageId: process.env.WA_MESSAGE_ID || undefined,
        mediaId: process.env.WA_MEDIA_ID || undefined });
      console.log("did:", r.did);
      if (r.reply) console.log(`reply text:\n${r.reply}`);
      if (r.publish) {
        // the workflow starts the publish job after it has saved the approval (see whatsapp-command.yml)
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `publish=${r.publish}\n`);
        else console.log(`publish requested for ${r.publish}: run Actions → publish (not inside GitHub Actions)`);
      }
      const wa = (JSON.parse(readFileSync(join(root, "config/harness.json"), "utf8")) as { whatsapp?: import("./whatsapp.ts").WaConfig }).whatsapp;
      const token = process.env.WHATSAPP_TOKEN, to = process.env.WHATSAPP_TO;
      if (r.reply && wa && token && to) {
        const sent = await sendText(wa, { token, to }, r.reply).then(() => "sent", (e: Error) => `failed: ${e.message}`);
        console.log("reply:", sent);
      }
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### WhatsApp command\n**Did:** ${r.did}\n\n**Reply:**\n${r.reply ?? "(none)"}\n`);
      return 0;
    }
    case "outro": {
      const wav = flag("--wav"), text = flag("--text") ?? "Kobi here.";
      if (!wav) { console.error('usage: outro --wav <take.wav> [--text "Kobi here."] [--provider gemini]'); return 2; }
      mkdirSync(join(root, "public/_voice"), { recursive: true });
      mkdirSync(join(root, "assets/voice"), { recursive: true });
      copyFileSync(resolve(wav), join(root, "public/_voice/outro.wav"));
      const { rate, samples } = readWav(readFileSync(join(root, "public/_voice/outro.wav")));
      const mouthCues = await rhubarb(root, join(root, "public/_voice/outro.wav"), text);
      const data = { audio: "_voice/outro.wav", duration: +(samples.length / rate).toFixed(3), text, mouthCues, provider: flag("--provider") ?? "gemini" };
      writeFileSync(join(root, "assets/voice/outro.json"), JSON.stringify(data, null, 1) + "\n");
      console.log(JSON.stringify(data));
      return 0;
    }
    case "outro-clips": {
      // render the outro picture once per outfit (one tab at a time: no lens glitches), see src/harness/outro-clips.ts
      const { makeOutroClips } = await import("./outro-clips.ts");
      console.log(JSON.stringify(await makeOutroClips(root, process.env.CHROME || undefined), null, 1));
      return 0;
    }
    default:
      console.error("usage: cli.ts produce|review|voice|takes|explainer|kobi|kobi-edit|wa-command|whatsapp|outro|outro-clips ...");
      return 2;
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);

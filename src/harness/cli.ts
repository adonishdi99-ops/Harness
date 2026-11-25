/**
 * cli.ts — entry points used by the GitHub Actions workflows (and locally).
 *
 *   npx tsx src/harness/cli.ts produce [--no-render] [--fake-llm fixtures/fake-llm.json]
 *   npx tsx src/harness/cli.ts review --run vid_0003 --decision redo --reason "hook overpromises"
 *   npx tsx src/harness/cli.ts voice --text-file fixtures/voice/script.txt --out runs/voice-test [--render]
 *   npx tsx src/harness/cli.ts takes --file fixtures/voice/takes.txt --out runs/takes
 *     (several ways of saying a line with the real voice, in one labelled video to pick by ear)
 *     (voiceover + word timings + lip-sync; --render also renders the MascotTest scene with it)
 *
 * Exit: 0 ok (including "nothing to do"), 1 the run failed, 2 bad usage.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { produce, review } from "./pipeline.ts";
import { fakeFetch } from "./fake.ts";
import { makeVoice } from "./voice.ts";
import { makeTakes, parseTakes } from "./takes.ts";
import { renderScene } from "./render.ts";
import type { HarnessConfig } from "./llm.ts";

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
        writeFileSync(join(root, out, "props.json"), JSON.stringify({ voice: v, audio: "_voice/run.wav" }));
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
      const r = await makeTakes({ root, takes: parseTakes(readFileSync(join(root, file), "utf8")), outDir: out, cfg: cfg.voice });
      console.log(JSON.stringify(r, null, 2));
      return 0;
    }
    default:
      console.error("usage: cli.ts produce|review|voice|takes ...");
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

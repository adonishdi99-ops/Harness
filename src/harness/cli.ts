/**
 * cli.ts — entry points used by the GitHub Actions workflows (and locally).
 *
 *   npx tsx src/harness/cli.ts produce [--no-render] [--fake-llm fixtures/fake-llm.json]
 *   npx tsx src/harness/cli.ts review --run vid_0003 --decision redo --reason "hook overpromises"
 *
 * Exit: 0 ok (including "nothing to do"), 1 the run failed, 2 bad usage.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { produce, review } from "./pipeline.ts";
import { fakeFetch } from "./fake.ts";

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
    default:
      console.error("usage: cli.ts produce|review ...");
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

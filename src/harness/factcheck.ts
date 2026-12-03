/**
 * factcheck.ts — stage 2 of "don't ship wrong tech advice".
 *
 * Two checks run after the writer and judge, before anything is recorded or rendered:
 *
 * 1. Command lab (no LLM): every `$ git …` line on a terminal card is really run, in order, inside a
 *    throwaway clone of a small fixture repo whose history contains a committed .env. A local bare
 *    repo plays "origin", so push/force-push work with no network. What actually happened (exit codes,
 *    output, and whether .env is still in local/remote history afterwards) becomes ground truth.
 *    Only plain git subcommands from an allowlist run: no shell, no `-c`, no URLs, no hooks, and
 *    no secrets in the environment. Anything else is listed as "not run" with the reason.
 *
 * 2. Fact-check (one LLM call, never the writer's provider): lists every checkable technical claim in
 *    the draft and marks it supported / contradicted / unsupported, using the topic's source page and
 *    the lab transcript. Any contradicted claim, or (when there is a source) any unsupported one, fails.
 *    The reasons go back to the writer as rewrite feedback, the same way judge issues do.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { ExplainerDraft } from "../explainer.schema.ts";
import { AllProvidersFailedError, extractJson, LlmBudgetError, type LlmClient } from "./llm.ts";
import type { Topic } from "./topics.ts";

// ---------------------------------------------------------------- 1. command lab

export type LabStep = { cmd: string; ran: boolean; exit?: number; output: string };
export type LabResult = { steps: LabStep[]; after?: { localHistoryHasEnv: boolean; remoteHistoryHasEnv: boolean; workingTreeHasEnv: boolean; status: string; trackedFiles: string[] } };

/** Is terminal line i a command or the continuation of one (two leading spaces after a command)? */
function isCmdOrCont(lines: unknown[], i: number): boolean {
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  while (i >= 0 && /^ {2}\S/.test(s(lines[i]))) i--;
  return i >= 0 && s(lines[i]).startsWith("$ ");
}

/** "$ git rm --cached .env" lines from terminal cards, in order of appearance (a continued command is joined). */
export function extractCommands(draft: ExplainerDraft): string[] {
  const out: string[] = [];
  for (const b of draft.beats) {
    const card = b.card as { kind: string; lines?: unknown[] };
    if (card.kind !== "terminal" || !Array.isArray(card.lines)) continue;
    card.lines.forEach((l, k) => {
      const text = typeof l === "string" ? l : (l as { text?: string })?.text ?? "";
      if (text.startsWith("$ ")) out.push(text.slice(2).trim());
      else if (/^ {2}\S/.test(text) && out.length && k > 0 && isCmdOrCont(card.lines!, k - 1))
        out[out.length - 1] += ` ${text.trim()}`; // continues the command above
    });
  }
  return out;
}

/** Splits like a shell would for simple quoted args; null if it needs a real shell (pipes, $(), ;, >…). */
export function tokenize(cmd: string): string[] | null {
  if (/[;&|<>`]|\$\(|\$\{|\\\n/.test(cmd)) return null;
  const toks: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cmd))) toks.push(m[1] ?? m[2] ?? m[3]);
  return toks;
}

const SAFE_SUB = new Set(["init", "add", "rm", "mv", "commit", "status", "log", "diff", "show", "restore", "reset", "checkout",
  "switch", "branch", "stash", "revert", "push", "ls-files", "check-ignore", "rev-parse", "tag", "filter-repo", "remote", "rev-list", "grep"]);

/** Why a command won't be run, or null if it's safe to run in the lab. */
export function refusal(toks: string[] | null): string | null {
  if (!toks) return "needs a shell (pipes, redirects, chaining or substitution)";
  if (toks[0] !== "git") return `only git commands are run (this is "${toks[0]}")`;
  const sub = toks[1];
  if (!sub || sub.startsWith("-")) return "git options before the subcommand are not run";
  if (!SAFE_SUB.has(sub)) return `git ${sub} isn't on the lab's allowlist`;
  if (toks.some((t) => /:\/\/|^[\w.-]+@[\w.-]+:|^ext::|^--(upload|receive)-pack|^--exec/.test(t))) return "URLs and remote programs are not run";
  if (toks.some((t) => /[<>]|YOUR_|your-/.test(t))) return "contains a placeholder";
  if (sub === "remote" && toks[2] !== undefined && !["-v", "show"].includes(toks[2])) return "only `git remote -v` runs (no adding remotes)";
  return null;
}

const git = (cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) => execFileSync("git", args, { cwd, env, stdio: "pipe" }).toString();

/** Runs the draft's commands in a fresh clone of a fixture repo. Never throws; failures are results. */
export function runCommandLab(commands: string[], opts: { timeoutMs?: number } = {}): LabResult {
  if (!commands.length) return { steps: [] };
  const base = mkdtempSync(join(tmpdir(), "kobi-lab-"));
  // A clean environment: no tokens or keys from the runner, no user/system git config.
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: base, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(base, "gitconfig"),
    GIT_AUTHOR_NAME: "Kobi", GIT_AUTHOR_EMAIL: "kobi@example.com", GIT_COMMITTER_NAME: "Kobi", GIT_COMMITTER_EMAIL: "kobi@example.com",
    GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };
  writeFileSync(env.GIT_CONFIG_GLOBAL!, "[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n");
  try {
    // fixture: an app whose second commit accidentally added .env, pushed to "origin"
    const seed = join(base, "seed"), origin = join(base, "origin.git"), work = join(base, "my-app");
    mkdirSync(seed);
    git(seed, env, "init", "-q");
    writeFileSync(join(seed, "app.js"), "console.log('hi')\n");
    writeFileSync(join(seed, ".gitignore"), "node_modules/\n");
    git(seed, env, "add", "."); git(seed, env, "commit", "-qm", "first commit");
    writeFileSync(join(seed, ".env"), "OPENAI_API_KEY=sk-test-not-real\n");
    git(seed, env, "add", ".env"); git(seed, env, "commit", "-qm", "add config");
    writeFileSync(join(seed, "app.js"), "console.log('hello')\n");
    git(seed, env, "commit", "-qam", "update app");
    git(base, env, "clone", "-q", "--bare", seed, origin);
    git(base, env, "clone", "-q", origin, work); // a fresh clone, like a user who just cloned their repo

    const steps: LabStep[] = [];
    for (const cmd of commands.slice(0, 12)) {
      const toks = tokenize(cmd), why = refusal(toks);
      if (why) { steps.push({ cmd, ran: false, output: `not run: ${why}` }); continue; }
      const r = spawnSync("git", toks!.slice(1), { cwd: work, env, timeout: opts.timeoutMs ?? 15000, encoding: "utf8" });
      const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().slice(0, 600) || "(no output)";
      steps.push({ cmd, ran: true, exit: r.status ?? -1, output: r.error ? `${r.error.message}` : output });
    }
    const has = (gitDir: string) => {
      try { return execFileSync("git", ["--git-dir", gitDir, "log", "--all", "--oneline", "--", ".env"], { env, stdio: "pipe" }).toString().trim().length > 0; }
      catch { return false; }
    };
    let status = "", trackedFiles: string[] = [];
    try { status = git(work, env, "status", "--short").trim(); trackedFiles = git(work, env, "ls-files").trim().split("\n").filter(Boolean); } catch { /* repo may be broken by a command */ }
    return { steps, after: { localHistoryHasEnv: has(join(work, ".git")), remoteHistoryHasEnv: has(origin), workingTreeHasEnv: spawnSync("test", ["-e", join(work, ".env")]).status === 0, status, trackedFiles } };
  } catch (e) {
    return { steps: commands.map((cmd) => ({ cmd, ran: false, output: `lab setup failed: ${(e as Error).message.slice(0, 200)}` })) };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

export function labTranscript(lab: LabResult): string {
  if (!lab.steps.length) return "(no terminal commands in this draft)";
  const lines = [
    "Fixture: a fresh clone of an app repo whose 2nd commit added .env (pushed to a local 'origin'). Commands run in order:",
    ...lab.steps.map((s) => s.ran ? `$ ${s.cmd}\n  exit ${s.exit}: ${s.output.replace(/\n/g, "\n  ")}` : `$ ${s.cmd}\n  ${s.output}`),
  ];
  if (lab.after) lines.push(`After all commands: .env in local history: ${lab.after.localHistoryHasEnv ? "YES" : "no"} · in origin's history: ${lab.after.remoteHistoryHasEnv ? "YES" : "no"} · .env file on disk: ${lab.after.workingTreeHasEnv ? "yes" : "no"} · git status: ${lab.after.status || "clean"} · tracked files now: ${lab.after.trackedFiles.join(", ") || "none"} (started as .env, .gitignore, app.js)`);
  return lines.join("\n");
}

// ---------------------------------------------------------------- 2. fact-check

const ClaimSchema = z.object({ claim: z.string(), verdict: z.enum(["supported", "contradicted", "unsupported"]), why: z.string().default("") });
const FactSchema = z.object({ claims: z.array(ClaimSchema) });
export type Claim = z.infer<typeof ClaimSchema>;
export type FactCheck =
  | { status: "checked"; pass: boolean; claims: Claim[]; problems: string[]; hasSource: boolean; provider: string; model: string }
  | { status: "unavailable"; pass: false; reason: string };

/**
 * Free tiers limit tokens per MINUTE: the judge and the fact-check land in the same minute and the second
 * one gets a 429. If every provider failed and a 429 was among the reasons, wait for the window to reset
 * and try once more instead of failing the whole video.
 */
export async function factCheck(opts: { llm: LlmClient; system: string; topic: Topic; draft: ExplainerDraft; lab: LabResult; avoidProvider: string; sleep?: (ms: number) => Promise<void> }): Promise<FactCheck> {
  const first = await factCheckOnce(opts);
  if (first.status !== "unavailable" || !/\b429\b|rate limit/i.test(first.reason)) return first;
  console.warn("fact-check: rate-limited everywhere; waiting 65 s for the per-minute limit to reset");
  await (opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(65_000);
  return factCheckOnce(opts);
}

async function factCheckOnce(opts: { llm: LlmClient; system: string; topic: Topic; draft: ExplainerDraft; lab: LabResult; avoidProvider: string }): Promise<FactCheck> {
  const hasSource = !!opts.topic.source?.text;
  const user = [
    `TOPIC: ${opts.topic.title}\nANGLE: ${opts.topic.angle}`,
    hasSource ? ((opts.topic.sources?.length ?? 1) > 1
      ? `SOURCES (${opts.topic.sources!.length} pages; each starts with "=== SOURCE n: url ==="; a claim is supported if any of them says it):\n${opts.topic.source!.text}`
      : `SOURCE (${opts.topic.source!.url}):\n${opts.topic.source!.text}`) : "SOURCE: none. Judge with your own knowledge; only mark a claim contradicted when you are sure it is wrong.",
    `COMMAND LAB (these commands were really run; this output is ground truth):\n${labTranscript(opts.lab)}`,
    `DRAFT:\n${JSON.stringify(opts.draft, null, 2)}`,
    "Return the JSON.",
  ].join("\n\n");
  for (let i = 0; i < 2; i++) {
    let c;
    try {
      // roomToThink: thinking models get room to finish (same reason as the judge, 3 Dec); Groq's small window keeps 1800
      c = await opts.llm.complete({ role: "judge", avoid: [opts.avoidProvider], temperature: 0, maxTokens: 1800, roomToThink: 4096,
        messages: [{ role: "system", content: opts.system }, { role: "user", content: user }] });
    } catch (e) {
      if (e instanceof AllProvidersFailedError || e instanceof LlmBudgetError) return { status: "unavailable", pass: false, reason: e.message };
      throw e;
    }
    try {
      const { claims } = FactSchema.parse(extractJson(c.text));
      // With a source, "not in the source" is a failure too: the writer may only use the source's facts.
      const bad = claims.filter((x) => x.verdict === "contradicted" || (hasSource && x.verdict === "unsupported"));
      const problems = bad.map((x) => `${x.verdict === "contradicted" ? "WRONG" : "not in the source"}: "${x.claim}"${x.why ? ` (${x.why})` : ""}`);
      return { status: "checked", pass: bad.length === 0, claims, problems, hasSource, provider: c.provider, model: c.model };
    } catch { /* one more try */ }
  }
  return { status: "unavailable", pass: false, reason: "fact-checker returned malformed JSON twice" };
}

/**
 * fake.ts — a scripted stand-in for the LLM APIs, for tests and offline end-to-end runs.
 * It is NOT a model: it replays canned replies in order, separately for worker and judge calls.
 */
export type FakeScript = {
  worker: (unknown | string)[];
  judge: (unknown | string)[];
  /** Fact-check replies. If omitted, every fact-check passes with no claims (so older tests stay focused). */
  check?: (unknown | string)[];
  /** The hook round: [3 openings, vote]. If omitted, the writer's own opening is kept (so older tests stay focused). */
  hooks?: (unknown | string)[];
  /** Optional HTTP failures to return first, e.g. [429] to test provider fallback. */
  failFirst?: number[];
};

export function fakeFetch(script: FakeScript): typeof fetch {
  const queues = { worker: [...script.worker], judge: [...script.judge], check: [...(script.check ?? [])], hooks: [...(script.hooks ?? [])] };
  const fails = [...(script.failFirst ?? [])];
  return (async (_url: unknown, init?: { body?: string }) => {
    const status = fails.shift();
    if (status) return new Response(JSON.stringify({ error: { message: "fake failure" } }), { status });
    const body = JSON.parse(init?.body ?? "{}");
    const system: string = body.messages?.[0]?.content ?? "";
    const role = /You write OPENINGS|You pick the opening/.test(system) ? "hooks" : /strict short-form video editor/i.test(system) ? "judge" : /technical fact-checker/i.test(system) ? "check" : "worker";
    const next = role === "check" && !script.check ? { claims: [] } : role === "hooks" && !script.hooks ? { hooks: [] } : queues[role].shift();
    if (next === undefined) return new Response(JSON.stringify({ error: { message: `fake ${role} script exhausted` } }), { status: 500 });
    const content = typeof next === "string" ? next : JSON.stringify(next);
    return new Response(JSON.stringify({ model: `fake-${role}`, choices: [{ message: { content } }] }), { status: 200 });
  }) as typeof fetch;
}

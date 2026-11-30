/**
 * /api/cron — the harness's alarm clock. GitHub's own scheduler was hours late or skipped runs entirely on this
 * repo (30 Nov 2026: the 12:23 and 15:23 video runs never fired), so Vercel Cron calls this instead and it starts the
 * GitHub workflows the same way a WhatsApp message does.
 *
 * Only Vercel's cron can call it: Vercel sends "Authorization: Bearer <CRON_SECRET>" (env on this project).
 * Which run it is comes from the x-vercel-cron-schedule header (relay/vercel.json → crons):
 *   morning   → a video (if one is due) + the topic scout (if due) + the publish status check
 *   afternoon → a video (if one is due) + the publish status check
 * The workflows decide "is it due?" themselves (kobi: today's count under kobi.schedule.perDay; scout: weekly or a
 * pillar running low), so a late GitHub run on top of this can never make extra videos.
 */
type Env = Record<string, string | undefined>;

export const MORNING = "23 8 * * *"; // 09:23 Lagos
export const AFTERNOON = "23 13 * * *"; // 14:23 Lagos

export function jobsFor(schedule: string | null): { workflow: string; inputs: Record<string, string> }[] {
  const jobs: { workflow: string; inputs: Record<string, string> }[] = [{ workflow: "kobi.yml", inputs: { scheduled: "true" } }, { workflow: "publish-status.yml", inputs: {} }];
  if (schedule === MORNING) jobs.push({ workflow: "topic-scout.yml", inputs: { force: "false" } });
  return jobs;
}

export async function handleCron(auth: string | null, schedule: string | null, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (!env.CRON_SECRET || auth !== `Bearer ${env.CRON_SECRET}`) return new Response("unauthorized", { status: 401 });
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return new Response("relay not configured", { status: 500 });
  const results: string[] = [];
  for (const j of jobsFor(schedule)) {
    const r = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${j.workflow}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "harness-relay" },
      body: JSON.stringify({ ref: "main", inputs: j.inputs }),
    });
    results.push(`${j.workflow}: ${r.status}`);
  }
  console.log(`cron ${schedule ?? "(manual)"}: ${results.join(", ")}`);
  return new Response(results.join("\n"), { status: results.every((x) => x.endsWith("204")) ? 200 : 502 });
}

export async function GET(req: Request) {
  return handleCron(req.headers.get("authorization"), req.headers.get("x-vercel-cron-schedule"), process.env);
}

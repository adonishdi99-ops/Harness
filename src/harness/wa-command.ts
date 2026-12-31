/**
 * wa-command.ts — what to do with one WhatsApp message from Adonis.
 *
 * Path of a message: Meta → Vercel relay (relay/api/whatsapp.ts: checks the signature and that it's
 * Adonis's number) → GitHub workflow `whatsapp-command` → handleCommand() here → reply on WhatsApp.
 *
 * Understanding the message, cheapest first:
 *   1. Rules: "post", "redo: …", "kill: …", "edit: …", "status", "make", "yes"/"no", "lesson: …", "vid_0003",
 *      and for topic ideas from the scout: "add 1 3", "add all", "skip", "ideas".
 *      These run straight away: he typed the exact word.
 *   2. Anything else (normal typing) → one free-model call reads it (prompts/wa-command.md).
 *      A model can misread, so what it understood is sent back first and only runs after "yes".
 *   3. Questions ("what haven't I posted?", "explain idea 1") → a second call answers in plain words from a
 *      read-only snapshot of the harness (prompts/wa-ask.md). Answers never DO anything: for that it names
 *      the exact command to send.
 *
 * Which video: the message he swipe-replied to → a run id in the text → the only video waiting for
 * review → otherwise ask him.
 *
 * Nothing here posts anywhere. "post" records his approval (pipeline.review), the same as the review workflow.
 */
import { deliveryNote } from "./wa-delivery.ts";
import { hasMedia, videoLink } from "./idle.ts";
import { existsSync, readdirSync } from "node:fs";
import { extractJson, LlmClient, type HarnessConfig, type ImageInput } from "./llm.ts";
import { screenshotToIdea } from "./screenshot.ts";
import { downloadMedia, type WaConfig, hashId } from "./whatsapp.ts";
import { review } from "./pipeline.ts";
import { Store } from "./store.ts";
import type { KobiReport } from "./kobi.ts";
import { ideasMessage, Scout } from "./scout.ts";
import { lengthOf, Topics, type EvergreenTopic, type Topic } from "./topics.ts";
import { publishPlan, seriesMembers, type SeriesInfo } from "./series.ts";

export type Action = "post" | "redo" | "kill" | "edit" | "make" | "status" | "lesson" | "yes" | "no" | "pick" | "help" | "restyle" | "add-topics" | "skip-topics" | "ideas" | "queue" | "drop" | "move-up" | "move-down" | "next" | "undo" | "ask";
export type Intent = { action: Action; runId?: string; text: string; understoodBy: "rules" | "model" };

/** A command waiting for "yes" (model-read) or for a video id (several were waiting). */
type Pending = { intent: Intent; needs: "yes" | "video"; at: string };

const RUN_RE = /\bvid_(\d{4,})\b/i;
const PENDING = "memory/wa-pending.json", SEEN = "memory/wa-seen.json";
const PENDING_MINUTES = 60;
const readOr = <T>(store: Store, rel: string, fallback: T): T => (existsSync(store.p(rel)) ? store.readJson<T>(rel) ?? fallback : fallback);

/** Rule-based reading. null = not an exact command; let the model read it. */
export function parseRules(raw: string): Intent | null {
  const text = raw.trim();
  const runId = RUN_RE.exec(text) ? `vid_${RUN_RE.exec(text)![1]}` : undefined;
  const rest = (m: RegExpExecArray) => text.slice(m[0].length).replace(RUN_RE, "").replace(/^[\s:,.\-–—]+/, "").trim();
  const r = (action: Action, t = "") => ({ action, runId, text: t, understoodBy: "rules" as const });

  let m: RegExpExecArray | null;
  if (/^(y|yes|yeah|yep|yh|ok|okay|go|do it|confirm)[.!\s]*$/i.test(text)) return r("yes");
  if (/^(n|no|nope|cancel|stop|nvm|never ?mind)[.!\s]*$/i.test(text)) return r("no");
  if (/^(vid_)?\d{4,}$/i.test(text)) return { action: "pick", runId: `vid_${text.replace(/\D/g, "")}`, text: "", understoodBy: "rules" };
  if (/^(status|what'?s waiting|list)\??$/i.test(text)) return r("status");
  // queue edits, by the numbers in the last "queue" list (or a topic id): drop 3 · move 3 up/down · next 3 · undo
  if ((m = /^(?:drop|remove|delete)\s+(\d+|[a-z0-9]+-[a-z0-9-]+)[.!\s]*$/i.exec(text))) return r("drop", m[1].toLowerCase());
  if ((m = /^move\s+(\d+|[a-z0-9]+-[a-z0-9-]+)\s+(up|down|earlier|later|to (?:the )?(?:top|front)|first|next)[.!\s]*$/i.exec(text)))
    return r(/up|earlier/i.test(m[2]) ? "move-up" : /down|later/i.test(m[2]) ? "move-down" : "next", m[1].toLowerCase());
  if ((m = /^(?:next\s+(\d+|[a-z0-9]+-[a-z0-9-]+)|make\s+(\d+|[a-z0-9]+-[a-z0-9-]+)\s+next)[.!\s]*$/i.exec(text))) return r("next", (m[1] ?? m[2]).toLowerCase());
  if (/^undo[.!\s]*$/i.test(text)) return r("undo");
  // the topic queue: what gets made next (Adonis, 2 Dec: "I want to be able to see what's on the queue")
  if (/^(queue|the queue|topics|topic queue|what'?s next|whats next|upcoming|next topics?)[.!?\s]*$/i.test(text)) return r("queue");
  if (/^(make|new video|make one|make a video)[.!\s]*$/i.test(text)) return r("make");
  if (/^(help|commands|\?)$/i.test(text)) return r("help");
  // topic ideas from the scout: "add 1 3", "add 2, 4 and 5", "add all", "skip", "ideas"
  if (/^add\s+all[.!\s]*$/i.test(text)) return r("add-topics", "all");
  if (/^add\s+\d+(?:\s*(?:,|and|&|\s)\s*\d+)*[.!\s]*$/i.test(text)) return r("add-topics", (text.match(/\d+/g) ?? []).join(" "));
  if (/^skip(\s+(all|them|ideas|those))?[.!\s]*$/i.test(text)) return r("skip-topics");
  if (/^(topic\s+)?ideas\??$/i.test(text)) return r("ideas");
  if ((m = /^lesson\s*:/i.exec(text))) return r("lesson", text.slice(m[0].length).trim());
  // "light version", "dark look vid_0007": same audio, other look (V2.3)
  if ((m = /^(light|dark)\s+(version|look|mode)\b/i.exec(text))) return r("restyle", m[1].toLowerCase());
  // "post" alone or with a run id; "post it", "post vid_0003". Not "post … but change X" (that has more words).
  if ((m = /^(post|approve|approved|ship it)\b/i.exec(text)) && /^(it|this|that|now)?[.!\s]*$/i.test(rest(m))) return r("post");
  if ((m = /^(redo|kill|edit)\b/i.exec(text))) return r(m[1].toLowerCase() as Action, rest(m));
  // "retry" / "remake" / "try again": same as redo (on a failed video: make that topic again)
  if ((m = /^(retry|remake|try again)\b/i.exec(text))) return r("redo", rest(m));
  return null;
}

/** Normal typing → one free-model call. Returns null if no model is reachable or the reply is junk. */
export async function parseWithModel(llm: LlmClient, system: string, text: string): Promise<Intent | null> {
  try {
    const c = await llm.complete({ role: "worker", temperature: 0, maxTokens: 300, messages: [{ role: "system", content: system }, { role: "user", content: text }] });
    const j = extractJson(c.text) as { action?: string; runId?: string | null; text?: string };
    if (!j || typeof j !== "object") return null;
    const allowed = ["post", "redo", "kill", "edit", "make", "status", "queue"];
    // anything that isn't a clear command (a question, "unknown", chit-chat) gets answered instead of rejected
    if (!allowed.includes(String(j.action))) return { action: "ask", text: text.trim(), understoodBy: "model" };
    // The model may only repeat a run id that is really in the message.
    const runId = RUN_RE.exec(text) ? `vid_${RUN_RE.exec(text)![1]}` : undefined;
    return { action: j.action as Action, runId, text: String(j.text ?? "").trim(), understoodBy: "model" };
  } catch {
    return null;
  }
}

export type CommandDeps = {
  root: string;
  text: string;
  /** context.id from the webhook: the message he swipe-replied to. */
  contextId?: string;
  /** This message's own id (dedupe: Meta can deliver a webhook twice). */
  messageId?: string;
  /** A picture he sent (WhatsApp media id; its caption, if any, is `text`): read it as a topic idea. */
  mediaId?: string;
  /** Downloads the picture (tests pass a fake). Default: WhatsApp's media API with WHATSAPP_TOKEN. */
  loadImage?: (mediaId: string) => Promise<ImageInput>;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  /** Starts a GitHub workflow (kobi-edit, kobi). Default: GitHub REST API with GH_TOKEN. */
  dispatch?: (workflow: string, inputs: Record<string, string>) => Promise<void>;
};
/** publish: an approved run to queue on Buffer. The workflow starts the publish job AFTER saving the approval
 *  (starting it from here would race the commit, and the publish job would see the video as not approved). */
export type CommandResult = { reply: string | null; did: string; publish?: string };

export async function githubDispatch(env: Record<string, string | undefined>, fetchImpl: typeof fetch, workflow: string, inputs: Record<string, string>) {
  const repo = env.GITHUB_REPOSITORY, token = env.GH_TOKEN;
  if (!repo || !token) throw new Error("GITHUB_REPOSITORY / GH_TOKEN not set (only available inside GitHub Actions)");
  const r = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs }), signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`GitHub dispatch ${workflow} → ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

export const HELP = [
  "Reply to a video (or just type) and I'll handle it:",
  "• post: approve it as it is",
  "• anything you'd change, in your own words (\"make the hook punchier\"): I edit that video, keeping the rest",
  "• redo: why: throw the script away, write a fresh one on the same topic",
  "• a video FAILED? reply redo (or retry): I make that topic again from scratch; kill drops it",
  "• kill: why: drop the video and the topic for good",
  "• lesson: a rule for every future video",
  "• status: videos waiting for you · make: a new video now",
  "• queue: the next topics, in order · then drop 3 · move 3 up/down · next 3 (make it next) · undo",
  "• light version / dark version: same video and audio in the other look",
  "• topic ideas: add 1 3 · add all · skip · ideas (show them again)",
  "• new topic: send a SCREENSHOT of a post (or type topic: names or links): I find the official pages and suggest it",
].join("\n");

export async function handleCommand(d: CommandDeps): Promise<CommandResult> {
  const store = new Store(d.root), env = d.env ?? process.env, f = d.fetchImpl ?? fetch, now = (d.now ?? (() => new Date()))();
  const dispatch = d.dispatch ?? ((w: string, i: Record<string, string>) => githubDispatch(env, f, w, i));

  d = { ...d, messageId: d.messageId && hashId(d.messageId), contextId: d.contextId && hashId(d.contextId) };
  // Meta retries a webhook it thinks failed: the same message must not run twice.
  if (d.messageId) {
    const seen = readOr<string[]>(store, SEEN, []);
    if (seen.some((x) => hashId(x) === d.messageId)) return { reply: null, did: "duplicate (ignored)" };
    store.writeJson(SEEN, [...seen, d.messageId!].slice(-200));
  }

  // A screenshot (or "topic: …") → a topic idea for the list (screenshot.ts). Nothing is queued until "add N".
  const topicText = /^topic\s*:\s*([\s\S]+)/i.exec(d.text.trim())?.[1]?.trim();
  if (d.mediaId || topicText) {
    const cfg = store.readJson<HarnessConfig & { whatsapp?: WaConfig }>("config/harness.json");
    const llm = new LlmClient(cfg, env, f);
    let image: ImageInput | undefined;
    if (d.mediaId) {
      try {
        image = await (d.loadImage ?? ((id: string) => {
          if (!cfg.whatsapp || !env.WHATSAPP_TOKEN) throw new Error("WhatsApp isn't configured here");
          return downloadMedia(cfg.whatsapp, env.WHATSAPP_TOKEN, id, f);
        }))(d.mediaId);
      } catch (e) { return { reply: `I couldn't open that picture (${(e as Error).message}). Send it again as a photo (not a file), or type: topic: the tool names.`, did: `image: download failed` }; }
    }
    const caption = d.mediaId ? d.text.replace(/^\(image\)\s*/, "").trim() : topicText;
    return screenshotToIdea({ root: store.root, llm, image, text: caption || undefined, fetchImpl: f, now });
  }

  // The relay sends "(unsupported: audio)" etc. for things it can't pass on as text.
  const unsupported = /^\(unsupported: ([\w-]+)\)$/.exec(d.text.trim());
  if (unsupported) return { reply: `I can only read typed messages for now (got a ${unsupported[1]} message). Type it out and I'll handle it.`, did: `unsupported ${unsupported[1]}` };

  const runs = listRuns(store);
  const pending = readPending(store, now);
  let intent = parseRules(d.text);

  if (intent?.action === "no") {
    clearPending(store);
    return { reply: pending ? "Cancelled, nothing done." : "Okay. (Nothing was waiting.)", did: "cancel" };
  }
  if (intent?.action === "yes") {
    if (!pending || pending.needs !== "yes") return { reply: "There's nothing waiting for a yes right now.\n\n" + HELP, did: "nothing to confirm" };
    clearPending(store);
    return execute(store, pending.intent, runs, dispatch, now);
  }
  if (intent?.action === "pick") {
    if (pending?.needs === "video") { clearPending(store); return execute(store, { ...pending.intent, runId: intent.runId }, runs, dispatch, now); }
    return { reply: `${statusText(runs, intent.runId)}\n\nReply "post", or tell me what to change, mentioning ${intent.runId}.`, did: "show run" };
  }

  if (!intent) {
    const cfg = store.readJson<HarnessConfig>("config/harness.json");
    const llm = new LlmClient(cfg, env, f);
    intent = llm.available("worker").length ? await parseWithModel(llm, store.readText("prompts/wa-command.md"), d.text) : null;
    if (!intent) return { reply: "I didn't get that one.\n\n" + HELP, did: "not understood" };
    if (intent.action === "ask") {
      const answer = await answerQuestion(llm, store, d.text, runs, now);
      return answer ? { reply: answer, did: "answered a question" } : { reply: "I couldn't answer that right now (no model reachable).\n\n" + HELP, did: "question, no model" };
    }
  }

  if (intent.action === "help") return { reply: HELP, did: "help" };
  if (intent.action === "status") return { reply: [statusText(runs, undefined, { repo: env.GITHUB_REPOSITORY, now }), deliveryNote(store, now)].filter(Boolean).join("\n\n"), did: "status" };
  if (intent.action === "queue") return { reply: queueText(store, runs), did: "queue" };
  if (["drop", "move-up", "move-down", "next", "undo"].includes(intent.action)) return queueEdit(store, runs, intent, now);
  if (intent.action === "lesson") return execute(store, intent, runs, dispatch, now);
  if (intent.action === "ideas") {
    const b = new Scout(store.root).log().batch;
    return { reply: b?.ideas.length ? ideasMessage(b.ideas, b.asked) : "No topic ideas are waiting. They come weekly, or sooner when a pillar runs low.", did: "show ideas" };
  }
  if (intent.action === "add-topics" || intent.action === "skip-topics") {
    const pick = intent.action === "skip-topics" ? "skip" as const : intent.text === "all" ? "all" as const : intent.text.split(" ").map(Number);
    return { reply: new Scout(store.root).answer(pick, now), did: `topic ideas: ${intent.action === "skip-topics" ? "skip" : `add ${intent.text}`}` };
  }
  if (intent.action === "make") {
    // Starting a render costs quota: if a model guessed it ("I said okay" → make), ask first.
    if (intent.understoodBy === "model") {
      writePending(store, { intent, needs: "yes", at: now.toISOString() });
      return { reply: "I read that as: make a new video now.\n\nReply yes to go, no to cancel.", did: "asked to confirm" };
    }
    return execute(store, intent, runs, dispatch, now);
  }

  // post / redo / kill / edit need a video.
  const byContext = d.contextId ? runs.find((r) => r.whatsappMessageIds?.some((x) => hashId(x) === d.contextId)) : undefined;
  const waiting = runs.filter((r) => r.status === "awaiting-review");
  // nothing waiting + "redo"/"edit"/"kill" typed without replying to an alert: he means the video that just failed
  const latest = runs[runs.length - 1];
  const lastFailed = !waiting.length && intent.action !== "post" && latest?.status === "failed" ? latest.id : undefined;
  const runId = byContext?.id ?? intent.runId ?? (waiting.length === 1 ? waiting[0].id : lastFailed);
  if (!runId) {
    if (!waiting.length) return { reply: "No video is waiting for review right now.", did: "no video" };
    writePending(store, { intent, needs: "video", at: now.toISOString() });
    return { reply: `Which video?\n${waiting.map((r) => `• ${r.id}: ${r.topic.title}`).join("\n")}\n\nReply with the id (e.g. ${waiting[0].id}).`, did: "asked which video" };
  }
  intent = { ...intent, runId };

  if (intent.understoodBy === "model") {
    writePending(store, { intent, needs: "yes", at: now.toISOString() });
    return { reply: `I read that as: ${describe(intent, runs)}\n\nReply yes to go, no to cancel.`, did: "asked to confirm" };
  }
  return execute(store, intent, runs, dispatch, now);
}

async function execute(store: Store, intent: Intent, runs: KobiReport[], dispatch: NonNullable<CommandDeps["dispatch"]>, now: Date): Promise<CommandResult> {
  const { action, runId, text } = intent;
  try {
    if (action === "lesson") {
      if (!text) return { reply: "lesson: needs the rule after it, e.g. lesson: never say \"unleash\"", did: "empty lesson" };
      store.appendLesson({ date: now.toISOString().slice(0, 10), runId: runId ?? "-", pillar: "kobi", status: "lesson", reason: text });
      return { reply: `Saved. Every future video will follow: "${text}"`, did: "lesson saved" };
    }
    if (action === "make") {
      await dispatch("kobi.yml", {});
      return { reply: "Making a new video now. I'll message you when it's ready (usually 10-15 min).", did: "dispatched kobi" };
    }
    const run = runs.find((r) => r.id === runId);
    if (!run) return { reply: `I can't find ${runId}.`, did: "unknown run" };
    if (action === "restyle") {
      const look = text === "light" ? "paper" : "charcoal";
      await dispatch("kobi-edit.yml", { run_id: runId!, look });
      return { reply: `Making a ${text} version of ${runId} with the same audio (${look} look). It comes back here in about 10 min.`, did: `dispatched restyle ${runId} → ${look}` };
    }
    if (run.status === "failed" && (action === "redo" || action === "edit" || action === "kill")) return failedRun(store, run, action, text, dispatch, now);
    if (action === "edit") {
      if (!text) return { reply: `What should I change in ${runId}? Just describe it.`, did: "empty edit" };
      await dispatch("kobi-edit.yml", { run_id: runId!, note: text });
      return { reply: `Editing ${runId} ("${text.slice(0, 120)}"). The new version comes back here in about 10 min.`, did: `dispatched kobi-edit ${runId}` };
    }
    if (action === "post" && run.status === "approved") {
      // already approved: retry publishing (only platforms that weren't queued are sent; never twice)
      return { reply: `${runId} is already approved. Retrying the platforms that weren't queued yet; nothing is posted twice.`, did: `publish retry ${runId}`, publish: runId };
    }
    if (run.status !== "awaiting-review") {
      const next = run.status === "edited" ? ` It was replaced by its edit: reply to that version instead.` : ` Send "make" for a new video, or "status" to see what's waiting.`;
      return { reply: `${runId} is already ${run.status === "redo" ? "scrapped (redo)" : run.status}, so there's nothing to ${action} there.${next}`, did: "not awaiting review" };
    }
    if ((action === "redo" || action === "kill") && !text) {
      return { reply: `${action} needs a reason: it becomes a lesson the writers read. e.g. ${action}: the hook is boring`, did: "missing reason" };
    }
    review({ root: store.root, runId: runId!, decision: action as "post" | "redo" | "kill", reason: text, now: () => now });
    if (action === "post" && (run as { series?: unknown }).series) {
      // a part: nothing posts until every part is approved; then all parts go, in order
      const plan = publishPlan(store.root, runId!);
      if ("wait" in plan) return { reply: `Approved ${runId}. ${plan.wait}`, did: `review ${runId} → post (waiting for the other part)` };
      return { reply: `Approved ${runId}. Every part is approved: queuing ${plan.runs.map((x, i) => `Part ${i + 1} (${x})`).join(", then ")} in the next free slots; I'll confirm in a few minutes.`,
        did: `review ${runId} → post (all parts)`, publish: runId };
    }
    const replies: Record<string, string> = {
      post: `Approved ${runId} ("${run.topic.title}"). Queuing it on TikTok, Instagram and YouTube now; I'll message you what Buffer says in a few minutes.`,
      redo: `Okay, ${runId} is scrapped and the topic is free again. Lesson saved: "${text}". Send "make" to write a fresh one now.`,
      kill: `Killed ${runId} and dropped the topic. Lesson saved: "${text}".`,
    };
    return { reply: replies[action], did: `review ${runId} → ${action}`, ...(action === "post" ? { publish: runId } : {}) };
  } catch (e) {
    return { reply: `That didn't work: ${(e as Error).message.slice(0, 200)}`, did: `error: ${(e as Error).message}` };
  }
}

/**
 * A failed video has no video to approve or edit, but Adonis still wants it fixed (2 Dec: "redo" said "left it
 * alone", "edit" said "send redo": a loop). redo/edit/retry → write the SAME topic again from scratch now (his words
 * become a lesson the writer reads); kill → never make that topic again.
 */
async function failedRun(store: Store, run: KobiReport, action: string, text: string | undefined, dispatch: NonNullable<CommandDeps["dispatch"]>, now: Date): Promise<CommandResult> {
  const t = run.topic, why = run.failure ? ` (it failed: ${run.failure.replace(/\s+/g, " ").slice(0, 140)})` : "";
  const lesson = text?.trim() ? (store.appendLesson({ date: now.toISOString().slice(0, 10), runId: run.id, pillar: "kobi", status: "lesson", reason: text.trim() }), ` Lesson saved: "${text.trim()}".`) : "";
  const topics = new Topics(store.root);
  if (action === "kill") {
    topics.record({ id: t.id, title: t.title, kind: t.kind, ...(t.pillar ? { pillar: t.pillar } : {}) } as Topic, run.id, "killed", now);
    return { reply: `Dropped "${t.title}" for good: it won't be made again.${lesson}`, did: `failed ${run.id} → topic killed` };
  }
  // a failed Part 2 while Part 1 is still good: remake only Part 2, continuing from Part 1 (not the whole topic)
  const series = (run as KobiReport & { series?: SeriesInfo }).series;
  if (series && series.part > 1) {
    const live = seriesMembers(store, series.group);
    if ([...Array(series.part - 1)].every((_, i) => live.has(i + 1)) && !live.has(series.part)) {
      await dispatch("kobi.yml", { topic: run.id });
      return { reply: `Remaking only Part ${series.part} of "${t.title}" now${why}, continuing from Part ${series.part - 1} (${live.get(series.part - 1)!.id}, kept as it is).${lesson} It comes back here in about 15 min.`,
        did: `failed ${run.id} → remake Part ${series.part} only` };
    }
  }
  if (t.kind !== "evergreen") return { reply: `${run.id} was a news topic, and news can't be remade later. Send "make" for a new video.${lesson}`, did: `failed ${run.id}: trending, not remade` };
  if (topics.log().done.some((d) => d.id === t.id && d.status === "killed")) return { reply: `"${t.title}" was dropped with kill, so I won't make it again. Send "make" for a new video.`, did: `failed ${run.id}: topic killed` };
  if (topics.usedIds().has(t.id)) return { reply: `"${t.title}" already has a newer video, so I won't make it again. Send "status" to see what's waiting.`, did: `failed ${run.id}: topic already made` };
  await dispatch("kobi.yml", { topic: t.id });
  return { reply: `Remaking "${t.title}" from a fresh script now${why}.${lesson} It comes back here in about 15 min.`, did: `failed ${run.id} → remake topic ${t.id}` };
}

function describe(i: Intent, runs: KobiReport[]): string {
  const title = runs.find((r) => r.id === i.runId)?.topic.title;
  const what = { post: "approve", edit: "edit", redo: "redo (fresh script)", kill: "kill (drop video + topic)" }[i.action as string] ?? i.action;
  return `${what} ${i.runId}${title ? ` ("${title}")` : ""}${i.text ? `: "${i.text}"` : ""}`;
}

function statusText(runs: KobiReport[], only?: string, links?: { repo?: string; now: Date }): string {
  const all = only ? runs.filter((r) => r.id === only) : runs.filter((r) => r.status === "awaiting-review").reverse(); // newest first
  if (!all.length) return only ? `I can't find ${only}.` : "Nothing is waiting for review.";
  const show = all.slice(0, 10), link = (r: KobiReport) => (links && hasMedia(r, links.now) && videoLink(r.id, links.repo) ? `\n  ${videoLink(r.id, links.repo)}` : "");
  return (only ? "" : `Waiting for you: ${all.length}. Reply e.g. "post ${all[0].id}".\n`) + show.map((r) => `• ${r.id}: ${r.topic.title} (${r.status}${r.judge?.status === "scored" ? `, judge ${r.judge.average}/5` : ""})${link(r)}`).join("\n") + (all.length > show.length ? `\n…and ${all.length - show.length} older.` : "");
}

/** The numbering of the last "queue" list (so "drop 3" means the 3 he saw), and the last drop (for "undo"). */
const QUEUE = "memory/wa-queue.json";
type QueueMemo = { at: string; ids: string[]; lastDrop?: { line: string; at: number; title: string } };

/**
 * The topic queue in the order videos will be made (Topics.upcoming: pinned topics, then one per pillar in turn,
 * the same order pick() uses). Numbered, and the numbering is saved for drop/move/next.
 */
export function queueText(store: Store, runs: KobiReport[] = listRuns(store), head = "Next videos, in order (2 a day):"): string {
  const T = new Topics(store.root);
  let next, all;
  // today's slots, as the run sees them (kobi.ts madeToday): the 1st video of the day prefers ~1 min, the 2nd short
  const sched = store.readJson<{ kobi: { schedule?: { lengths?: ("long" | "short")[]; timezone?: string } } }>("config/harness.json").kobi.schedule;
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: sched?.timezone ?? "Africa/Lagos" }), today = day(new Date());
  const made = runs.filter((r) => !r.editOf && !(r as { restyleOf?: unknown }).restyleOf && r.status !== "failed" && r.createdAt && day(new Date(r.createdAt)) === today).length;
  try { all = T.evergreen(); next = T.upcoming(8, { lengths: sched?.lengths ?? ["long", "short"], made }); } catch { return "I can't read the topic list (knowledge/topics/evergreen.md) right now."; }
  if (!next.length) return "The topic queue is empty. Send a screenshot or \"topic: …\" to add one.";
  const used = T.usedIds(), pins = new Set(T.pinned(all));
  const memo = readOr<QueueMemo | null>(store, QUEUE, null);
  store.writeJson(QUEUE, { ...(memo ?? {}), at: new Date().toISOString(), ids: next.map((t) => t.id) });
  const tag = (t: EvergreenTopic) => ` (${t.format === "parts" ? "2 parts, ~1 min each" : `${t.format ? `${t.format}, ` : ""}${lengthOf(t) === "long" ? "~1 min" : "30–45 s"}`})`;
  const pillars = [...new Set(all.map((t) => t.pillar ?? "general"))].map((p) => [p, all.filter((t) => (t.pillar ?? "general") === p && !used.has(t.id)).length] as const).filter(([, n]) => n);
  const waiting = runs.filter((r) => r.status === "awaiting-review");
  const rest = T.restingIds(), resting = all.filter((t) => rest.has(t.id) && !pins.has(t.id)).map((t) => t.title);
  const ideas = new Scout(store.root).log().batch?.ideas.length ?? 0;
  return [
    head, ...next.map((t, i) => `${i + 1}. ${t.title}${tag(t)} [${t.pillar ?? "general"}]${pins.has(t.id) ? " (pinned)" : ""}`), "",
    `${pillars.reduce((n, [, k]) => n + k, 0)} topics left: ${pillars.map(([p, n]) => `${p} ${n}`).join(", ")}.`,
    resting.length ? `Resting a few days after failing twice: ${resting.join(", ")}.` : "",
    waiting.length ? `Waiting for your review: ${waiting.map((r) => r.id).join(", ")}.` : "",
    ideas ? `${ideas} topic idea${ideas > 1 ? "s" : ""} waiting for "add"/"skip" (send "ideas").` : "",
    `Change it: drop 3 · move 3 up · move 3 down · next 3 (make it the very next video) · undo`,
  ].filter(Boolean).join("\n");
}

/** drop / move up / move down / next / undo, on the numbers of the last "queue" list (or a topic id). */
function queueEdit(store: Store, runs: KobiReport[], intent: Intent, now: Date): CommandResult {
  const T = new Topics(store.root), memo = readOr<QueueMemo | null>(store, QUEUE, null);
  if (intent.action === "undo") {
    if (!memo?.lastDrop) return { reply: "There's no dropped topic to bring back.", did: "undo: nothing" };
    if (!T.restore(memo.lastDrop)) return { reply: `"${memo.lastDrop.title}" is already back in the queue.`, did: "undo: already there" };
    store.writeJson(QUEUE, { ...memo, lastDrop: undefined });
    return { reply: queueText(store, runs, `Brought back "${memo.lastDrop.title}".\n\nNext videos, in order:`), did: `undo drop ${memo.lastDrop.title}` };
  }
  const ref = intent.text;
  // numbers mean the last list he saw (if it's under a day old), else today's order
  const fresh = memo && now.getTime() - Date.parse(memo.at) < 24 * 3600_000 ? memo.ids : T.upcoming(8).map((t) => t.id);
  const id = /^\d+$/.test(ref) ? fresh[Number(ref) - 1] : ref;
  const t = id ? T.evergreen().find((x) => x.id === id) : undefined;
  if (!t) return { reply: /^\d+$/.test(ref) ? `There's no ${ref} in the queue list. Send "queue" to see the numbers.` : `I can't find a topic called "${ref}". Send "queue" to see the numbers.`, did: `queue edit: unknown ${ref}` };
  if (T.usedIds().has(t.id)) return { reply: `"${t.title}" already has a video, so it's not in the queue any more.`, did: "queue edit: already made" };
  if (intent.action === "drop") {
    const d = T.drop(t.id)!;
    store.writeJson(QUEUE, { ...(memo ?? { ids: [] }), at: now.toISOString(), lastDrop: { ...d, title: t.title } });
    return { reply: queueText(store, runs, `Dropped "${t.title}". (Changed your mind? Send "undo".)\n\nNext videos, in order:`), did: `drop ${t.id}` };
  }
  if (intent.action === "next") {
    T.setPinned([t.id, ...T.pinned().filter((x) => x !== t.id)]);
    return { reply: queueText(store, runs, `"${t.title}" is now the very next video.\n\nNext videos, in order:`), did: `pin ${t.id}` };
  }
  const passed = T.move(t.id, intent.action === "move-up" ? "up" : "down");
  if (!passed) return { reply: `"${t.title}" is already ${intent.action === "move-up" ? "first" : "last"} in its group (${t.pillar}). To make it the very next video, send "next ${ref}".`, did: "move: at the edge" };
  return { reply: queueText(store, runs, `Moved "${t.title}" ${intent.action === "move-up" ? "ahead of" : "behind"} "${passed.title}" (both ${t.pillar}).\n\nNext videos, in order:`), did: `move ${t.id} ${intent.action}` };
}

export function listRuns(store: Store): KobiReport[] {
  const dir = store.p("runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /^vid_\d+$/.test(n) && existsSync(store.p(`runs/${n}/report.json`)))
    .sort().map((n) => store.readJson<KobiReport>(`runs/${n}/report.json`)).filter((r) => r.project === "kobi");
}

function readPending(store: Store, now: Date): Pending | null {
  const p = readOr<Pending | null>(store, PENDING, null);
  if (!p || now.getTime() - new Date(p.at).getTime() > PENDING_MINUTES * 60_000) return null;
  return p;
}
const writePending = (store: Store, p: Pending) => store.writeJson(PENDING, p);
const clearPending = (store: Store) => store.writeJson(PENDING, null);

// ---------------------------------------------------------------- questions ("ask" mode)

/** Read-only picture of the harness for answering questions. Everything here is already in the repo. */
export function snapshot(store: Store, runs: KobiReport[], now: Date): string {
  const lines: string[] = [`Today: ${now.toISOString().slice(0, 10)}`, "", "VIDEOS (newest last; approved = he replied post; nothing auto-publishes yet):"];
  for (const r of runs) {
    const j = r.judge?.status === "scored" ? `, judge ${r.judge.average}/5` : "";
    lines.push(`• ${r.id} [${r.status}] "${r.topic.title}" (${r.topic.pillar ?? r.topic.kind}, ${r.createdAt.slice(0, 10)}${j}${r.look ? `, ${r.look} look` : ""}${r.editOf ? `, edit of ${r.editOf.runId}` : ""})` +
      (r.failure ? `\n  failed because: ${r.failure.slice(0, 160)}` : "") + (r.decision?.reason ? `\n  his reason: ${r.decision.reason.slice(0, 120)}` : "") +
      (r.publish?.posts.length ? `\n  platforms: ${r.publish.posts.map((p) => `${p.service} ${p.status}${p.link ? ` ${p.link}` : ""}${p.dueAt && p.status === "scheduled" ? ` (due ${p.dueAt.slice(0, 16)}Z)` : ""}${p.error ? ` [${p.error.slice(0, 80)}]` : ""}`).join("; ")}` : ""));
  }
  if (!runs.length) lines.push("• none yet");
  // counted by code so the model never has to count (it miscounted failed runs as videos in a live test)
  const by = new Map<string, number>();
  for (const r of runs) by.set(r.status, (by.get(r.status) ?? 0) + 1);
  lines.push(`TOTALS (use these, don't count yourself): ${runs.length} runs; ${[...by].map(([k, v]) => `${v} ${k}`).join(", ") || "none"}. ` +
    `Finished videos (not failed): ${runs.filter((r) => r.status !== "failed").length}. Approved: ${by.get("approved") ?? 0}. ` +
    `Queued on Buffer: ${runs.filter((r) => r.publish?.posts.some((p) => p.postId)).length}. Live on at least one platform: ${runs.filter((r) => r.publish?.posts.some((p) => p.status === "sent")).length}.`);
  try {
    const t = new Topics(store.root), used = t.usedIds(), all = t.evergreen();
    lines.push("", "TOPIC QUEUE (pillars in the order they go next; inside a pillar, top = next):");
    for (const p of t.pillarOrder(all)) {
      const left = all.filter((x) => x.pillar === p && !used.has(x.id));
      lines.push(`• ${p}: ${left.length} left${left.length ? ` (next: ${left.slice(0, 3).map((x) => `"${x.title}"${x.format === "list" ? " [list]" : ""}`).join(", ")})` : ""}`);
    }
  } catch { /* no topic file */ }
  const scout = new Scout(store.root), log = scout.log();
  if (log.batch?.ideas.length) {
    lines.push("", `TOPIC IDEAS WAITING FOR HIS ANSWER (from ${log.batch.at.slice(0, 10)}):`);
    for (const i of log.batch.ideas) lines.push(`${i.n}) "${i.title}" (${i.pillar}${i.list ? ", list" : ""}, save score ${i.save}/5)\n   angle: ${i.angle}\n   why: ${i.why}\n   source: ${i.url}`);
    for (const a of log.batch.asked ?? []) lines.push(`also asked by people: "${a.title}" (${a.where}, ${a.engagement})`);
  } else lines.push("", "TOPIC IDEAS WAITING: none");
  lines.push(`Scout: last ran ${log.lastScoutAt?.slice(0, 10) ?? "never"}; ${scout.due(now).why}.`);
  let lessons = "";
  try { lessons = store.recentLessons(5); } catch { /* no lessons yet */ }
  if (lessons) lines.push("", "RECENT LESSONS (rules every video follows):", lessons);
  lines.push("", "COMMANDS HE CAN SEND:", HELP);
  return lines.join("\n");
}

/** One model call: a plain-words answer from the snapshot. null if no model answers. */
export async function answerQuestion(llm: LlmClient, store: Store, question: string, runs: KobiReport[], now: Date): Promise<string | null> {
  try {
    const c = await llm.complete({ role: "worker", temperature: 0.3, maxTokens: 1200, messages: [
      { role: "system", content: store.readText("prompts/wa-ask.md") },
      { role: "user", content: `SNAPSHOT:\n${snapshot(store, runs, now)}\n\nHIS MESSAGE:\n${question}\n\nReturn the JSON.` },
    ] });
    const a = String((extractJson(c.text) as { answer?: unknown })?.answer ?? "").trim();
    return a ? a.slice(0, 1500) : null;
  } catch {
    return null;
  }
}

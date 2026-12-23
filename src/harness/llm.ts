/**
 * llm.ts — one OpenAI-compatible chat client for OpenRouter, Groq and Gemini.
 *
 * Why no SDK: all three speak the same /chat/completions shape, and a plain fetch keeps the
 * fallback logic visible. For each call we walk the role's provider list, then each provider's
 * model list, and move on when a model is rate-limited (429), missing (404), erroring (5xx)
 * or times out. A provider with no API key set is skipped, so the harness runs with any subset.
 */

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * A provider's base URL with ${VARS} filled from the environment (Cloudflare puts the account id in the URL), or
 * undefined while one is missing: that provider is then skipped, like one without a key.
 */
export function baseUrlOf(p: { baseUrl: string }, env: Record<string, string | undefined>): string | undefined {
  let missing = false;
  const url = p.baseUrl.replace(/\$\{([A-Z0-9_]+)\}/g, (_, v: string) => env[v] ?? ((missing = true), ""));
  return missing ? undefined : url.replace(/\/$/, "");
}

export type ProviderConfig = {
  baseUrl: string; keyEnv: string; models: string[];
  /** extra request headers (GitHub Models wants its API headers) */
  headers?: Record<string, string>;
  /**
   * Biggest prompt this provider's free tier accepts, in tokens (Groq free: 8,000 per minute, and a bigger prompt
   * is refused with HTTP 413). A bigger prompt is shrunk with the caller's `fit` (a shorter source text), or the
   * provider is skipped without spending a call.
   */
  maxPromptTokens?: number;
  /** Cap on the answer length asked of this provider (small free windows count it too); the caller's maxTokens otherwise. */
  maxOutputTokens?: number;
  /** Models that can read images (calls with `images`); without it the provider isn't used for those calls. */
  visionModels?: string[];
};
/** A picture for a "vision" call (WhatsApp screenshots): sent as a data URL in the last user message. */
export type ImageInput = { mime: string; base64: string };
export type Role = "worker" | "judge" | "vision";
export type HarnessConfig = {
  providers: Record<string, ProviderConfig>;
  roles: Record<"worker" | "judge", string[]> & { vision?: string[] };
  limits: { workerAttempts: number; judgeRewrites: number; maxLlmCallsPerRun: number; requestTimeoutMs: number };
  judge: { minAverage: number; minEach: number };
  render: { minSeconds: number; maxSeconds: number };
  music: { default: string | null; gainDb: number };
  voice: import("./voice.ts").VoiceConfig;
};

export type Completion = { text: string; provider: string; model: string };
export type Attempt = { provider: string; model: string; status: string };

export class LlmBudgetError extends Error {}
export class AllProvidersFailedError extends Error {
  constructor(public attempts: Attempt[]) {
    super(`all providers failed: ${attempts.map((a) => `${a.provider}/${a.model}=${a.status}`).join(", ")}`);
  }
}

type FetchLike = typeof fetch;

export class LlmClient {
  calls = 0;
  log: Attempt[] = [];
  /**
   * Models known to be unavailable in this run, until when (ms; Infinity = the whole run). 3 Dec (vid_0032): 18 of 30
   * calls went to Gemini models that had already said "daily quota used up" or "high demand", and the run ran out of
   * calls before its fact-check. A daily quota → skipped for the run; a per-minute quota, or busy (503) twice → 60 s,
   * so a later "wait and try again" still gets a fresh try. Skipping costs no call.
   */
  private down = new Map<string, number>();
  private busy = new Map<string, number>();
  private gone = new Set<string>();

  constructor(
    private cfg: HarnessConfig,
    private env: Record<string, string | undefined> = process.env,
    private fetchImpl: FetchLike = fetch,
    /** waits before a retry after "try again in N s" (tests pass a no-op) */
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private clock: () => number = () => Date.now(),
  ) {}

  /** Providers usable right now for a role (key present). */
  /**
   * One line per model call on GitHub Actions, as it happens (6 Dec: two runs were killed at the 40-minute limit
   * with an empty log, because the run only prints its report at the end, so nobody could see what was slow).
   */
  private progress(role: string, provider: string, model: string, status: string, began: number) {
    if (this.env.GITHUB_ACTIONS) console.error(`[llm ${this.calls}] ${role} ${provider}/${model}: ${status.replace(/\s+/g, " ")} (${Math.round((this.clock() - began) / 1000)} s)`);
  }

  available(role: Role): string[] {
    return (this.cfg.roles[role] ?? []).filter((p) => this.cfg.providers[p] && this.env[this.cfg.providers[p].keyEnv] && baseUrlOf(this.cfg.providers[p], this.env));
  }

  async complete(opts: {
    role: Role;
    /** pictures for the model to look at (only providers with visionModels are asked) */
    images?: ImageInput[];
    messages: ChatMessage[];
    temperature?: number;
    maxTokens?: number;
    /** Answer allowance for providers WITHOUT a small per-minute window (no maxPromptTokens): room for thinking models. */
    roomToThink?: number;
    /** Providers to skip (e.g. the judge must not be the worker's provider). */
    avoid?: string[];
    /**
     * For providers with a small `maxPromptTokens`: return a smaller version of the messages that fits in
     * `maxChars` (e.g. the same prompt with a shorter source), or undefined when it can't shrink that far.
     */
    fit?: (maxChars: number) => ChatMessage[] | undefined;
  }): Promise<Completion> {
    const attempts: Attempt[] = [];
    let order = this.available(opts.role).filter((p) => !(opts.avoid ?? []).includes(p));
    // If avoiding leaves nothing, fall back to any available provider rather than failing the run.
    if (order.length === 0) order = this.available(opts.role);
    if (order.length === 0) throw new AllProvidersFailedError([{ provider: "-", model: "-", status: "no API keys set" }]);

    for (const name of order) {
      const p = this.cfg.providers[name];
      let messages = opts.messages;
      if (p.maxPromptTokens) {
        const maxChars = Math.floor(p.maxPromptTokens * CHARS_PER_TOKEN);
        if (promptChars(messages) > maxChars) messages = opts.fit?.(maxChars) ?? [];
        if (!messages.length || promptChars(messages) > maxChars) {
          const a = { provider: name, model: "-", status: `skipped: prompt ~${Math.round(promptChars(opts.messages) / CHARS_PER_TOKEN)} tokens, this free tier takes ${p.maxPromptTokens}` };
          attempts.push(a);
          this.log.push(a);
          continue;
        }
      }
      const models = opts.images?.length ? p.visionModels ?? [] : p.models;
      for (const model of models) {
        const key = `${name}/${model}`, until = this.down.get(key);
        if (until !== undefined && this.clock() < until) {
          const a = { provider: name, model, status: this.gone.has(key) ? "skipped: this model answered 404 earlier in this run" : until === Infinity ? "skipped: daily quota used up earlier in this run" : "skipped: busy or rate-limited a moment ago" };
          attempts.push(a);
          this.log.push(a);
          continue;
        }
        if (this.calls >= this.cfg.limits.maxLlmCallsPerRun)
          throw new LlmBudgetError(`LLM call budget (${this.cfg.limits.maxLlmCallsPerRun}) used up for this run`);
        this.calls++;
        const began = this.clock();
        let status = await this.tryOnce(name, p, model, { ...opts, messages }).catch((e: Error) => ({ error: e.message }));
        // Groq's per-minute window: "Please try again in 14.05s". A short wait beats losing the model for this call.
        const wait = "error" in status && /^HTTP 429/.test(status.error) ? /try again in (\d+(?:\.\d+)?)s/i.exec(status.error) : null;
        if (wait && "error" in status && Number(wait[1]) <= 30 && this.calls < this.cfg.limits.maxLlmCallsPerRun) {
          const a = { provider: name, model, status: `${status.error.slice(0, 60)}… waited ${Math.ceil(Number(wait[1]))} s` };
          attempts.push(a);
          this.log.push(a);
          await this.sleep(Math.ceil(Number(wait[1]) * 1000) + 1000);
          this.calls++;
          status = await this.tryOnce(name, p, model, { ...opts, messages }).catch((e: Error) => ({ error: e.message }));
        }
        if ("text" in status) {
          this.busy.delete(key);
          const a = { provider: name, model: status.model, status: "ok" };
          attempts.push(a);
          this.log.push(a);
          this.progress(opts.role, name, model, "ok", began);
          return { text: status.text, provider: name, model: status.model };
        }
        const a = { provider: name, model, status: status.error };
        attempts.push(a);
        this.log.push(a);
        this.progress(opts.role, name, model, status.error.slice(0, 90), began);
        if (/\[daily quota\]/.test(status.error)) this.down.set(key, Infinity);
        // 402 = the month's free credit is spent (Vercel, Mistral), 401/403 = the key or model isn't allowed: not worth asking again this run
        else if (/^HTTP 40[123]\b/.test(status.error)) this.down.set(key, Infinity);
        // 404 = the model is gone; asking again only burns the run's calls (21 Dec: 5-6 of 30 calls per run)
        else if (/^HTTP 404/.test(status.error)) { this.down.set(key, Infinity); this.gone.add(key); }
        else if (/^HTTP 429/.test(status.error) && /exceeded your current quota/i.test(status.error)) this.down.set(key, this.clock() + 60_000);
        // no answer in time costs 3 minutes: rest it 10 minutes and use the next model (23 Dec: one judge hung 7 times = 21 minutes)
        else if (/^HTTP 0 timeout/.test(status.error)) this.down.set(key, this.clock() + 600_000);
        else if (/^HTTP 503/.test(status.error)) {
          const n = (this.busy.get(key) ?? 0) + 1;
          this.busy.set(key, n);
          // twice busy = rest 1 minute; busy again after that = 5 minutes (22 Dec: Gemini was overloaded for an hour and
          // the same models were asked 14 times in one run, half of its 30 calls)
          if (n >= 2) this.down.set(key, this.clock() + (n === 2 ? 60_000 : 300_000));
        }
      }
    }
    throw new AllProvidersFailedError(attempts);
  }

  private async tryOnce(
    name: string,
    p: ProviderConfig,
    model: string,
    opts: { messages: ChatMessage[]; temperature?: number; maxTokens?: number; roomToThink?: number; images?: ImageInput[] },
  ): Promise<{ text: string; model: string } | { error: string }> {
    const body: Record<string, unknown> = {
      model,
      messages: withImages(opts.messages, opts.images),
      temperature: opts.temperature ?? 0.7,
      // roomToThink: a bigger allowance for providers without a small per-minute window (thinking models spend
      // most of it thinking); a provider with maxPromptTokens keeps the caller's maxTokens, so prompt + answer fit
      max_tokens: Math.min(p.maxPromptTokens ? opts.maxTokens ?? 4000 : Math.max(opts.maxTokens ?? 4000, opts.roomToThink ?? 0), p.maxOutputTokens ?? Infinity),
      response_format: { type: "json_object" },
    };
    let res = await this.post(p, body);
    // Some free models reject response_format; retry once without it (we parse JSON ourselves anyway).
    if (res.status === 400 && /response_format|json/i.test(res.text)) {
      delete body.response_format;
      res = await this.post(p, body);
    }
    if (res.status !== 200) {
      // a 429 says when to try again ("Please try again in 14.05s"); keep that part of the message
      const again = res.status === 429 ? / Please try again in [\d.]+s/i.exec(res.text)?.[0] ?? "" : "";
      // Gemini names the quota it hit ("…PerDay…" vs "…PerMinute…") far past the 120 characters kept below
      const daily = res.status === 429 && /per ?day/i.test(res.text) ? " [daily quota]" : "";
      return { error: `HTTP ${res.status}${res.text ? ` ${res.text.slice(0, 120)}${again}` : ""}${daily}` };
    }
    let json: { model?: string; choices?: { message?: { content?: string | null }; finish_reason?: string }[]; error?: { message?: string } };
    try {
      json = JSON.parse(res.text);
    } catch {
      return { error: `non-JSON response: ${res.text.replace(/\s+/g, " ").slice(0, 160)}` };
    }
    if (json.error) return { error: `provider error: ${json.error.message ?? "unknown"}` };
    const text = json.choices?.[0]?.message?.content;
    // 30 Nov (vid_0016): Gemini's thinking used up max_tokens and every draft ended mid-JSON. A cut-off answer is
    // useless, so try the next model instead of spending a writer attempt on it. Checked BEFORE "empty" (3 Dec): a
    // thinking model that spends the whole allowance thinking returns no text at all, and was logged as "empty
    // completion", which hid why five judge models in a row gave nothing.
    if (json.choices?.[0]?.finish_reason === "length") return { error: `answer cut off at max_tokens (${body.max_tokens})${text?.trim() ? "" : ", nothing written: it spent them all thinking"}` };
    if (!text || !text.trim()) return { error: "empty completion" };
    return { text, model: json.model ?? model };
  }

  private async post(p: ProviderConfig, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.limits.requestTimeoutMs);
    try {
      const res = await this.fetchImpl(`${baseUrlOf(p, this.env)}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.env[p.keyEnv]}`,
          // OpenRouter attribution headers (optional, harmless elsewhere)
          "HTTP-Referer": "https://github.com/adonishdi99-ops/harness",
          "X-Title": "adonisbuilds promo harness",
          ...(p.headers ?? {}),
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      return { status: 0, text: (e as Error).name === "AbortError" ? "timeout" : (e as Error).message };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** OpenAI-style multimodal content: the last user message becomes [text, image, image…]. */
function withImages(messages: ChatMessage[], images?: ImageInput[]): unknown[] {
  if (!images?.length) return messages;
  const last = messages.map((m) => m.role).lastIndexOf("user");
  return messages.map((m, i) => i !== last ? m : { role: m.role, content: [
    { type: "text", text: m.content },
    ...images.map((im) => ({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.base64}` } })),
  ] });
}

/**
 * Prompt size → tokens. Measured on Groq 30 Nov: our prompt files are 2.9–3.8 characters per token (the hashtag
 * list is densest). 3.2 errs on the safe side, so an estimate under the limit really is under it.
 */
export const CHARS_PER_TOKEN = 3.2;
export const promptChars = (m: ChatMessage[]) => m.reduce((n, x) => n + x.content.length, 0);

/**
 * A `fit` for prompts that quote one long source text: first drop the `drop` texts (parts the model can do
 * without, e.g. the example draft once it has its own draft to fix), then cut the source so the whole prompt fits,
 * ending with a note so the model knows the page went on. Below `minChars` of source the video would be written
 * from too little, so it gives up (undefined) and the provider is skipped. Shorter source = fewer facts available,
 * never wrong ones; the fact-check still compares every claim with the FULL source.
 */
export function fitBySource(messages: ChatMessage[], source: string | undefined, opts: { minChars?: number; drop?: string[] } = {}): (maxChars: number) => ChatMessage[] | undefined {
  return (maxChars) => {
    if (!source) return undefined;
    let out = messages;
    for (const d of opts.drop ?? []) {
      if (promptChars(out) <= maxChars) break;
      out = out.map((m) => (!d || !m.content.includes(d) ? m
        : m.content === d ? { ...m, content: "(an earlier version, left out to save space)" } : { ...m, content: m.content.replace(d, () => "") }));
    }
    if (promptChars(out) <= maxChars) return out;
    const keep = source.length - (promptChars(out) - maxChars) - 80;
    if (keep < (opts.minChars ?? 3000)) return undefined;
    const short = `${source.slice(0, keep)}\n[… the page goes on; only the part above was given to you]`;
    let done = false;
    out = out.map((m) => {
      if (done || !m.content.includes(source)) return m;
      done = true;
      return { ...m, content: m.content.replace(source, () => short) };
    });
    return done ? out : undefined;
  };
}

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter around it). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  if (start < 0) throw new Error("no JSON object in reply");
  // Walk braces to find the matching end, ignoring braces inside strings.
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < candidate.length; i++) {
    const c = candidate[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return JSON.parse(candidate.slice(start, i + 1));
    }
  }
  throw new Error("unterminated JSON object in reply");
}

/**
 * llm.ts — one OpenAI-compatible chat client for OpenRouter, Groq and Gemini.
 *
 * Why no SDK: all three speak the same /chat/completions shape, and a plain fetch keeps the
 * fallback logic visible. For each call we walk the role's provider list, then each provider's
 * model list, and move on when a model is rate-limited (429), missing (404), erroring (5xx)
 * or times out. A provider with no API key set is skipped, so the harness runs with any subset.
 */

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ProviderConfig = { baseUrl: string; keyEnv: string; models: string[]; /** extra request headers (GitHub Models wants its API headers) */ headers?: Record<string, string> };
export type HarnessConfig = {
  providers: Record<string, ProviderConfig>;
  roles: Record<"worker" | "judge", string[]>;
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

  constructor(
    private cfg: HarnessConfig,
    private env: Record<string, string | undefined> = process.env,
    private fetchImpl: FetchLike = fetch,
  ) {}

  /** Providers usable right now for a role (key present). */
  available(role: "worker" | "judge"): string[] {
    return this.cfg.roles[role].filter((p) => this.cfg.providers[p] && this.env[this.cfg.providers[p].keyEnv]);
  }

  async complete(opts: {
    role: "worker" | "judge";
    messages: ChatMessage[];
    temperature?: number;
    maxTokens?: number;
    /** Providers to skip (e.g. the judge must not be the worker's provider). */
    avoid?: string[];
  }): Promise<Completion> {
    const attempts: Attempt[] = [];
    let order = this.available(opts.role).filter((p) => !(opts.avoid ?? []).includes(p));
    // If avoiding leaves nothing, fall back to any available provider rather than failing the run.
    if (order.length === 0) order = this.available(opts.role);
    if (order.length === 0) throw new AllProvidersFailedError([{ provider: "-", model: "-", status: "no API keys set" }]);

    for (const name of order) {
      const p = this.cfg.providers[name];
      for (const model of p.models) {
        if (this.calls >= this.cfg.limits.maxLlmCallsPerRun)
          throw new LlmBudgetError(`LLM call budget (${this.cfg.limits.maxLlmCallsPerRun}) used up for this run`);
        this.calls++;
        const status = await this.tryOnce(name, p, model, opts).catch((e: Error) => ({ error: e.message }));
        if ("text" in status) {
          const a = { provider: name, model: status.model, status: "ok" };
          attempts.push(a);
          this.log.push(a);
          return { text: status.text, provider: name, model: status.model };
        }
        const a = { provider: name, model, status: status.error };
        attempts.push(a);
        this.log.push(a);
      }
    }
    throw new AllProvidersFailedError(attempts);
  }

  private async tryOnce(
    name: string,
    p: ProviderConfig,
    model: string,
    opts: { messages: ChatMessage[]; temperature?: number; maxTokens?: number },
  ): Promise<{ text: string; model: string } | { error: string }> {
    const body: Record<string, unknown> = {
      model,
      messages: opts.messages,
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxTokens ?? 4000,
      response_format: { type: "json_object" },
    };
    let res = await this.post(p, body);
    // Some free models reject response_format; retry once without it (we parse JSON ourselves anyway).
    if (res.status === 400 && /response_format|json/i.test(res.text)) {
      delete body.response_format;
      res = await this.post(p, body);
    }
    if (res.status !== 200) return { error: `HTTP ${res.status}${res.text ? ` ${res.text.slice(0, 120)}` : ""}` };
    let json: { model?: string; choices?: { message?: { content?: string | null } }[]; error?: { message?: string } };
    try {
      json = JSON.parse(res.text);
    } catch {
      return { error: `non-JSON response: ${res.text.replace(/\s+/g, " ").slice(0, 160)}` };
    }
    if (json.error) return { error: `provider error: ${json.error.message ?? "unknown"}` };
    const text = json.choices?.[0]?.message?.content;
    if (!text || !text.trim()) return { error: "empty completion" };
    return { text, model: json.model ?? model };
  }

  private async post(p: ProviderConfig, body: Record<string, unknown>): Promise<{ status: number; text: string }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.limits.requestTimeoutMs);
    try {
      const res = await this.fetchImpl(`${p.baseUrl.replace(/\/$/, "")}/chat/completions`, {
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

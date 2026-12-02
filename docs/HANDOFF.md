# Handoff: Kobi Explains harness (state on 2026-12-01, 00:45 Lagos)

Read this first, then `CLAUDE.md` (the rules) and `README.md` (setup and files). The day-by-day reasoning behind
decisions is in `docs/handoff-history-2026-11.md`.

**Who:** Adonis (Lagos, WAT = UTC+1). He learns from this code: explain what you change and why, propose before
building, report exactly what was tested (real model calls vs the `fake.ts` script). He reviews and gives commands
from his phone over WhatsApp.

**What:** "Kobi Explains", short vertical explainer videos (a cartoon dev, Kobi, explains one practical thing to
vibe coders and new developers). Free LLMs write, code checks everything, Remotion renders, Gemini voices, Adonis
approves on WhatsApp, Buffer posts to TikTok, Instagram and YouTube for a **US audience**. X is NOT auto-posted
(Adonis uses X for his own promo; drafts still write an X caption for him).

## The pipeline (all on GitHub Actions; repo is PRIVATE)

```
Vercel Cron 09:23 + 14:23 Lagos ─► kobi.yml (scheduled=true) ─► "is a video due?" (kobi-due)
   │                                   no → stop (~30 s)    yes ↓
   │   topic (pillar rotation, sources fetched) → writer (free LLM) → checks E1–E10 (errors back to writer)
   │   → judge (7 scores, avg ≥ 4, accuracy ≥ 4) + fact-check (claims vs sources, command lab) → rewrites
   │   → Gemini voice "Mako" → Remotion render → H1–H3 → WhatsApp alert + preview video
   ├─► publish-status.yml (live links, failures, metrics; deletes temp video files when done)
   └─► topic-scout.yml (morning; acts weekly or when a pillar runs low)

Adonis on WhatsApp: post / redo: why / kill: why / any change in plain words / questions
   post ─► whatsapp-command.yml saves approval ─► publish.yml ─► Vercel Blob (public URL) ─► Buffer:
           one post per channel at the next free slot (14:00 or 19:00 New York) ─► "queued for …" on WhatsApp
```

- **Length by topic (2 Dec):** `lengthOf` in topics.ts: `| long` / `| short` on a topic line wins (after the
  format, e.g. `| countdown short`); else countdowns, two-parters and 4+-source lists ~1 min, the rest 30–45 s.
  The day's slots (1st long, 2nd short) are only a preference: the picker lets one of the 3 closest pillars jump
  the rotation for a topic of the right length. `queue` shows each video's length.
- **Visual phases (2 Dec, from 2 reference videos Adonis sent; plan: 1 layout+Kobi, 2 cards that build, 3 corner
  counter, 4 Kobi acting, 5 transitions/outro). Phase 1 DONE:** Kobi drawn as a Remotion <Img> (inline SVG markup
  was sometimes captured half-painted in parallel renders: single frames with only an arm, or Kobi at an old spot;
  23 flickers in 6 s → 0); caption left-aligned ≤ 2 lines building word by word (≤ 8 words / ~32 chars), one accent
  style; "// 02 · chapter" label + dots; Kobi stays ~full size and fully in frame; hook = a card with a stamp.
- **Style (2 Dec):** writer prompt VOICE has Kobi's personality (relatable moments, one or two dry jokes, no
  chatbot tone); judge "voice" rewards it; E11 rejects chatbot phrases. The writer prompt is now too big for
  Groq's free window (skipped, no wasted call); Gemini → NVIDIA write.
- **Schedule:** `config/harness.json → kobi.schedule` = `{enabled: true, perDay: 2, lengths: ["long","short"],
  timezone: Africa/Lagos}`. The day's 1st video is ~1 min (145–200 words), the 2nd 30–45 s (85–115 words). Edits,
  restyles and failed runs don't count toward perDay. Two-parters are always long.
- **Why Vercel Cron:** GitHub's scheduler fired this repo's crons 8–9 h late or not at all (30 Nov: the 12:23 and
  15:23 runs never ran). `relay/api/cron.ts` + `relay/vercel.json` dispatch the workflows (auth: `CRON_SECRET`,
  a sensitive env var on the Vercel project). GitHub crons in kobi.yml stay as a gated backup.
  **Confirmed firing 1 Dec**: the 08:23Z cron ran at 08:41Z (Hobby plan: any minute within the hour), dispatched
  kobi + publish-status + topic-scout; kobi-due said "today's 2 videos are made" and stopped in 22 s.
- **Why perDay 2:** each video ≈ 20 Actions minutes; private repo = 2,000 free min/month. 4/day ≈ 3,000 with
  everything else. Adonis wanted 4/day: needs the repo public (unlimited minutes; but code, drafts and his WhatsApp
  command history become public) or paid minutes. His decision is pending.
- **Nothing posts without Adonis's `post`** (CLAUDE.md rule). Two-parters post only when both parts are approved.

## Content system

- **Topics:** `knowledge/topics/evergreen.md`, grouped `## pillar: x` (ai-workflow, design, free-tools,
  skills-plugins, after-launch, clients, ship-safe; each has a `> what` line). Least-recently-used pillar goes
  next; order = priority inside a pillar. Line: `- id | title | angle | url [url…] [| list | countdown | parts]`.
  Every URL must load (≥ 800 chars) or the topic waits; `#section` starts at that heading; GitHub repo URLs go
  through the API (archived or no push in a year = refused). Actions → `topics-check` verifies all links.
- **Formats:** `list` (3–5 pick cards named in the sources, E7), `countdown` (5→1, "LAST ONE", best last; judge
  checks the payoff; first one: ai-slop-tells), `parts` (one run makes Part 1 + Part 2; E9; "PART 1 OF 2" badge;
  YouTube "(Part n)"; first one: supabase-rls). Series with episode badges: later.
- **Checks (code, before any voice request):** E1 schema/lengths, E2 structure + one CTA last, E3 numbers only from
  `knowledge/facts.md` (or the sources), E4 keyword in the hook + caption line 1, E5 assets, E7 picks named in sources,
  E8 hashtags (`knowledge/hashtags.md`: TikTok/IG 3–5 incl. a community tag, X 0–2, banned generic tags), E9
  two-parters, E10 word budget + max 28 words a beat, E11 no chatbot phrases ("let's dive in", "game-changer"…). After the voice: V1/V2, E6 pacing; after render: H1–H3.
- **Judge** (`prompts/explainer-judge.md`): hook, clarity, accuracy, voice, visuals, cta, save. Fails closed.
  **Fact-check** (`prompts/fact-check.md`, `src/harness/factcheck.ts`): fails closed.
- **Topic scout** (`src/harness/scout.ts`): Claude Code changelog, Anthropic skills repo, GitHub search, Show HN,
  YouTube Data API (demand signals; `YOUTUBE_API_KEY` set). Reddit: code ready, waiting for Reddit's API approval
  (Adonis hasn't applied). Ideas go to WhatsApp; `add 1 3` / `add all` / `skip` / `ideas`.
- **Visuals:** `src/remotion/explainer/`; looks alternate dark/light per run; WhatsApp "light version" /
  "dark version" re-renders with the same audio. House style: solid colours + one accent, no gradients, no Inter.

## Models and keys (GitHub Secrets unless noted)
- Writer/judge order: gemini (3.6-flash, 3.5-flash, gemma-4-26b-a4b-it, 3.5-flash-lite) → nvidia (kimi-k3.1-pro,
  mistral-large-4-1t-a52b, nemotron-3-ultra-550b-a55b; key added 1 Dec, ~40 req/min, no small prompt limit) → groq (gpt-oss-120b,
  gpt-oss-20b, qwen3.8-27b) → openrouter
  (nemotron-3-ultra-550b-a55b:free, openrouter/free; free = 50 requests/day). Each Gemini model has its own free
  quota; all verified answering by llm-check on 1 Dec. Seen but busy (503): gemini-3.7-flash, gemini-3.8-flash
  (hung 3 min), gemma-4-31b-it. GitHub Models is configured but out of the roles (its endpoint answers a bare "OK"). Scout avoids Gemini
  unless everything else fails. Actions → `llm-check` tests EVERY configured model and lists each key's models
  (input `models` tries extra ones, e.g. `gemini:gemma-...`).
- **Free-tier fitting (30 Nov, `src/harness/llm.ts`):** Groq free = 8,000 tokens/min per model (measured; a bigger
  prompt is HTTP 413). `maxPromptTokens: 6500` in config: the writer's prompt is shrunk to fit (drops the example
  draft and older rejected drafts on retries, then cuts the source text, min 3,000 chars, with a "page goes on"
  note); the judge and fact-check never get a cut source (they'd mark true claims unsupported): Groq is skipped for
  them if too big (their prompts fit so far). Groq's own size estimate is erratic (a 5.8k-token prompt was called
  "9,104"), so the 3 Groq models + falling through matter. 429 "try again in ≤30 s" → wait and retry that model once.
  Writer asks for 8,192 answer tokens (Gemini's thinking counts; 4,000 cut every draft off in vid_0016);
  `maxOutputTokens: 4000` caps Groq and NVIDIA. An answer with finish_reason "length" counts as a failed model.
  Real test 30 Nov: Groq alone wrote a claude-tokens draft that passed E1–E10 in 11 s (2 attempts).
- Voice: Gemini TTS (`gemini-3.8-flash-tts`, voice Mako), free tier **10 requests/day** (resets ~09:00 Lagos).
- Secrets present: GEMINI, GROQ, OPENROUTER, MISTRAL, YOUTUBE_API_KEY, WHATSAPP_TOKEN, WHATSAPP_TO, BUFFER_API_KEY,
  BLOB_READ_WRITE_TOKEN. Vercel project `harness` (root `relay`, prj_IRYjKXwmJT713cSXEtNf11auYDCJ, team
  team_RxARrppY7htvQdbo6AvgkQdR): WHATSAPP_VERIFY_TOKEN, META_APP_SECRET, ALLOWED_FROM, GITHUB_TOKEN, GITHUB_REPO,
  CRON_SECRET, BLOB_READ_WRITE_TOKEN. Blob store `kobi-videos` (public).
- Buffer: org "My organization" (6b0c2ab21e47fc8021a780f2), channels YouTube "Kobi Explains"
  (6b0c33cc8541f09ecbe4c103), TikTok kobiexplains (6b0c319e8541f09ecbe4a3ba), Instagram kobiexplains business
  (6b0c2f0b8541f09ecbe46d9f). Free plan: 3 channels, 10 scheduled posts. Buffer's own queue slots are ignored
  (random Lagos defaults); we schedule exact times (`publish.slots` in `publish.audienceTimezone`).
  Buffer API docs saved at `docs/vendor/buffer-api.txt` (Actions → `buffer-docs` refreshes them).

## WhatsApp (Meta Cloud API test number; app "Harness Agent Employees")
- Alerts use the template `video_ready` (still PENDING at Meta, re-filed as MARKETING) or plain text, which only
  works within 24 h of Adonis's last message to the bot. **If alerts don't arrive, he must message the bot**
  (e.g. `status`). Actions → `whatsapp-setup` shows the template status.
- **Failed videos (2 Dec):** reply `redo` / `retry` / `edit: …` → the same topic is made again from scratch now
  (kobi.yml input `topic`; his words become a lesson); `kill` → topic dropped. Before this the bot looped
  ("send redo" ↔ "left it alone").
- **Screenshot → topic idea (2 Dec, `src/harness/screenshot.ts`):** a picture on WhatsApp (or `topic: names/links`)
  → vision model (roles.vision: Gemini, OpenRouter VL) lists the tools named → code finds each official page (visible
  link, GitHub search ≥ 20 stars with a matching name, model's guess) and checks it like a topic source → a model
  writes one topic line → joins the topic-idea list ("add 1"/"skip"). Warns when the tools are already queued.
  Actions → screenshot-test runs it on `fixtures/screenshots/*` or a WhatsApp `media_id` (from the whatsapp-command
  log; Meta keeps media 30 days) without saving or messaging. First real WhatsApp screenshot (2 Dec, a checklist post)
  downloaded and read fine but found no pages: steps got no docs link (fixed in prompts/screenshot-read.md).
  Every candidate page goes through a same-tool check (prompts/screenshot-match.md, fails closed): GitHub search
  had matched "Coconut UI" to an unrelated Haxe library.
- **Queue on WhatsApp (2 Dec):** `queue` = next 8 videos (Topics.upcoming: pinned first, then one per pillar in
  turn, the order pick() uses); its numbering is saved in memory/wa-queue.json for `drop 3` (line removed; `undo`
  puts it back), `move 3 up/down` (swap with the neighbouring unmade topic of its pillar), `next 3` (pin:
  memory/topics.json `next`, used up when picked). Every edit replies with the new list.
- Commands: post · redo: why · kill: why · edit / plain words · lesson: rule · make · status · light/dark version ·
  add 1 3 / add all / skip / ideas · any question (answered from a read-only snapshot, never acts).

## Where things stand (1 Dec, 00:45 Lagos)
- **Published:** vid_0012 "Stop wasting Claude tokens" (~63 s), 2026-11-30 00:00Z, all 3 channels. TikTok 0 views after
  ~10 h; Adonis says his TikTok settings are fine. Read real numbers after Buffer's daily refresh.
- **30 Nov: 4 runs failed, 0 videos** (vid_0013–0016), all on the same off-niche trending pick (Nvdriver):
  Gemini 503 "high demand", Groq 413 (prompt too big for its free tier), Mistral 402, OpenRouter empty; vid_0016 got
  Gemini answers but each was cut off mid-JSON (max_tokens). All fixed in code (see Models). `kobi.trendingEvery` = 0
  now (news reaches Adonis as topic-scout ideas instead).
- **Fix verified for real (run 46539519832, 23:46Z 30 Nov):** vid_0017 "Your site looks AI-made. Here's why" (long,
  64 s) is **awaiting Adonis's review**: writer fell through 3.6-flash (429) → gemma-4 → 3.5-flash-lite (passed E1–E10
  on the rewrite), judge on Groq 4.43, fact-check pass, Gemini voice Mako, WhatsApp template + preview sent. It counts
  as 1 Dec's first video (the 09:23 Vercel Cron run then makes the short one).
- **1 Dec:** vid_0018 (ElevenLabs alternatives, short) edited 3x: vid_0019 judge (one score < 3), vid_0020/0021 E6
  (a 33-word beat held a card 15 s; now caught before the voice: E10 max 28 words a beat). **vid_0022** (Claude's
  rewrite: payoff-last hook, licences as advice) passed: judge 4.86, fact-check pass, 41.5 s; awaiting Adonis's post.
- Tests: `npm test` 142 pass (2 skipped, as before), typecheck clean, `npm run e2e` (fake LLM + real render) passes.

## First things for the next chat
1. **Afternoon cron** (13:23Z, fires within that hour): first day with a video actually due from it is 2 Dec.
2. **Did the run write a video?** `runs/vid_00NN/report.json` → `llmLog` shows which provider wrote it.
3. **Provider sign-ups waiting on Adonis:** Mistral: out of the roles (Adonis, 1 Dec: no free plan any
   more, pay-as-you-go only); OpenRouter: a one-time $10 top-up
   lifts its free models from 50 to 1,000 requests/day (his call). Gemma via the existing Gemini key: try names with
   llm-check `models` input before adding to config.
4. Open decisions: 4/day (public repo vs paid minutes vs stay at 2); Reddit API application; GitHub Models.

## Next phases (each needs Adonis's go)
- Analytics dashboard (Adonis builds it): daily job → Neon Postgres → Next.js on Vercel; a summary committed to the
  repo feeds the topic picker and scout (pillars that perform go more often, best slot wins). Buffer post metrics
  are already saved per video for 30 days.
- Series (EP badges), once analytics show what people binge.

## Gotchas
- **Actions queue (2 Dec):** GitHub keeps ONE waiting run per concurrency group; a newer waiting run cancels the older
  one silently. kobi.yml now has a `due` job outside the queue (wake-ups with nothing to do, or with an older kobi run
  still going, never queue) and only the `kobi` job is in the "harness" group. Still true: two manual runs waiting at
  once (e.g. an edit and a redo while a video renders) → the older waiting one is cancelled.
- This sandbox: `gh` works only as `gh api` REST on this repo; workflow dispatch works; repo variables/secrets
  can't be set; many hosts are blocked (GitHub HTML, Hugging Face, Buffer docs, vercel.app); use Actions or
  connectors (Buffer, Vercel MCP). `NODE_USE_ENV_PROXY=1` makes Node fetch use the proxy (Groq works that way).
- Workflows commit run state to main: always `git pull --rebase` before pushing. Development branch:
  `ccr-01d51fb9-w8woue` (each chat gets its own); Adonis allows merging to main when all tests pass.
- Local render: `CHROME=/usr/bin/google-chrome`; drafts must go through `ExplainerDraftSchema.parse` first.
- Don't weaken checks; fix the writer prompt, topic, compiler or template. No invented numbers, tools or claims.

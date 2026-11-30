# Handoff: Kobi Explains harness (state on 2026-11-30, 18:15 Lagos)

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

- **Schedule:** `config/harness.json → kobi.schedule` = `{enabled: true, perDay: 2, lengths: ["long","short"],
  timezone: Africa/Lagos}`. The day's 1st video is ~1 min (145–200 words), the 2nd 30–45 s (85–115 words). Edits,
  restyles and failed runs don't count toward perDay. Two-parters are always long.
- **Why Vercel Cron:** GitHub's scheduler fired this repo's crons 8–9 h late or not at all (30 Nov: the 12:23 and
  15:23 runs never ran). `relay/api/cron.ts` + `relay/vercel.json` dispatch the workflows (auth: `CRON_SECRET`,
  a sensitive env var on the Vercel project). GitHub crons in kobi.yml stay as a gated backup.
  **NOT YET SEEN FIRING**: the first real Vercel Cron run is 2026-12-01 09:23 Lagos. Check it (see "First things").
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
  two-parters, E10 word budget for the slot. After the voice: V1/V2, E6 pacing; after render: H1–H3.
- **Judge** (`prompts/explainer-judge.md`): hook, clarity, accuracy, voice, visuals, cta, save. Fails closed.
  **Fact-check** (`prompts/fact-check.md`, `src/harness/factcheck.ts`): fails closed.
- **Topic scout** (`src/harness/scout.ts`): Claude Code changelog, Anthropic skills repo, GitHub search, Show HN,
  YouTube Data API (demand signals; `YOUTUBE_API_KEY` set). Reddit: code ready, waiting for Reddit's API approval
  (Adonis hasn't applied). Ideas go to WhatsApp; `add 1 3` / `add all` / `skip` / `ideas`.
- **Visuals:** `src/remotion/explainer/`; looks alternate dark/light per run; WhatsApp "light version" /
  "dark version" re-renders with the same audio. House style: solid colours + one accent, no gradients, no Inter.

## Models and keys (GitHub Secrets unless noted)
- Writer/judge order: gemini → groq (gpt-oss-120b/20b) → mistral → openrouter. GitHub Models is configured but out of
  the roles (its endpoint answers a bare "OK"; probably Models isn't enabled on the account). Scout avoids Gemini
  unless everything else fails. Actions → `llm-check` pings each provider.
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
- Commands: post · redo: why · kill: why · edit / plain words · lesson: rule · make · status · light/dark version ·
  add 1 3 / add all / skip / ideas · any question (answered from a read-only snapshot, never acts).

## Where things stand (30 Nov, 18:15 Lagos)
- **Published:** vid_0012 "Stop wasting Claude tokens" (~63 s) went out 2026-11-30 00:00Z on all 3. After ~10 h:
  TikTok 0 views (Adonis's count). 0 = never distributed (a weak video stalls ~200). Suspects: brand-new account
  (check in-app: under review / not eligible for For You / privacy), and a 01:00 Lagos post if TikTok tests new
  videos on nearby viewers first. Adonis set up bio and profile before posting. Slots now 20:00 + 01:00 Lagos to test
  both audiences. Buffer metrics refresh daily (the at-post zeros are not data).
- **Today's runs:** 46469679665 → **vid_0013 FAILED**: (1) the trending scout (every 3rd video) picked an off-niche news
  story ("Nvdriver: Rust Linux kernel driver for Nvidia GPUs"); (2) no writer answered: Gemini 503 "high demand" +
  timeout, Groq 413 (writer prompt too big for Groq's free per-minute token limit), Mistral 402 "You need a
  subscription" (Adonis's key isn't on the free Experiment plan yet), OpenRouter empty. Fixed in code: the writer waits
  90 s and retries once on temporary overload (503/429/timeout). 46470566630 (scheduled=true) passed the due-gate and
  was writing at 17:25Z; it may also be a trending pick (failed runs don't advance the trending count).
- All older runs are killed, edited or failed; nothing else waits for review. No topic ideas waiting.
- Tests: `npm test` 137 pass, `npm run typecheck` clean.
- WhatsApp alerts for vid_0012/0013 report "sent (template)": the `video_ready` template may now be approved
  (check Actions → whatsapp-setup).

## First things for the next chat
1. **Did the Vercel Cron fire?** After 2026-12-01 09:23 Lagos:
   `gh api "repos/adonishdi99-ops/Harness/actions/workflows/kobi.yml/runs?per_page=3"` should show a
   `workflow_dispatch` run around 08:23Z (also publish-status and topic-scout). If not: Vercel dashboard → Cron Jobs,
   or the Vercel connector (`list_deployments`, runtime logs; Hobby keeps logs 1 h).
2. **Did today's two runs succeed and reach WhatsApp?** If he got no alert, it's the 24 h window (see WhatsApp).
3. **TikTok 0 views:** ask what the in-app checks showed. Read real numbers after Buffer's daily refresh
   (Buffer connector `list_posts includeMetrics`, or `report.publish.posts[].metrics`).
4. Open decisions for Adonis: **trending picks** (kobi.trendingEvery = 3 picks HN/dev.to news, e.g. an Nvidia kernel
   driver: off the practical niche; recommend 0 and let the topic scout bring news as ideas he approves);
   **Mistral**: activate the free Experiment plan in console.mistral.ai (402 "need a subscription"), then Actions →
   llm-check; 4/day (public repo vs paid minutes vs stay at 2); Reddit API application; GitHub Models.
5. Writer fallbacks are thin: only Gemini can take the full writer prompt (Groq's free tier rejects its size). If
   Gemini keeps failing, consider trimming the brief (source text 12,000 → ~6,000 chars for Groq) or a provider with
   a bigger free window.

## Next phases (each needs Adonis's go)
- Analytics dashboard (Adonis builds it): daily job → Neon Postgres → Next.js on Vercel; a summary committed to the
  repo feeds the topic picker and scout (pillars that perform go more often, best slot wins). Buffer post metrics
  are already saved per video for 30 days.
- Series (EP badges), once analytics show what people binge.

## Gotchas
- This sandbox: `gh` works only as `gh api` REST on this repo; workflow dispatch works; repo variables/secrets
  can't be set; many hosts are blocked (GitHub HTML, Hugging Face, Buffer docs, vercel.app); use Actions or
  connectors (Buffer, Vercel MCP). `NODE_USE_ENV_PROXY=1` makes Node fetch use the proxy (Groq works that way).
- Workflows commit run state to main: always `git pull --rebase` before pushing. Development branch:
  `ccr-bf126d5b-o4243d`; Adonis allows merging to main when all tests pass.
- Local render: `CHROME=/usr/bin/google-chrome`; drafts must go through `ExplainerDraftSchema.parse` first.
- Don't weaken checks; fix the writer prompt, topic, compiler or template. No invented numbers, tools or claims.

# Handoff history (diary, 2026-11-26 → 2026-11-30). Superseded by docs/HANDOFF.md; kept for the reasoning behind decisions.

Read `README.md` and `CLAUDE.md` first. This note is for a fresh chat picking up the work.

## What exists and works (verified on GitHub with real calls)
- **Explainer format** (`src/explainer.schema.ts`, `src/harness/explainer.ts`, `src/remotion/explainer/`):
  10 cards (hook, code, terminal, chat, post, checklist, steps, compare, stat, screenshot) + required **CTA**
  as the last beat. Checks E1–E5 before any voice request, E6 pacing after. Kobi steps between 3 spots,
  points with either arm, ultra-wide "Kobi here." outro (take `outro-low`, holds 1.9 s).
- **Voice:** Gemini TTS `gemini-3.8-flash-tts`, voice Mako, with director's notes (`config.voice.direction`).
  Free tier = **10 requests/day, 3/min** (resets 09:00 Lagos). Kokoro fallback. V1 transcript ≥ 90%.
- **Automation** (`src/harness/kobi.ts`, `topics.ts`, `.github/workflows/kobi.yml`): topic (evergreen list
  `knowledge/topics/evergreen.md`, docs-sourced AI-tool topics, trending every 3rd video from HN/dev.to) →
  free worker writes draft (retries on check errors) → judge (rewrite once; **accuracy must be ≥ 4/5**) →
  voice → render → WhatsApp alert. Daily schedule exists but is **OFF** (`KOBI_SCHEDULE_ENABLED`).
- **Review:** Actions → `review` (post / redo / kill). **Edit:** Actions → `kobi-edit` (run id + plain-words
  note; `lesson:` lines → all videos; voice reused if words unchanged). Edit is unit-tested, **not yet run live**.
- **WhatsApp:** Meta Cloud API **test number** (app "Harness Agent Employees", ids in `config.whatsapp`,
  `WHATSAPP_TOKEN` + `WHATSAPP_TO` in GitHub Secrets). Alerts work as plain text inside the 24 h window.
  Template `video_ready` submitted; Meta re-filed it as MARKETING, **still PENDING**
  (check: Actions → `whatsapp-setup`, status only by default).

- **WhatsApp replies (built 2026-11-26, unit-tested, NOT yet live):** `relay/api/whatsapp.ts` (Vercel, no deps) →
  `.github/workflows/whatsapp-command.yml` → `src/harness/wa-command.ts`. Rules first, free model for normal typing
  (always confirms with "yes"). Alerts now store `whatsappMessageIds` and send `preview.mp4` as a video message.
  Live setup DONE 2026-11-26: Vercel project `harness` (root dir `relay`, URL harness-ten-blush.vercel.app), env vars
  set, Meta webhook verified + `messages` subscribed, Meta app PUBLISHED (unpublished apps get no real webhooks;
  privacy page = /privacy.html). CONFIRMED end-to-end 2026-11-27 ("status" → reply). Gotchas hit: the WABA had to be
  subscribed to the app (whatsapp-setup → subscribe=true), and META_APP_SECRET must be this app's secret
  (bad signature in Vercel logs = wrong secret). Vercel Hobby keeps runtime logs 1 h only.
- `kobi-edit` now finds the original recording even when a report lacks `actionsRunId` (vid_0002).

- **Quality stages 1+2 (2026-11-27, unit-tested, no real-model run yet):** Gemini writes (Groq judges it), bar 4.0
  enforced, 55–75 s target; `factcheck.ts` command lab (real git in a throwaway clone) + fact-check model gate;
  every evergreen topic has an official source (`topics-check` workflow: all 20 fetch OK). Next: Visual v2 (dark
  first, then light with the same audio), then Buffer posting, then analytics. 16 social-media skills in `.claude/skills`.

- **Visual V2 done (2026-11-28):** V2.1 kinetic captions + chapter tracker + camera; V2.2 picture cards (flow,
  concept, verdict, 46 Lucide icons), chapters, Voltage Cut accent font (Adonis's own font, full permission),
  synthesized sfx; V2.2b word-synced reveals; V2.2c morph transitions (card → bar → card), riser/blip/stamp/scan
  sounds; V2.3 videos alternate dark (odd run no.) / light (even) via `lookForRun`, and a same-audio restyle:
  kobi-edit workflow `look` input, `kobi-restyle` CLI, or WhatsApp "light version" / "dark version".
  Ceiling accepted by Adonis: reference reels are hand-animated per video; ours are templates.

## Script/topic overhaul (built 2026-11-28; unit-tested + one local render, NO real-model run yet)
Adonis wanted save-worthy, practical videos people save and comment on. Built (all approved by him):
- **Pillars + rotation** (`topics.ts`): `## pillar: x` headings in `knowledge/topics/evergreen.md`; the pillar
  used least recently goes next (never-used first, file order), order = priority inside a pillar. Old topic ids kept.
  Pillars: ai-workflow, design, free-tools, skills-plugins, after-launch, clients, ship-safe.
- **Several sources per topic** (space-separated URLs; 12,000-char budget shared; every page must load ≥ 800 chars or
  the topic waits). `#section` starts the text at that heading (costs.md's useful part was past the cap). GitHub repo
  links go through the API: licence, last push, README; archived / no push in 365 days = refused. Stars left out
  (they'd become "allowed numbers"). Workflows pass `GITHUB_TOKEN` (shared runner IPs hit the anonymous limit).
- **"save this" lists** (`| list`): new `pick` card (name, does, icon, tag; numbered "1 OF 4" by the template).
  **E7** (code, no model): 3–5 picks for list topics; every pick name must be in the sources (whole words); no
  duplicates. E3: the draft's own pick count/numbers may be digits ("4 fixes"); everything else still needs facts.md.
- **Judge** gets a 7th score, `save` (same avg ≥ 4 bar, accuracy ≥ 4). Writer prompt: SAVE-WORTHY rules, list hooks,
  CTA asks for THEIR pick, "Not legal advice." on legal/privacy/money posts. Fact-check reads pick tags as claims
  (unqualified "free" with non-commercial weights = contradicted).
- `explainer --draft X --topic <id>` checks a draft against a topic's real sources. Sample: `fixtures/explainer/tokens-list.draft.json`.

Research notes (2026-11-28): "Voice Studios" = **VoiceStudio** (github.com/debpalash/VoiceStudio, AGPL-3.0 app,
free; README: default OmniVoice weights are **CC-BY-NC, non-commercial**). Chatterbox dropped (its README says it's an
unsupported archive). Piper moved to OHF-Voice/piper1-gpl. Yaak dropped (licence unclear), Bruno/Hoppscotch only 2
items. The sandbox can't reach many hosts: **run Actions → topics-check** to verify every link before the first run.

Merged to main 2026-11-28 (topics-check on GitHub: all 34 topics load).

## Topic scout (built 2026-11-28; unit-tested + one REAL run in the sandbox with Groq gpt-oss-120b, no WhatsApp)
`src/harness/scout.ts`, `prompts/topic-scout.md`, `.github/workflows/topic-scout.yml`, state in `memory/topic-ideas.json`.
Collect (changelog "Added" lines per version since the last seen; anthropics/skills dirs; GitHub search per topic,
created < 60 days, > 200 stars, licensed; Show HN posts linking a GitHub repo) → drop known/proposed URLs (round-robin
across sources) → each must pass fetchSources → one model call (Groq/OpenRouter first; Gemini once as the last resort, added after run 3: Groq's daily limit was spent)
→ acceptIdeas validates (pillar exists, save ≥ 4, no "|", unique slug id, "free"/"open source" only if the page says it)
→ top 5 → WhatsApp text (24 h window; "ideas" re-shows them). WhatsApp: add 1 3 / add all / skip / ideas → appended
to the end of the pillar; history means a URL is never proposed twice. Each pillar has a "> what" line the scout reads.
First live run caught: the model called a Pro/Max-only feature "free" → the code check above.
Live on Actions 2026-11-28: run 1 failed (Groq 429 on both models) → smaller request (8 × 800 chars) + 65 s wait/retry;
run 2 OK (OpenRouter free model answered), 1 idea sent to WhatsApp.
Agent Reach (Panniantong/agent-reach, MIT) looked at and NOT used: its useful channels need copied browser logins
(no browser on Actions; account-ban risk per its own README), TikTok unsupported. Instead: **YouTube Data API**
(`YOUTUBE_API_KEY`, 4 searches + 4 video lookups per scout) and **Reddit official API** (`REDDIT_CLIENT_ID/SECRET`,
app-only OAuth; Reddit's Responsible Builder Policy needs manual approval, non-commercial only). Both are demand
signals (S1…) in the prompt + "asked" hints; GitHub repos they link become normal candidates. No keys = skipped.

Providers (2026-11-28): gemini → groq (gpt-oss-120b/20b; llama-3.3-70b removed, 404s) → mistral (MISTRAL_API_KEY,
Experiment plan) → github (GitHub Models, GITHUB_MODELS_TOKEN = Actions token, models: read; gpt-4.1, 4.1-mini) →
openrouter. Actions → llm-check sends one tiny request per provider. Scout: Gemini only as the last resort.
GitHub Models: endpoint returns HTTP 200 text/plain "OK" to the Actions token even with its API headers → removed from
roles (config kept). Likely needs Models enabled for the account/repo; re-add "github" to roles when llm-check says OK.

WhatsApp "ask" mode (2026-11-28, tested with a real Groq call on a copy of the live state): non-commands → classifier
says "ask" → answerQuestion() with snapshot() (code-counted TOTALS: a live test showed the model counting failed runs
as videos). Answers never act. Adonis's decisions: X is NOT an auto-post target (he uses X for promo/personal brand;
drafts keep posts.x for that); posting = Buffer to TikTok/YouTube/Instagram after he creates the accounts; analytics
dashboard = he builds it (suggested: daily Action pulls YouTube Analytics / IG Graph / TikTok stats → Neon Postgres →
Next.js on Vercel; a committed summary feeds the topic picker + scout). He wants a US audience (decided 2026-11-29): English,
global topics, US Eastern evening slots; confirmations show New York + Lagos time; no VPN tricks.

## Buffer posting (built 2026-11-29; unit-tested with a faked Buffer + Blob, NOT run live yet)
`src/harness/buffer.ts` (GraphQL at api.buffer.com, written from docs/vendor/buffer-api.txt), `src/harness/publish.ts`,
workflows publish / publish-status (6 h) / buffer-check / buffer-docs. Vercel Blob store `kobi-videos` (public, iad1,
store_M2gQ5UavfCol1ANn) created via the Vercel connector and linked to Vercel project `harness`; @vercel/blob pinned 2.8.2.
Gate: report.decision.decision === "post". WhatsApp `post` → CommandResult.publish → whatsapp-command.yml starts
publish AFTER its Save step (dispatching from the handler raced the approval commit). Buffer fetches media at publish
time, so the blob is deleted only when every platform is sent/failed. Post metrics (Buffer refreshes daily) are stored
per platform for 30 days → the analytics phase can start from report.publish.posts[].metrics.
Adonis to do: Buffer account + connect TikTok/Instagram (Creator/Business)/YouTube, set queue times (US Eastern evening: 19:00 + 21:00 New York),
secrets BUFFER_API_KEY + BLOB_READ_WRITE_TOKEN, then Actions → buffer-check.

2026-11-29: buffer-check green (key, 3 channels, Blob). Buffer MCP connector available in Claude sessions (read/post tools; no
schedule/timezone editing). Channels came with random default slots in Africa/Lagos time → publish now uses
customScheduled + dueAt = next free publish.slots time in America/New_York (nextSlot/takenSlots in publish.ts).
First new-system videos: vid_0009 (claude-tokens list, judge 4.43) → Adonis edited (idle-token claim was wrong; added
/effort) → vid_0010 (judge 4.71, 4 claims fact-checked) awaiting his post.

2026-11-29: captions/hashtags overhaul: knowledge/hashtags.md (Community / Topic / Banned) fed to the writer; E8 in
checkDraft enforces counts (TikTok/IG 3–5, X 0–2), ≥1 community tag, no banned/uppercase/repeated tags. vid_0010's
captions predate it (#Claude #AI #coding #devtips) → caption-only kobi-edit started.
vid_0012 (caption edit of vid_0010) approved + queued for 2026-11-30 00:00Z (19:00 NY) on all 3 (verified in Buffer).
Formats (built 2026-11-30): `| countdown` (pick cards 5→1, "LAST ONE" label, judge checks the payoff) and `| parts`
(makeKobiVideo runs Part 1 then Part 2 with Part 1's lines in the brief; report.series {group, part, of}; E9; CTA
"follow" only on Part 1; Tracker "PART n OF m" badge; publishPlan waits for all parts approved; Part 2 strictly after
Part 1's slot; YouTube titles "(Part n)"; edits/restyles keep series via withPart()). Series (EP badges) later.

Next: `post` vid_0010 → watch publish + publish-status live → analytics dashboard (then: scout pillars that perform more often; comments as a source).

### Models + research (checked 2026-11-28, not built yet)
- Configured: OpenRouter free pool (random model, often empty), Groq gpt-oss-120b / gpt-oss-20b (llama-3.3-70b 404s
  on this account), Gemini 3.6-flash / 3.5-flash. Real bottleneck: Gemini DAILY quota + Groq per-minute limits.
- Candidates to add: Mistral free "Experiment" tier, GitHub Models (Actions token with models:read, no new key, small
  per-request limits), Cerebras (fast, ~8K context on free), NVIDIA build.nvidia.com (40 RPM, ToS: dev/prototyping).
- "Research model": Gemini Search grounding is NOT on the free API tier; Groq Compound (web search) was shut down
  2026-09-21 and its tools were paid. Free plan instead: code fetches each named tool's official page + GitHub API
  repo facts (stars, licence, archived, last push) and the fact-check judges against those.
- Judge is now fail-closed like the fact-check (vid_0008 shipped unjudged before the fix).

## Runs so far
- `vid_0001` failed (V1 88% on ".env" → fixed). `vid_0002` = ".env on GitHub", awaiting review: **inaccurate**
  (claims git rm --cached + force push removes history) → should be **redo** or **kobi-edit**.
- The .env topic repeated only because of those test runs; the next run takes the next evergreen topic.

## Not done / next phases (each needs Adonis's go)
1. Live test of `kobi-edit` (use vid_0002) and of a trending-topic video.
2. WhatsApp replies: code done; finish live setup and test with vid_0002.
3. Posting to TikTok / YouTube Shorts / Instagram (Creator/Business account) / X after a `post` decision
   (Buffer free = 3 channels, or SM Connector).
4. Turn on the daily schedule after a few good worker videos; maybe 2–3 videos/day within 10 Gemini requests.
5. Handles `kobiexplains` not created yet.

## Gotchas
- Tests: `npm test` (136 pass), `npm run typecheck`. Local renders: `--browser-executable=/usr/bin/google-chrome`.
- Commit → `git pull --rebase origin main` → push (workflows commit run state). Artifacts can't be downloaded
  from the sandbox; Adonis downloads them. `gh` REST works; GitHub variables/secrets can't be set from here.
- Don't weaken checks; fix drafts/compiler. Nothing posts without Adonis's `post`.

## 2026-11-30: first results + automation
vid_0012 went out on all 3 at 00:00Z. Adonis: TikTok 0 views after ~10 h (only like: his own second account).
Buffer metrics were still the at-post snapshot (refreshes daily). 0 views = never distributed (not "phase-1 death",
which stalls ~200): likely new-account/eligibility (check in-app: under review / ineligible for For You / privacy),
plus the test audience may be local (account region from sign-up SIM = Nigeria) at 01:00 Lagos.
Changes: schedule switch moved from the repo variable (this session can't set variables) to config
kobi.schedule {enabled, perDay 2, timezone}; kobi.yml wakes 4x/day, `kobi-due` gate skips cheaply. perDay 2 because
the repo is private (2,000 free Actions min/month; ~20 min/video; 4/day ≈ 3,000 min with everything else).
publish.slots → 14:00 + 19:00 New York (= 20:00 Lagos and 01:00 Lagos) to test both audiences.
Decided: perDay 2 with lengths [long, short] (1st ~1 min, 2nd 30–45 s; LENGTHS in explainer.schema.ts, E10 word budget,
E6 timing target per length). Open: 4/day needs a public repo or paid minutes. Adonis had set up bio/profile before posting.

## 2026-11-30 evening: GitHub cron unreliable → Vercel Cron
No kobi run fired at 12:23/15:23 Lagos; GitHub had been firing this repo's schedules 8–9 h late (kobi 08:23 cron ran
~17:00) or not at all (publish-status 2x/day instead of 4). Now relay/api/cron.ts (Vercel Cron, relay/vercel.json:
"23 8 * * *" + "23 13 * * *" UTC = 09:23 + 14:23 Lagos) dispatches kobi.yml with scheduled=true (gated by kobi-due),
publish-status, and topic-scout (morning, force=false). Auth: CRON_SECRET (sensitive env on Vercel project harness,
set via the Vercel connector). GitHub crons kept as gated backup. Manual kobi run dispatched 17:07Z that day.

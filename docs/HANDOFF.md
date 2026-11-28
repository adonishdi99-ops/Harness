# Handoff — Kobi Explains harness (state on 2026-11-26, evening)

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

## NEXT PHASE: script/topic overhaul (Adonis, 2026-11-28, in his words condensed)
Scripts work but aren't SAVE-worthy. Keep the format, change topics + script angle to practical workflow help people
save and come back to, and comment/ask about. His examples (a direction, not a closed list; he'll send more):
- maximising Claude / AI tokens; breaking work into phases to save tokens
- best plugins / skills for specific workflows (what a skill is, "this skill makes Claude do X instead of Y")
- un-slopping websites / front-end design advice (skills that help with it)
- free alternatives to paid tools (he mentioned "Voice Studios" vs ElevenLabs: UNVERIFIED, research first)
- post-launch security, privacy policy, legal terms people forget after shipping
- the business side: attracting clients, etc.
Plan to propose (not built): new pillars in knowledge/topics with an official source per topic (requireSource stays),
a "save this" list format (3–5 concrete named tools/steps, each shown as a picture card), stronger CTA asking a
question people want to answer, every tool claim checked by the fact-check (no invented tools/prices). Then Buffer
posting, then analytics → per-topic learnings (he wants to learn what performs from real numbers).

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
- Tests: `npm test` (79 pass), `npm run typecheck`. Local renders: `--browser-executable=/usr/bin/google-chrome`.
- Commit → `git pull --rebase origin main` → push (workflows commit run state). Artifacts can't be downloaded
  from the sandbox; Adonis downloads them. `gh` REST works; GitHub variables/secrets can't be set from here.
- Don't weaken checks; fix drafts/compiler. Nothing posts without Adonis's `post`.

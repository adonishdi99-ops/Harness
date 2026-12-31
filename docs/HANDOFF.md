# Handoff: Kobi Explains harness (state on 2026-12-03, 00:10 Lagos)

Read this first, then `CLAUDE.md` (the rules) and `README.md` (setup and files). Older day-by-day reasoning:
`docs/handoff-history-2026-11.md`.

**Who:** Adonis (Lagos, WAT = UTC+1). He learns from this code: explain what you change and why, propose before
building, report exactly what was tested (real model calls vs the `fake.ts` script, real render vs stills). He runs
everything from his phone over WhatsApp, and is frustrated by things that "should have been automated by now":
check your work end to end before saying it works.

**What:** "Kobi Explains": short vertical explainer videos where a cartoon dev, Kobi, explains one practical thing to
vibe coders and new developers (US audience). Free LLMs write, code checks everything, Gemini voices, Remotion renders,
Adonis approves on WhatsApp, Buffer posts to TikTok, Instagram and YouTube. X is not auto-posted (Adonis's own promo).


**22 Dec, evening:** Buffer's free plan now takes 1 YouTube post per rolling 24 h (was 2), so `YT_PER_DAY = 1` in
`publish.ts`: with 2 videos a day YouTube falls further behind each day (fix: post the extra one outside Buffer, or a paid
plan). While our Buffer API quota is used up (until ~29 Dec) approved videos are queued through Zapier's Buffer
connection "Buffer #2" from a Claude chat; vid_0087/0088 went that way (their post ids are in their reports). Zapier can't
set Buffer's AI label, so those captions say "Voice and animation made with AI." and Adonis sets the label by hand.

**31 Dec, nothing posted 27–30 Dec:** Adonis last messaged the bot on 24 Dec, so Meta refused every preview (131047) and
"live/failed" text; template alerts went out but linked to a GitHub run page. Now (`src/harness/idle.ts`): review alerts link to
the video file itself (kobi-media release: needs this repo to stay **public**), `status` lists the newest 10 waiting videos with
links, "live/failed" news goes out as a template, and publish-status reminds him once a day when videos wait but nothing
posted for 24 h. Nothing posts without his decision, as before.

**26 Dec, learning memory:** Kobi's checks (E…) are now tallied one by one in `memory/mistakes.json` (they all sat in one
"other" bucket: 757 mistakes, one example shown to the writer), and every judge/fact-check "no" goes to
`memory/rejections.json` (last 40; filled once from the 32 rejected runs so far, where the judge's categories were guessed from
its words). Both reach every new script's writer. Not fixed here: runs lost to busy/used-up free models, and
`rejected-draft.json` (written since 22 Dec) is never committed or uploaded by the workflow.

## 1. Right now

- **Automatic, 2 videos a day** (Adonis decided to stay at 2; 3+/day needs paid Actions minutes or a public repo).
  Nothing posts without his `post`.
- **Published so far (Buffer, 2 Dec):** vid_0012 tokens (YouTube 506 views, IG 196, TikTok 1: that first TikTok
  stalled), vid_0017 AI-made site (TikTok 206, IG 137, YT 47), vid_0022 ElevenLabs (TikTok 127, YT 101, IG 47),
  vid_0024 privacy policy (sent 2 Dec 19:00Z), vid_0025 Google Business Profile (scheduled 3 Dec 00:00Z).
  Average watch time 7–17 s on 44–67 s videos: the first seconds matter most.
- **Nothing waiting for review.** No topic ideas waiting.
- **Next videos (3 Dec):** "Your database might be wide open", a two-parter (2 × ~1 min, counts as both of the day's
  videos, posts only when both parts are approved). Then the queue (WhatsApp `queue`): Claude design plugins
  (countdown), Claude limit waste, before you publish, good-looking sites, site is live/nobody finds it…
- **Check-ins already scheduled in the previous chat** (they fire into that chat, not a new one): 3 Dec 10:50 and
  15:50 Lagos, to review the first videos made with the new voice (E11 + humour) and the Phase 1 visuals.
  If you're a new chat, do those checks yourself (see section 8).
- 3 Dec LLM fixes: (1) judge and fact-check get `roomToThink: 4096` so thinking models (NVIDIA/OpenRouter) don't spend
  every token thinking and answer empty; a cut-off answer now says so. (2) Within one run, a model that said "daily
  quota used up" is skipped for the rest of the run, and one that hit a per-minute quota or was busy (503) twice rests
  60 s; skips cost no call (vid_0032 lost 18 of its 30 calls to that). The 30-call budget is unchanged.
- Cloudflare Workers AI added as the last backup for writer and judge (free plan: 10,000 neurons/day, model
  `@cf/openai/gpt-oss-120b`). Off until Adonis adds the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (3 Dec: his
  account would not verify, parked); then run
  Actions → llm-check. Cerebras was looked at and skipped: since mid-2026 it is a one-time $5 trial (card needed), not a
  free tier. GitHub Models removed from the config: GitHub retired it on 30 Jul 2026 (its URL answers a bare "OK").
- 6 Dec fixes from the 4–6 Dec logs: V3 voice check (Gemini TTS read its director's notes out loud in vid_0045 and
  V1 passed it; one retake, then fail); writer prompt: stakes/causes are claims (5 runs failed fact-check on invented
  "without X, Y happens"); security-txt topic: honest angle + securitytxt.org + RFC from its location section
  (`topics-check` input `show` prints a topic's source text); kobi job limit 55 min (the 14:23 Lagos run was killed
  at 40 two days running) and `[llm n]`, `[voice]`, `[render]` progress lines in the Actions log.
- 9 Dec fixes (Adonis on vid_0060: "it underlines the first two letters, then the last letter… slop"): the card
  highlighter grew with a stroke dash (pathLength=1) on a stretched non-scaling stroke, which Chrome draws in broken
  pieces on long words; now the full line is uncovered by a clip (`cards.tsx Marked`, test guards it). R1 now compares
  frames band by band: single frames where Kobi vanished or a card was half-drawn (18 in vid_0060's re-render) changed
  the whole frame too little to be caught. vid_0058 and vid_0060 re-rendered (kobi-edit "look" = same draft + voice).
- Tests: `npm test` 175 pass (2 skipped, as before), `npm run typecheck` clean, `npm run e2e` passes.

## 2. The pipeline (GitHub Actions; repo is PUBLIC since 21 Dec)

```
Vercel Cron 08:23Z + 13:23Z (fires any minute in that hour) ─► kobi.yml scheduled=true
   due job (outside the queue): older kobi run still going? → stop. kobi-due: today's count < perDay? else stop
   kobi job (queue "harness"): topic (pinned first, else pillar rotation, preferring the slot's length)
   → writer (free LLM) → checks E1–E13 (errors back to the writer, no voice spent) → judge (7 scores) + fact-check
   → Gemini voice "Mako" → Remotion render → H1–H3 → WhatsApp alert + preview video
 ├─► publish-status.yml (live links, metrics; deletes temp video files)   └─► topic-scout.yml (weekly / pillar low)

WhatsApp (Meta webhook) ─► Vercel relay (relay/api/whatsapp.ts: signature + Adonis's number only)
   ─► whatsapp-command.yml ─► post → publish.yml → Vercel Blob → Buffer (next slot: 14:00 / 19:00 New York)
                            edit → kobi-edit.yml · redo on a failed video → kobi.yml topic=<id>
```
GitHub's own crons in kobi.yml stay as a backup (they fire hours late; harmless now: they step aside or stop).

## 3. WhatsApp commands (what Adonis can type)

| Command | Does |
|---|---|
| `post` | approve the video he replied to (or the only one waiting) |
| plain words / `edit: …` | edit that video, keep the rest |
| `redo: why` | scrap, write a fresh one on the same topic (on a **failed** video: remake it now; also `retry`) |
| `kill: why` | drop the video and the topic |
| `lesson: rule` | a rule every future script follows |
| `make` | a new video now · `status` = videos waiting · `light version` / `dark version` |
| `queue` | next 8 videos in the real order, with lengths; numbering saved for: |
| `drop 3` · `undo` · `move 3 up/down` · `next 3` | remove / restore / reorder inside its pillar / make it the very next video (pin) |
| a **screenshot** of a post, or `topic: names or links` | vision model reads the tools → official pages found and checked → one topic idea |
| `ideas` · `add 1 3` · `add all` · `skip` | topic ideas (scout or screenshots) |
| any question | answered from a read-only snapshot, never acts |

Alerts try template `harness_review_notice` (dry account-notice wording, submitted 9 Dec so Meta files it as
UTILITY), then `video_ready` (approved, but Meta re-filed it as MARKETING, which it silently drops or caps even when
the API says sent), then plain text (only within 24 h of his last message: if alerts stop, he must message the bot).
The report line names the template that went out. Meta reports a dropped alert afterwards as a "failed" receipt:
the relay logs it (Vercel keeps logs only 1 h) and starts `wa-delivery.yml`, which saves it to
`memory/wa-delivery.json` and `whatsappFailed` on the video's report (`src/harness/wa-delivery.ts`). "status" on
WhatsApp then says "Missed alert: …" for 48 h. 131049 = Meta held back a marketing message, 131047 = outside the
24 h window. Actions → `whatsapp-setup` shows each template's status (and submits a missing one). Two manual runs waiting at once (e.g. an edit and a redo while a video renders) still
cancel the older one (GitHub keeps one waiting run per concurrency group): tell him to send one at a time.

## 4. Content system

- **Topics:** `knowledge/topics/evergreen.md`, `## pillar: x` (ai-workflow, design, free-tools, skills-plugins,
  after-launch, clients, ship-safe; `> what` line each). Line: `- id | title | angle | url [url…] [| list|countdown|parts] [long|short]`.
  Every URL must load (≥ 800 chars, `#section` starts there; GitHub repos via API, archived / no push in a year =
  refused). Actions → `topics-check`. 2 Dec: 11 topics added from Adonis's screenshots (official sources only).
- **Order:** pinned (`next N`) first; else the pillar used longest ago, first unmade topic; the day's slots (1st long,
  2nd short) are a preference: one of the 3 closest pillars may jump the line for a topic of the right length
  (`Topics.pillarsFor`, `upcoming`, LOOKAHEAD = 3). `queue` and the picker share this code.
- **Length by topic** (`lengthOf`): flag wins; countdown / parts / list with 4+ sources = ~1 min (145–200 words);
  else 30–45 s (85–115). Trending topics take the slot's length. `trendingEvery` = 0 (off).
- **Checks before any voice:** E1 schema, E2 structure + one CTA last, E3 numbers only from facts/sources, E4 keyword,
  E5 assets, E7 picks named in sources, E8 hashtags, E9 two-parters, E10 word budget + max 28 words per beat (a longer
  beat held one card > 14 s and failed E6 after the voice, twice), E11 no chatbot phrases. After voice: V1/V2, E6
  pacing; after render: H1–H3. Judge (`prompts/explainer-judge.md`) and fact-check fail closed.
- **Voice of the scripts (2 Dec):** Kobi = a dev friend who's made every mistake, opens in a lived moment, one or two
  dry jokes from the viewer's real pain, no chatbot tone (`prompts/explainer.md` VOICE; judge "voice" rewards it;
  E11). Lists: say when you'd reach for each pick, licences as advice, best one last. **Not yet seen in a real
  video** (first ones: 3 Dec).

## 5. Visuals: 5-phase plan (from 2 reference videos Adonis sent on 2 Dec)

The references: cartoon dev at the bottom, caption building at the top, one object in the middle that changes on
every sentence, a live counter in the corner, purposeful chapter transitions. Comparison images were made in the
previous chat's scratchpad (gone); re-make with ffmpeg contact sheets if needed.

| Phase | Status | What |
|---|---|---|
| 1 Layout + Kobi | **DONE, live** | Kobi as a Remotion `<Img>` (inline SVG was captured half-painted: arms-only frames, jumps; 23 flickers in 6 s → 0); caption left-aligned ≤ 2 lines building word by word (≤ 8 words / 32 chars), accent colour only; `// 02 · chapter` + dots; Kobi stays ~full size, side spots keep him in frame; hook = card + tilted stamp |
| 2a Cards build on the words | **DONE (3 Dec)** | template only: flow steps show as dashed outlines from frame 0 (no empty card); pick "does"/tag, concept word/sub, chat bubbles and the stat count-up land when Kobi says them; highlighter = accent hand-drawn underline on the card word matching a caption key, drawn when said; compare reserves its 2nd row (no height jump); fixed: words at a sentence end ("bill.") never matched their item |
| 2b `then` per beat | **DONE (3 Dec)**, first real use in the next writer run | optional `then: {stamp}` (≤ 16) or `{chips: [≤ 18 × 1–3]}` on middle beats, landing on the 2nd sentence (`timing.ts thenTimes`); hung on the card's measured bottom edge (`cards.tsx ThenLayer`; concept: on the icon badge). E1 lengths, E2 not on hook/cta, E3 numbers, E11 chatbot; fact-check + judge see it (full draft JSON); judge "visuals" rewards cards that change |
| 2a fix (3 Dec) | **DONE** | list items land in order (`timing.ts itemCues`: shared words ignored, never before the item above, unsaid items between neighbours); E2: what Kobi counts ("two things") must match the card's items; terminal: a long command continues on a line starting with two spaces (template, lab and fact-check read it as one command), E2 rejects "$ from …" continuations; failed Part 2 → `redo vid_N` remakes only that part (`remakeKobiPart`, kobi.yml topic=vid_N) |
| 2c Real-looking objects | **DONE (7 Dec)** | three cards (`cards.tsx` Browser/Pr/Settings; Adonis: "don't make them look too generic" → real UI detail, our palette, no logos): **browser** (tab strip, back/forward/reload, padlock, URL types in, loading bar, page lines load on their words, optional highlight); **pr** (status pill, title, branch → main chips, file header, +/− diff gutter; "merged" flips from Open after the last line, with a thud); **settings** (back chevron, rows with hints, switches; `flip` row switches on its words, with a click). No counts (no "+12 −3", no PR numbers). E13: a browser url is a placeholder (yoursite.com, yourapp.com, yourdomain.com, example.com, localhost) or a site the sources name. Card text goes through E1/E3/E11 (url, branch, file, diff = code, no number check). Document card dropped (overlaps code). Sample: `fixtures/explainer/objects.draft.json` |
| 3 Corner counter | **DONE (7 Dec)** | top right, takes the progress dots' place from the first tick to the CTA. The writer gives only `counter: {label, mode: up|left}` and `count: true` on the counted beats; code counts (`timing.ts counterTicks`), so no number is ever written by a model. "up" = 1, 2, 3; "left" = how many still to come, "LAST ONE" on the last. List videos get "LEFT n" from their pick cards automatically, and the pick card's "OF 4"/COUNTDOWN label is gone (Adonis: the counter does that). Ticks on the word naming the item (first caption key, by 1.5 s in), number rolls, tick sound on the same frame, ink not accent. E12: ≥ 2 counted beats, not hook/CTA, no digits in the label, no counter on list topics |
| 4 Kobi acting | **DONE (7 Dec)** | writers left `kobi` on "auto" for ~59 of 60 beats, so he pointed at nearly every card. New poses (`Mascot.tsx`): shrug, handsOnHead, thumbsUp/thumbsUpL (new "thumb" hand + "meh" mouth in `rig.ts`). Code picks per beat (`timing.ts pickActs`): compare → hands on head (max ~1.5 s, then points) → thumbs up when the DO side lands; verdict/pick cards and the payoff chapter → thumbs up that swings into the point; stat → shocked; an auto gesture never repeats the previous beat's. Writer can still choose (KOBI_MOVES + prompt line). Timing (`hitTime`): the gesture lands on the loudest non-filler word in the first ~1.2 s after he arrives (voice envelope), 0.15 s early so the spring arrives on the word. Outro clips re-made (mascot files changed) |
| 5 Transitions + outro | **DONE (6 Dec)** | the "chaos" in the last seconds was a BUG: Chrome drew the outro's lens filter wrongly on ~1 frame in 4 when rendering several frames at once (strips of hair). Outro now pre-rendered per outfit, one tab at a time, every frame checked (`cli.ts outro-clips` → `public/_fx/outro-<outfit>.mp4`; test fails when the outro's inputs change without new clips; install-outro re-makes them); handheld shake slowed (6–13 Hz → ~2 Hz). Chapter wipe (`timing.ts chapterWipes/wipeX`): 0.32 s ink panel with the chapter name from the 2nd chapter on; the LAST chapter (the payoff: THE FIX / THE BEST ONE / last pick) is the accent panel = the one accent flash; none with < 2 chapters, never on the CTA. R1 (`scripts/fix_glitches.py`, in `render.ts`): any single garbled frame elsewhere (seen in a hook and a caption) is swapped for the one before; > 5 % repaired fails the render |

Each phase: change the template (`src/remotion/explainer/`), keep `src/explainer.schema.ts`, the checks and the
writer prompt in sync, render a real draft (`npx tsx src/harness/cli.ts explainer --draft runs/vid_0025/draft.json
--out runs/_compare --render --preview` with `CHROME=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`; delete
`runs/_compare` after), check frames, show Adonis a before/after image. Single frames: `npx remotion still
src/remotion/index.ts Explainer out.png --props=runs/_compare/scene.json --frame=N --scale=0.3`.
Flicker check: frame-difference of Kobi's zone (`tblend=difference,signalstats`), look for 1-frame spikes.

## 6. Models and keys

- **Writer/judge order:** gemini (3.6-flash, 3.5-flash, gemma-4-26b-a4b-it, 3.5-flash-lite) → nvidia (kimi-k3.1-pro,
  mistral-large-4-1t-a52b, nemotron-3-ultra-550b-a55b; ~40 req/min) → groq (gpt-oss-120b, gpt-oss-20b, qwen3.8-27b)
  → openrouter (nemotron-3-ultra-550b-a55b:free, openrouter/free; 50 req/day). Vision (screenshots): gemini, openrouter VL.
- The writer prompt is now too big for Groq's free window (8k tokens/min): Groq is skipped for the writer (no wasted
  call) but still judges / fact-checks. `llm.ts`: `maxPromptTokens` + `fit` shrink prompts, 429 "try again in ≤ 30 s"
  waits once, finish_reason "length" = failed model, writer asks 8,192 tokens.
- 22 Dec fixes: a topic that fails twice within 3 days rests (`topics.ts restingIds`; pin/redo still make it); a model that
  answers 404 is skipped for the rest of the run (`llm.ts`); the voice's director's notes travel in
  `speech_metadata.style`, never in the text (Gemini 3.8 reads the text word for word), and a retake goes without them (`voice.ts`).
- **22 Dec audit (47 of the first 97 runs had failed):** a rewrite now gets the draft the judge read (`previous` in
  `writeExplainer`; before, every rewrite was a new script); failed scripts are kept as `runs/<id>/rejected-draft.json`; a script
  that fails before the voice gives the slot to ONE other topic in the same run (`nextOnFail`); busy (503) models rest 1 then 5
  minutes; 45 calls per run; the topic's ANGLE is labelled "not a source"; "#1b1d1f" no longer trips the "#1" ban.
- **22 Dec templates:** hook `show` (terminal/code/chat/browser under the title), `demo` card (contrast, tap-target, loading,
  error-message: broken → fixed), `meter` card (words, never numbers), concept = poster slab, code/terminal text sized to fill the
  card (`fitMono`), short cards centred in their zone (`cardShift`, the anchor moves too). Sample: `fixtures/explainer/show.draft.json`.
- **22 Dec, later:** a hook round before the judge (`pickHook`: 3 openings, code checks, a different model votes; `report.hook`);
  Vercel AI Gateway right after Gemini for writer + judge (secret AI_GATEWAY_API_KEY, $5 free a month, no card); WhatsApp message
  ids are stored and dispatched only as hashes (`hashId`, same function in the relay), and git history was rewritten to match.
- The repo is PUBLIC since 21 Dec (free Actions minutes); Adonis turns it private again on 1 Jan. Never commit anything private: runs/, memory/ and Actions logs are public too.
- Mistral is out of the roles (no free plan since Dec 2026). GitHub Models configured but answers a bare "OK".
- Actions → `llm-check` tests every model and lists each key's models (input `models` tries extra ones).
- Voice: Gemini TTS `gemini-3.8-flash-tts`, voice Mako, **10 requests/day** free (resets ~09:00 Lagos).
- Secrets: GEMINI, GROQ, NVIDIA, OPENROUTER, MISTRAL, YOUTUBE_API_KEY, WHATSAPP_TOKEN, WHATSAPP_TO, BUFFER_API_KEY,
  BLOB_READ_WRITE_TOKEN. Vercel project `harness` (root `relay`, prj_IRYjKXwmJT713cSXEtNf11auYDCJ, team
  team_RxARrppY7htvQdbo6AvgkQdR): WHATSAPP_VERIFY_TOKEN, META_APP_SECRET, ALLOWED_FROM, GITHUB_TOKEN, GITHUB_REPO,
  CRON_SECRET, BLOB_READ_WRITE_TOKEN. Blob store `kobi-videos` (public).
- Buffer: org 6b0c2ab21e47fc8021a780f2; channels YouTube 6b0c33cc8541f09ecbe4c103, TikTok 6b0c319e8541f09ecbe4a3ba,
  Instagram 6b0c2f0b8541f09ecbe46d9f. Free plan: 3 channels, 10 scheduled posts. We set exact times
  (`publish.slots` in `publish.audienceTimezone`). Metrics: Buffer connector `list_posts includeMetrics`.

## 7. Open decisions / waiting on Adonis

- Phase 2 visuals: he said yes to the plan; confirm before building.
- OpenRouter one-time $10 top-up (50 → 1,000 free requests/day): his call. Reddit API application: not done.
- Analytics dashboard (Neon + Next.js) and series (EP badges): later phases, each needs his go.

## 8. First things in a new chat

1. Did 3 Dec's two-parter get made? `gh api "repos/adonishdi99-ops/Harness/actions/workflows/kobi.yml/runs?per_page=5"`,
   then `git pull` and read `runs/vid_00NN/report.json` + `draft.json`: status, `worker.attempts` (E10/E11
   rejections), judge scores (voice!), fact-check. Quote script lines to Adonis: did the new voice land?
2. Look at the frames of a real Phase 1 video (artifact `kobi-N` on the run, or the Blob URL in Buffer before it
   posts; both hosts are blocked from this sandbox, so render the draft locally as in section 5).
3. The afternoon wake-up on a two-parter day should say "today's 2 videos are made": confirm, not a failure.
4. Phase 2a+2b is live (3 Dec): in the first real video, check the writer used `then` (draft.json) and look at the
   frames (stamp/chips placement, underlines). Then ask Adonis about 2c or Phase 3.

## Gotchas

- This sandbox: `gh` works only as `gh api` REST on this repo; workflow dispatch works; secrets can't be set; many
  hosts are blocked (vercel blob, Actions artifact storage, most docs sites, GitHub HTML). Groq works through the
  proxy (`GROQ_API_KEY=dummy NODE_USE_ENV_PROXY=1`); Gemini/NVIDIA only on Actions. Real tests of screenshots:
  Actions → `screenshot-test` (repo picture or a WhatsApp `media_id`, nothing saved or sent).
- Workflows commit run state to main: `git pull --rebase` before pushing. Dev branch per chat; Adonis allows
  merging to main when all tests pass.
- kobi tests use a fixed topic list in their sandbox (not the real queue); wa-command tests too.
- The writer reads Adonis's saved lessons every run (memory/lessons-learned.md): they make the prompt bigger.
- Don't weaken checks; fix the prompt, topic, compiler or template. No invented numbers, tools or claims.

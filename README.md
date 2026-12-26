# adonisbuilds promo harness

Free LLMs write short promo videos about Adonis's real projects, code checks them, Remotion renders them
on GitHub Actions, and Adonis approves or rejects each one from his phone. Rejection reasons become lessons
the workers read next time. **Nothing posts without approval.**

```
content/briefs.json ──► worker LLM writes a DRAFT ──► compile → SCENE ──► validate (H0, H4–H12)
  (you write these)      (OpenRouter → Groq → Gemini)        ▲                │ fail: errors go back,
                                                             └────────────────┘ up to 4 tries
        ──► judge LLM (different provider) scores it ──► weak: one rewrite with its notes
        ──► Remotion render ──► master to -14 LUFS ──► check (H1–H3) ──► artifact + run report
        ──► YOU: review workflow → post | redo: reason | kill: reason ──► memory/lessons-learned.md
```

## Setup (all doable from a phone browser)
1. **Secrets:** repo → Settings → Secrets and variables → Actions → *New repository secret*:
   `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY` (free "Experiment" plan: phone
   verification; its requests may be used for training). Any subset works; missing providers are skipped.
   GitHub Models needs no secret: workflows pass their own token (`models: read`). Check which answer: Actions → **llm-check**.
   (In Chrome on Android: ⋮ → tick *Desktop site* first. The GitHub app can't edit secrets.)
2. **Your brand:** edit `src/brand.ts` (colours, fonts) and the matching imports in `src/remotion/fonts.ts`.
3. **Facts:** edit `knowledge/facts.md`: only verified numbers and clients.
4. **Music (optional):** put a licensed track at `public/assets/music/track-01.mp3` and add its row to
   `assets/music/LICENSES.md` (commercial = yes). No file → videos render without music.
5. **Recordings:** upload screen recordings to `public/recordings/` and to-camera clips to `public/aroll/`
   (vertical, ideally 1080×1920; keep each file small, GitHub's web upload limit is 25 MB).
6. **A brief:** add one to `content/briefs.json` (template below).
7. **Run:** Actions → *produce* → Run workflow. When it's green, open the run: the summary shows the hook,
   scores and captions; download the `videos-N` artifact to watch.
8. **Review:** Actions → *review* → Run workflow → `run_id` (e.g. `vid_0001`), decision, reason.
9. **Automate:** Settings → Secrets and variables → Actions → *Variables* → `SCHEDULE_ENABLED` = `true`
   (runs 08:41, 14:41, 20:41 Lagos time; with no queued brief it exits without using any LLM requests).

### Brief template
```json
{
  "id": "stockvize-orders-demo",
  "status": "queued",
  "project": "Stockvize",
  "pillar": "demo",
  "keyword": "AI WhatsApp agent",
  "angle": "Show a customer ordering on WhatsApp and the stock updating, then me saying why I built it.",
  "assets": [
    { "id": "order-flow", "path": "recordings/order-flow.mp4", "kind": "screen", "origin": "own-screen-capture",
      "description": "Customer sends an order in WhatsApp and the agent confirms it", "seconds": 4 },
    { "id": "adonis-why", "path": "aroll/why.mp4", "kind": "aroll", "origin": "own-recording",
      "description": "Me to camera explaining why I built it", "seconds": 5,
      "transcript": "I built it so small shops stop losing orders in chats" }
  ]
}
```
`pillar`: demo · breakdown · before-after · build-in-public · opinion. `kind`: screen · aroll · image.
A-roll needs the exact `transcript` (it becomes the captions). Paths are relative to `public/`.

## Files
| Path | What |
|---|---|
| `config/harness.json` | providers, model order, retry/budget limits, judge threshold (edit freely) |
| `prompts/worker.md`, `prompts/judge.md` | what the free models are told |
| `src/harness/` | llm client + fallback, draft/brief schemas, compiler, worker loop, judge, render, pipeline, CLI |
| `src/scene.schema.ts`, `src/validate_scene.ts` | scene contract + checks H0, H4–H12 |
| `src/remotion/` | the 6 templates + `Promo` composition |
| `scripts/master_audio.py`, `scripts/check_render.py` | loudness mastering, checks H1–H3 |
| `runs/vid_NNNN/` | draft, scene, report per run (videos are artifacts, not committed) |
| `memory/lessons-learned.md` | your redo/kill reasons, fed to workers |
| `memory/mistakes.json` | automatic tally of the checks workers fail most, fed to workers |
| `memory/rejections.json` | why the judge or fact-check turned down recent scripts (last 40), fed to the Kobi writer |
| `src/harness/voice.ts`, `scripts/kokoro_tts.py` | voiceover: Gemini TTS (voice Mako) → Groq Whisper word times → Rhubarb lip-sync; Kokoro fallback; checks V1–V2 |
| `src/remotion/mascot/`, `src/remotion/MascotTest.tsx` | the rigged mascot and its test scene (timings come from `voice.json`) |
| `memory/voice-usage.json` | today's Gemini TTS request count (resets midnight Pacific) |

## Budget
Each video: ~2–6 LLM requests (hard cap `maxLlmCallsPerRun` = 12) and ~5–8 Actions minutes.
GitHub Free gives private repos 2,000 minutes a month. OpenRouter free: 50 requests a day, or 1,000 after a one-time $10 top-up.

## Local
```bash
npm ci
npm test            # 41 tests (LLM, TTS and Whisper calls are scripted fakes; see below)
npm run typecheck
npm run e2e         # whole pipeline with fake LLM replies + a REAL render on synthetic media
npm run studio      # preview templates in the browser
```

## What's verified, and what isn't
- ✅ Unit and integration tests with **scripted fake LLM replies**: fallback on 429, retry with errors,
  compile, judge rewrite, files, review decisions.
- ✅ Offline end-to-end: fake LLM → real Remotion render → master → H1–H3 all pass.
- ❌ **Not yet:** real model calls (no keys in the build environment), the GitHub Actions run itself,
  Google Fonts loading, real recordings, and visual quality (known template problems are being collected).

## Voice (Gemini TTS, voice "Mako")
- Test it: **Actions → voice-test → Run workflow** (optionally type a line). Real Gemini + Groq calls; the
  video, audio and `voice.json` are in the run's **Artifacts**.
- Gemini's free TTS quota is small and undocumented, so `config/harness.json → voice.maxRequestsPerDay`
  (default 8) caps it. Over the cap, rate-limited, or no key → Kokoro takes over and `voice.json` says why.
- **V1** transcript (Whisper) matches ≥ 90% of the script words · **V2** audio and word timings exist.

## Kobi Explains (automatic)
- **Topics:** `knowledge/topics/evergreen.md` (you edit) is grouped into **pillars** (`## pillar: design`, …).
  Each video takes the pillar used least recently, then that pillar's first unmade topic (order = priority).
  Every topic names its official page(s); all must load or it waits (`#section` links start at that heading;
  `github.com/owner/repo` links are read through the GitHub API, and archived or year-old repos are refused).
  `| list` makes a **"save this" list**: 3–5 numbered `pick` cards, each tool/step named in the sources
  (check **E7**, plain code). Plus a trending scout (Hacker News front page, dev.to top; every 3rd video,
  `config/harness.json → kobi.trendingEvery`). Videos may only use facts from their sources; links are in the
  run summary. `memory/topics.json` stops repeats. Check every link: Actions → **topics-check**.
- **Judge:** hook, clarity, accuracy (≥ 4), voice, visuals, cta and **save** ("would they save this?"), avg ≥ 4.
- **Formats:** add `| list`, `| countdown` (5 → 1, best last) or `| parts` (Part 1 + Part 2 in one run, check E9:
  Part 1 ends on "follow for Part 2", Part 2 opens with a recap; both must be approved before either posts) to a
  topic line. Edits of a part stay linked to it (`src/harness/series.ts`).
- **Captions + hashtags (check E8):** `knowledge/hashtags.md` (you edit it): TikTok/Instagram 3–5 tags incl. at least one
  community tag (#claudecode, #vibecoding…) plus topic tags naming what's in the video; X 0–2; banned generic tags
  (#fyp, #viral, #ai…). First caption line = the search phrase (E4). Hashtags classify; watch time and shares push.
- **New topics (topic scout):** Actions → **topic-scout** (daily check; acts weekly, or after 3 days when a pillar is
  down to its last topic). It reads the Claude Code changelog, Anthropic's skills repo, young fast-growing GitHub
  repos (self-hosted, text-to-speech, mcp, …) and Show HN tools; with keys, also Reddit + YouTube as "what people ask
  and watch this week" (demand only, never a video's facts; repos they link become candidates); drops anything already a topic, proposed before,
  unlicensed, archived or whose page won't load; one free model (Gemini only as a last resort) writes title + angle; code drops
  ideas that say "free"/"open source" when the page doesn't. You get up to 5 on WhatsApp: **add 1 3** · **add all** ·
  **skip** · **ideas** (show again). Added ideas go to the end of their pillar. Nothing is added without your "add".
  Popular questions with no official source come under "People are also asking" as hints only.
  Keys (GitHub Secrets, both optional): `YOUTUBE_API_KEY` (Google Cloud → YouTube Data API v3, free 10,000 units/day;
  a scout uses ~400) and `REDDIT_CLIENT_ID` + `REDDIT_CLIENT_SECRET` (Reddit must approve API access first).
- **Run:** automatic. **Vercel Cron** (`relay/api/cron.ts`, `relay/vercel.json`) starts it at 09:23 and 14:23 Lagos (GitHub's own
  schedules were hours late or skipped on this repo and stay only as a backup). It makes a video while
  today's count is under `config/harness.json → kobi.schedule.perDay` (2: what a private repo's 2,000 free Actions
  minutes allow; ~20 min per video). `kobi.schedule.enabled: false` stops it. By hand: WhatsApp `make` or Run workflow.
  Lengths (`kobi.schedule.lengths`): the day's 1st video ~1 min (145–200 words), the 2nd 30–45 s (85–115 words),
  checked before any voice request (E10). Two-parters are always ~1 min. Worker → E1–E5, E7 (retries) → judge + fact-check (rewrites) → Mako → render → H1–H3.
- **Review:** download the `kobi-N` artifact → Actions → **review** with the run id. `redo` frees the topic and
  your reason becomes a lesson the workers read next time.
- **Edit:** Actions → **kobi-edit** → run id + what to change in plain words. The worker revises that exact draft
  (nothing else), it's re-checked, judged and rendered as a new version. Same spoken words → the original Mako
  recording is reused (no Gemini request). Lines starting `lesson:` become rules for every future video.

## Posting (Buffer → TikTok, Instagram, YouTube; never X)
```
you reply "post" ──► approval saved ──► Actions: publish ──► video → Vercel Blob (public link) ──► Buffer: one post per
                                         (only approved runs)    channel, added to that channel's QUEUE ──► WhatsApp: "queued for Tue 19:00 New York (01:00 Lagos)"
every 6 h: publish-status ──► live links, failures, metrics (30 days) ──► WhatsApp "live on TikTok: link" ──► temp video deleted when all done
```
- Secrets: `BUFFER_API_KEY` (Buffer → Settings → API) and `BLOB_READ_WRITE_TOKEN` (Vercel → project `harness` →
  Storage → `kobi-videos`). Check both: Actions → **buffer-check** (posts nothing).
- Times are set by the harness, not Buffer's queue: each video gets the next free `publish.slots` time (19:00 / 21:00
  New York, `publish.audienceTimezone`), all platforms at once, never two videos in one slot. Buffer's own default slots
  were random times in Lagos time (e.g. 00:51 New York), and its API can't change them. `config/harness.json → publish`
  lists the platforms; `enabled: false` stops all publishing.
- Never twice: each platform's Buffer post id is saved the moment Buffer accepts it. If a platform failed or wasn't
  connected, fix it in Buffer and send `post vid_NNNN` again: only the missing ones are sent.
- Every post sets the network's "AI-generated" disclosure (TikTok, Instagram, YouTube). YouTube: Short, category
  Education, title = the topic. Buffer's API docs are saved in `docs/vendor/buffer-api.txt` (Actions → buffer-docs).

## WhatsApp replies (review by just texting)
```
you reply on WhatsApp ──► Meta ──► Vercel relay (relay/api/whatsapp.ts) ──► Actions: whatsapp-command ──► reply
                                    checks signature + your number           post/redo/kill/lesson here,
                                                                             edits → kobi-edit, "make" → kobi
```
- Each "video ready" alert is followed by the **preview video itself** (when the 24 h window is open). Swipe-reply
  to it, or just type. Exact words run straight away: `post` · `redo: why` · `kill: why` · `edit: what` ·
  `lesson: rule` · `status` · `make`. **Anything else** is read by one free-model call
  (`prompts/wa-command.md`), and it tells you what it understood and waits for `yes` (or `no`).
- **Questions get answers** ("explain idea 1", "what haven't I posted?", "why did vid_0008 fail?"): a second model call
  answers in plain words from a read-only snapshot (videos + statuses, totals counted by code, topic queue per pillar,
  waiting ideas with angles and sources, lessons, scout, commands; `prompts/wa-ask.md`). Answers never do anything:
  to act it tells you the exact command.
- Which video: the one you replied to → a `vid_NNNN` in your text → the only one waiting → it asks.
- Same message delivered twice by Meta runs once (`memory/wa-seen.json`). Unanswered questions expire after 1 h
  (`memory/wa-pending.json`). Voice notes/images get "type it out" for now.
- `post` approves AND queues it on Buffer (see Posting above).
- Relay env vars are listed at the top of `relay/api/whatsapp.ts`. Test without WhatsApp: Actions →
  **whatsapp-command** → type a message.

## Next phases
1. ~~WhatsApp replies~~ (done, see above).
2. Posting after `post`: IG Graph API + X API, TikTok manual or via an audited service.
3. Explainer templates built on the mascot + voice timings, then template fixes.

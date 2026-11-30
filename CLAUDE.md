# Working in this repo

Read `docs/HANDOFF.md` first (current state, what's running, open decisions), then `README.md`. This is Adonis's promo-video harness: free LLMs write drafts, code checks and
renders, Adonis approves. He learns from this code, so explain what you change and why.

## Rules
- Workers (free LLMs) only produce the **draft** JSON (`src/harness/draft.ts`). They never write code.
  Layout, frames and colours are done by `src/harness/compile.ts`.
- Never weaken a check (H0–H12, H1–H3) to make a run pass. Fix the draft, compiler or template instead.
- Never let anything post without a `post` decision from Adonis.
- No invented numbers, clients or claims anywhere (`knowledge/facts.md` is the source of truth).
- House style: solid colours + one accent, grain, no gradients/glow/Inter. Brand lives in `src/brand.ts`.
- Inspect real files before changing them; prefer small targeted edits; keep the scene schema, validator
  and templates in sync (they share `src/scene.schema.ts`).
- Work in phases: propose, wait for approval, implement only the approved scope, run tests, report exactly
  what passed (and whether LLM calls were real or the `fake.ts` script).

## Commands
`npm test` · `npm run typecheck` · `npm run e2e` (fake LLM + real render) · `npm run studio`
Offline sandboxes: `CHROME=/path/to/chrome npm run e2e` (fonts are bundled from npm, no Google Fonts needed).

## Social media skills (`.claude/skills/`)
16 skills from github.com/social-media-skills/skills (MIT, see `LICENSE-social-media-skills`), picked for this
harness: scripting (short-form-video-script, hook-writer, educational-content-and-how-to, youtube-shorts,
tiktok-script, reels-script, scripting-and-storyboarding), publishing (caption-writer, platform-specs-and-validation,
tiktok-video-publishing, instagram-reels-publishing, youtube-publishing-and-metadata, scheduling-and-queue) and
growth/measurement (analytics-and-reporting, tiktok-growth, instagram-growth). Use with discretion: their stats are
self-reported ("verify quarterly"), they assume a human films and WoopSocial publishes (here: code renders, Buffer
posts), and "brand-profile"/"voice-builder" = `src/brand.ts` + `knowledge/`. Their rules never override ours above.

## Motion-graphics skills (`.claude/skills/`, added 2026-11-28 at Adonis's request)
remotion-motion-graphics (haidrrrry, MIT), motion-effects + reference-to-motion (charlie947, MIT), motion-graphic
(JakeB-5, MIT; SKILL.md + references only, its HTML engine/scripts are not included: we render with Remotion),
kinetic-text-video (clueso, Apache-2.0). The official remotion-dev/skills has no licence file, so it isn't
vendored; install it from GitHub when needed. Their shared rules, applied in `src/remotion/explainer/`:
one object changing shape beats slides swapping; sound on the same frame as its move; exits faster than
entrances; stagger; idle things breathe; no particle bursts/glow/gradient heroes; render → look at frames → fix.

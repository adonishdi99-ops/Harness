# Plan: the free agents make the 3D videos (PROPOSAL, 31 Dec 2026, not approved or built)
Measured: the 45.7 s keyboard film (1,372 frames, 19 shots) drew on GitHub's free machines in 3 min 29 s with 10 jobs at once
(about 22 machine-minutes; run 52966470630, workflow `render-3d-test`). Real render, no LLM calls.
1. **Kit** (Claude, once): split samples/laptop + samples/keyboard scenes into `src/three/`: cast, sets, props, ~15 shot recipes with
   blanks (e.g. "pile up", "giant thumb", "word cards", "stage + board", "phone chat"). Each recipe has rules on text length and timing.
2. **Agents write JSON only** (rule 1 in CLAUDE.md stays): script + for each line a recipe name, cast, props, words. Code does cameras,
   motion, captions, sound. Schema + validator refuse unknown recipes or props, same as today.
3. **Checks:** existing facts/voice/judge checks, plus: caption never covers text, nobody out of frame, no shot under ~1 s, no recipe twice in a row.
4. **Render:** voice job -> parallel shot jobs -> join + sound -> kobi-media release -> WhatsApp approval. Posts only after `post`.
5. Start at 3 videos a week. Every few weeks Claude adds a few new recipes so it does not become "templates" again.
Risks: free LLMs are weak at visual jokes; repo must stay public; GitHub's terms say Actions is for the repo's own software project.

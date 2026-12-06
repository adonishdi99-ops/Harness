# Evergreen topics for Kobi Explains

Practical, save-worthy help for vibe coders and new devs. Edit freely from the GitHub web editor.

HOW THE PICKER WORKS
- Topics sit under `## pillar: name` headings. Each video takes the pillar used least recently (a pillar never
  used yet goes first, in the order below), then the first topic in it that hasn't been made. So inside a
  pillar, ORDER = PRIORITY. (Automatic trending picks are off: news comes as topic-scout ideas you approve.)
- Line format: `- id | title | angle | official URL(s)` (id: lowercase-with-dashes, never reuse one).
  The worker may only state facts from those pages (fetched fresh each run, linked in your review).
  Several URLs (separated by spaces) = several sources; every one must load or the topic waits.
  `https://page#section-name` starts the text at that heading (long pages are cut at 12,000 characters).
  A `https://github.com/owner/repo` link is read through the GitHub API: licence, last push and README.
  Archived repos, or repos with no push in a year, make the topic wait (we never recommend dead tools).
- Add `| list` at the end for a "save this" list video: 3–5 numbered "pick" cards, and every tool or step on
  them must be named in the sources (check E7, plain code, no model).
- `| countdown`: the same list, counted DOWN (5 → 1) with the strongest one last ("wait till the end"). The judge
  checks the last one really is the best, so the hook's promise is kept.
- `| parts`: one topic, TWO videos made in one run (Part 1: the problem + first half, ends "follow for Part 2";
  Part 2: one-line recap + the payoff). Badged "PART 1 OF 2". Uses 2 voice requests. Nothing posts until you've
  approved BOTH; then Part 1 goes in the next slot and Part 2 in the slot after.
- The `> ` line under a pillar says what belongs there (the topic scout reads it).
- New ideas: the topic scout (Actions → topic-scout, weekly or when a pillar runs low) sends you up to 5 on
  WhatsApp; "add 1 3" puts them at the end of their pillar here. You can still add lines by hand any time.
- Check every link: Actions → topics-check (also runs on every edit of this file).
Delete a line to drop a topic. Already-made topics are tracked in memory/topics.json, not here.

## pillar: ai-workflow
> Getting more out of AI coding tools: saving tokens, working in phases, habits that prevent broken code.
- claude-limit-waste | Your Claude limit runs out from waste | Your limit doesn't run out from hard work, it runs out from waste: code nobody asked for, the same files read again and again. Three open-source tools the sources describe: Ponytail, Graphify and OmniRoute. For each: the waste it cuts in plain words, and how to start. Only the savings numbers a README gives, none invented. | https://github.com/DietrichGebert/ponytail https://github.com/Graphify-Labs/graphify https://github.com/cheaper-inference/OmniRoute | list
- be-ambitious-prompt | You ask AI for the small fix | Ask for a small fix and you get a small fix: the ceiling is your request, not the model. Felix Rieseberg's "be more ambitious" prompt makes the model find the goal behind the task first. What it tells the model, when to paste it (before big tasks, not typo fixes), and that a skill version exists. | https://felixrieseberg.com/how-to-be-more-ambitious-a-tutorial-for-humans-with-models https://raw.githubusercontent.com/DannyMac180/skills/main/be-ambitious/SKILL.md
- claude-tokens | Stop wasting Claude tokens | Habits from Claude Code's own docs that cut token use: /clear between unrelated tasks, /compact with focus instructions, plan mode for complex tasks, moving workflow instructions from CLAUDE.md into skills, subagents for verbose work. Pick the most useful and say what each one changes. | https://code.claude.com/docs/en/costs.md#reduce-token-usage | list
- plan-first | Make Claude plan before it codes | Work in phases: plan mode lets Claude read and propose an approach you approve before it edits anything, so a wrong direction costs a plan, not a rewrite. How to turn it on and when it's worth it. | https://code.claude.com/docs/en/permission-modes.md#analyze-before-you-edit-with-plan-mode
- claude-md-short | Your CLAUDE.md is too long | Every line in CLAUDE.md is loaded on every task; keep only what Claude can't work out from the code (commands, misleading spots, decisions, things you corrected twice), and the commands that help trim it. | https://code.claude.com/docs/en/best-practices.md#keep-claude-md-short
- git-before-ai | Commit before you let AI edit | A commit before every big AI change means you can always roll back. | https://git-scm.com/book/en/v2/Git-Basics-Undoing-Things
- read-the-diff | Read what your AI changed | Accepting AI edits blindly breaks things you didn't touch; review the diff before you accept it. | https://git-scm.com/docs/git-diff
- ai-code-review | Ask your AI to review its own code | A second prompt that asks for bugs and security issues catches a lot. | https://code.claude.com/docs/en/common-workflows.md
- agent-autoloop-background | Let your CLI agent work in the background | Agent Autoloop runs a command-line agent on your own Windows, Mac or Linux machine, follows tasks through, and sends you a card only when it needs a decision. | https://github.com/KKKKhazix/agent-autoloop

## pillar: design
> Making sites look designed, not AI-made: typography, colour, layout, accessibility, design skills.
- design-inspiration | Where good-looking sites get their ideas | Your site looks AI-made because the AI never saw anything better. Galleries to steal layouts and motion from before you prompt: 60fps.design, retouche.dev and curated.design. For each: what you find there, and the move (screenshot one section and hand it to your AI as the reference). | https://60fps.design https://retouche.dev https://curated.design | list
- free-ui-libraries | Free libraries that make your site move | Open-source libraries you can drop into a vibe-coded site: React Bits, Motion Primitives, Apache ECharts and Anime.js. For each: one thing it makes easy that's hard by hand (an animated background, a chart, a hover effect), and its licence as advice. Best one last. | https://github.com/DavidHDev/react-bits https://github.com/ibelick/motion-primitives https://github.com/apache/echarts https://github.com/juliangarnier/anime | countdown
- app-polish-details | Small details that make an app feel expensive | The difference between "AI-made" and "feels like a real product" is small details users never name but always feel: the UI updating before the server answers (optimistic updates), smooth page transitions, numbers that don't jiggle (tabular numbers), headlines with no lonely last word (balanced text), and a double tap that never charges twice (idempotency keys, last: it costs money). One line of how for each. | https://react.dev/reference/react/useOptimistic https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API https://developer.mozilla.org/en-US/docs/Web/CSS/font-variant-numeric https://developer.mozilla.org/en-US/docs/Web/CSS/text-wrap https://docs.stripe.com/api/idempotent_requests | countdown
- less-flat-backgrounds | Your site looks flat. Fix the background | Backgrounds that make a design feel made, each a few lines of CSS or SVG: grain (SVG feTurbulence noise), blueprint and dot grids (repeating gradients) and frosted glass (backdrop-filter). Show the one line that makes each, and say to keep it subtle behind text so it stays readable. | https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feTurbulence https://developer.mozilla.org/en-US/docs/Web/CSS/gradient/repeating-linear-gradient https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter | list
- ai-slop-tells | Your site looks AI-made. Here's why | The giveaway defaults Anthropic's own frontend-design skill lists (the warm cream background, the SaaS-card kit, template chrome like ALL-CAPS eyebrow labels, fade-and-slide on every section) and what to choose instead. | https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md | countdown
- frontend-design-skill | One skill that un-slops your UI | What the frontend-design skill makes Claude do instead of its generic defaults (a design plan first, deliberate fonts and colours, one bold element), and how to add it. | https://claude.com/resources/articles/improving-frontend-design-through-skills https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md
- text-contrast | Nobody can read your grey text | Low-contrast text fails people on phones in sunlight and people with low vision; the contrast ratio rule and how to check yours. | https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html

## pillar: free-tools
> Free or open-source alternatives to paid tools (run locally or self-hosted), with their real licence limits.
- free-voice-ai | Free alternatives to ElevenLabs | Free voice tools that run on your own machine: VoiceStudio, Kokoro and Piper. For each: what it does and its licence, and say plainly when model weights are non-commercial so nobody uses them for client work by mistake. | https://github.com/debpalash/VoiceStudio https://huggingface.co/hexgrad/Kokoro-82M/raw/main/README.md https://github.com/OHF-Voice/piper1-gpl | list

## pillar: skills-plugins
> Claude skills, plugins, MCP servers and new Claude Code features: what each makes Claude do instead.
- claude-design-plugins | Make Claude design like a designer | Free add-ons that stop Claude making generic UI: Hallmark (a design skill with themes), Unslop (redesigns AI-looking interfaces), Astryx (Meta's open-source design system built for agents) and 21st.dev Magic (UI components through MCP). For each: the moment you'd reach for it and how to install it. Use the sources' real numbers (posts online say "50 themes"; check). | https://github.com/Nutlope/hallmark https://github.com/heydamir/unslop https://github.com/facebook/astryx https://github.com/21st-dev/magic-mcp | countdown
- modern-web-guidance | Your AI writes yesterday's web code | AI models learned the web from old code, so they reach for old tricks and extra libraries. Google's Chrome team made Modern Web Guidance: skills that teach coding agents today's web features and what each browser supports. What it fixes, the one install command, and the real numbers from the source. | https://developer.chrome.com/blog/modern-web-guidance-v1 https://developer.chrome.com/docs/modern-web-guidance/get-started
- claude-skills | What are Claude Skills? | Skills are folders with a SKILL.md that Claude loads only when they're relevant; what they're good for and how to start one. | https://claude.com/docs/skills/overview.md
- skills-not-claude-md | Move this out of your CLAUDE.md | CLAUDE.md loads every session, skills load only when used: move workflow instructions (PR reviews, migrations) into skills to keep your base context small. | https://code.claude.com/docs/en/costs.md#move-instructions-from-claude-md-to-skills
- claude-md | Give Claude your project rules | A CLAUDE.md file tells Claude Code your commands, conventions and rules at the start of every session; what to put in it and what to leave out. | https://code.claude.com/docs/en/memory.md
- claude-code-plugins | Claude Code plugins, explained | A plugin bundles skills, agents, hooks and MCP servers into one install; how to find and install them, and only trusting sources you know. | https://code.claude.com/docs/en/plugins/overview.md
- plugin-marketplaces | Where to find Claude Code plugins | Marketplaces are catalogs of plugins; the official one and how to browse and install from it. | https://code.claude.com/docs/en/discover-plugins.md
- matt-pocock-agent-skills | Matt Pocock's agent skills for real engineering | Install Matt Pocock's MIT-licensed skills from his GitHub repo. They are small, composable, and designed for real engineering workflows rather than vibe coding, working with any model. | https://github.com/mattpocock/skills

## pillar: after-launch
> What people forget after shipping: privacy policy, legal pages, security contact, bills, backups, monitoring.
- before-you-publish | Do this before you publish your site | What looks amateur the second someone opens your link: the default favicon, an "Untitled" browser tab, an ugly Google result with no description, and pages Google never finds. For each: what people see without it, and the one fix (favicon, title, meta description, sitemap). Strongest last. | https://developers.google.com/search/docs/appearance/favicon-in-search https://developers.google.com/search/docs/appearance/title-link https://developers.google.com/search/docs/appearance/snippet https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview | countdown
- privacy-policy | You shipped without a privacy policy | What a privacy notice has to tell users (what you collect, why, who you share it with, how long you keep it, their rights), and that app stores ask for one. General info, not legal advice. | https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/ https://support.google.com/googleplay/android-developer/answer/10144311
- security-txt | Where do people report your bugs? | A security.txt file tells researchers how to report a vulnerability, so it doesn't go unreported; where the file goes and the fields it needs (as the sources write them, exact formats included). | https://securitytxt.org https://www.rfc-editor.org/rfc/rfc9116.html#location-of-the-security-txt-file
- security-headers | Headers your site is missing | A few HTTP response headers that browsers use to block common attacks; which ones and what each stops. | https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html | list
- free-tier-bills | Free tiers that turn into bills | Set spending limits and billing alerts before a traffic spike does it for you. | https://vercel.com/docs/spend-management
- backups | You have no backups | Know where your data lives and how to restore it before something deletes it. | https://supabase.com/docs/guides/platform/backups
- logs | You can't fix what you can't see | Basic logging and error tracking so you know when your app breaks before users tell you. | https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html

## pillar: clients
> The business side for solo devs: being findable, a portfolio that shows your work, getting and keeping clients.
- get-found-after-launch | Your site is live. Nobody can find it | Live isn't found. Free steps after launch: Google Search Console (see if Google even knows you exist), a robots.txt check (are you blocking crawlers by accident?), and PageSpeed Insights (a slow page loses people). For each: what you find out and the one thing to do. | https://support.google.com/webmasters/answer/9128668 https://developers.google.com/search/docs/crawling-indexing/robots/intro https://developers.google.com/speed/docs/insights/v5/about | list
- marketing-connectors | Let Claude do your marketing research | Connectors that let Claude work with your real data instead of guessing: Apify (pull reviews, competitors and trends from sites), Notion (a place for Claude to keep that research) and HubSpot (your contacts and deals from chat). For each: one real task you'd hand it, and how to connect it. | https://docs.apify.com/platform/integrations/mcp https://developers.notion.com/docs/mcp https://developers.hubspot.com/mcp | list
- google-business-profile | Let local clients find you | A free Google Business Profile puts you on Google Search and Maps; how to add or claim one and get it verified. | https://support.google.com/business/answer/2911778
- github-portfolio | Turn your GitHub into a portfolio | A profile README and pinned repos make your GitHub show your best work first, the page clients and employers actually open. | https://docs.github.com/en/account-and-profile/how-tos/profile-customization/managing-your-profile-readme https://docs.github.com/en/account-and-profile/how-tos/profile-customization/pinning-items-to-your-profile

## pillar: ship-safe
> Security basics for vibe-coded apps: secrets, database rules, auth, input, dependencies, AI-feature risks.
- env-files-in-git | Your .env file is on GitHub | Committing .env leaks every secret; check .gitignore, and rotate anything already pushed. | https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository
- supabase-rls | Your database might be wide open | Supabase/Firebase tables without row-level security rules can be read by anyone with your public key; how to check and turn rules on. | https://supabase.com/docs/guides/database/postgres/row-level-security | parts
- rate-limiting | One user can burn your AI budget | Without rate limits, a script can call your AI route thousands of times; add per-user limits and a spending cap. | https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/
- prompt-injection | Users can hijack your AI feature | Text from users or web pages can carry instructions your AI follows; keep secrets and powerful tools away from it. | https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- client-side-checks | Hiding a button isn't security | Anything checked only in the browser can be skipped; check permissions on the server. | https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- error-messages | Your error messages talk too much | Raw errors can show stack traces, keys and database details to users; log them, show a short message. | https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html
- dependencies | That package might not be safe | AI can suggest packages that are abandoned or don't exist; check before you install. | https://docs.npmjs.com/threats-and-mitigations
- localhost-to-prod | Works on my machine | Things that break when you deploy: env variables, URLs, CORS; a short pre-launch check. | https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
- input-validation | Never trust user input | Validate what users send on the server, not just in the form. | https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
- auth-yourself | Don't build login from scratch | Use a proven auth provider instead of rolling your own password handling. | https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html

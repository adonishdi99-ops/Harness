# Evergreen topics for Kobi Explains

Always-useful advice for vibe coders and new devs. The daily run takes the first topic here that
hasn't been made yet, so ORDER = PRIORITY. Edit freely from the GitHub web editor:
`- id | title | angle` (id: lowercase-with-dashes, never reuse one; angle: what the video should land).
Topics about AI tools change fast, so they end with `| official docs URL`: the worker may only state facts
from that page (it's fetched fresh each time and linked in your review).
Delete a line to drop a topic. Already-made topics are tracked in memory/topics.json, not here.

- env-files-in-git | Your .env file is on GitHub | Committing .env leaks every secret; check .gitignore, and rotate anything already pushed.
- claude-md | Give Claude your project rules | A CLAUDE.md file tells Claude Code your commands, conventions and rules at the start of every session; what to put in it and what to leave out. | https://code.claude.com/docs/en/memory.md
- supabase-rls | Your database might be wide open | Supabase/Firebase tables without row-level security rules can be read by anyone with your public key; how to check and turn rules on.
- rate-limiting | One user can burn your AI budget | Without rate limits, a script can call your AI route thousands of times; add per-user limits and a spending cap.
- claude-skills | What are Claude Skills? | Skills are folders with a SKILL.md that Claude loads only when they're relevant; what they're good for and how to start one. | https://claude.com/docs/skills/overview.md
- read-the-diff | Read what your AI changed | Accepting AI edits blindly breaks things you didn't touch; review the diff before you accept it.
- git-before-ai | Commit before you let AI edit | A commit before every big AI change means you can always roll back.
- claude-code-plugins | Claude Code plugins, explained | A plugin bundles skills, agents, hooks and MCP servers into one install; how to find and install them, and only trusting sources you know. | https://code.claude.com/docs/en/plugins/overview.md
- backups | You have no backups | Know where your data lives and how to restore it before something deletes it.
- prompt-injection | Users can hijack your AI feature | Text from users or web pages can carry instructions your AI follows; keep secrets and powerful tools away from it.
- plugin-marketplaces | Where to find Claude Code plugins | Marketplaces are catalogs of plugins; the official one and how to browse and install from it. | https://code.claude.com/docs/en/discover-plugins.md
- free-tier-bills | Free tiers that turn into bills | Set spending limits and billing alerts before a traffic spike does it for you.
- client-side-checks | Hiding a button isn't security | Anything checked only in the browser can be skipped; check permissions on the server.
- error-messages | Your error messages talk too much | Raw errors can show stack traces, keys and database details to users; log them, show a short message.
- dependencies | That package might not be safe | AI can suggest packages that are abandoned or don't exist; check before you install.
- localhost-to-prod | Works on my machine | Things that break when you deploy: env variables, URLs, CORS; a short pre-launch check.
- input-validation | Never trust user input | Validate what users send on the server, not just in the form.
- auth-yourself | Don't build login from scratch | Use a proven auth provider instead of rolling your own password handling.
- logs | You can't fix what you can't see | Basic logging and error tracking so you know when your app breaks before users tell you.
- ai-code-review | Ask your AI to review its own code | A second prompt that asks for bugs and security issues catches a lot.

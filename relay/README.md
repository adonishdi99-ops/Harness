# harness-relay

Meta WhatsApp webhook → GitHub `whatsapp-command` workflow. One file: `api/whatsapp.ts`, no dependencies.
Vercel project root directory = `relay`. Webhook URL: `https://<project domain>/api/whatsapp`.
Env vars and what each one is: see the comment at the top of `api/whatsapp.ts`. Tests: `test/wa-command.test.ts`.

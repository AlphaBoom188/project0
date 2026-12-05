# Production Readiness

Goal: a product that serves hundreds, then thousands, of users reliably. This file tracks what's done, how the app runs today, and what's planned (owner decisions from 2026-11-19).

## How it runs today (self-hosted on the owner's Mac)

| Piece | How |
|---|---|
| Backend | `node backend/index.js` on port 3000 |
| Public URL | ngrok **static** free domain (`https://<domain>.ngrok-free.dev`); LINE webhook, LIFF endpoint and Google redirect point here, so restarts don't change them |
| Supervision | `deploy/macos/install.sh <domain>` installs three LaunchAgents: backend and tunnel (restart on crash, start at login) and keep-awake (`caffeinate -s -i`: no sleep on AC power). Logs go to `~/Library/Logs/expense-tracker/`. `deploy/macos/uninstall.sh` reverses it. |
| LIFF release | The backend agent sets `LIFF_DIR=~/expense-tracker-release/current`, a symlink to `releases/<time>-<commit>/liff-app` exported from git by `npm run release` (committed files only; atomic swap; `status`, `rollback`; last 5 kept, but never the release `current-backend` pointed at before the swap or one a running process uses). Working-tree edits never reach phones. After a release, a launchd crash-restart starts the newly released backend, so release only when a restart is OK. `install.sh` makes the first release. |
| Database | Supabase (free tier). It pauses when idle and keeps no backups of its own, so `jobs/nightlyBackup.js` copies the database and storage to `~/Backups/expense-tracker` at 03:00 (last 14 kept; `npm run backup` by hand; restore with `node scripts/restore.js <folder> [--confirm] [--user <id>]`). |

**Before installing the services:** stop the backend and ngrok you started by hand (port 3000 must be free), then run the installer with your static domain.

## Done (Phase 1: code)

- **Ops agent** (`backend/services/opsAgent.js`, migration 017):
  - Records every logged error (it wraps `console.error`, plus unhandled rejections and uncaught exceptions), grouped by fingerprint in `error_events`.
  - A 5-minute watchdog checks the database and classifies each error. Small ones are marked handled: transient upstream timeouts, 429s and 5xxs, the post-migration schema-cache blip, a known error recurring a little.
  - Big ones go to the owner's LINE (`OWNER_LINE_USER_ID`): crashes, failed jobs, a new kind of error, repeats of 5 or more in 15 minutes, a dependency failing 20 or more times, a missing table after 15 minutes, a spike of 50 or more, or the database unreachable for 10 minutes. There's a 6-hour cooldown per problem.
  - With `ANTHROPIC_API_KEY` set and `@anthropic-ai/sdk` installed, each alert includes a short diagnosis from Claude Opus 5.5 (effort `low`, server-side refusal fallback enabled). Without them, alerts are a structured summary.
- **Run-once jobs:** `opsAgent.runOnce(job, slot)` plus the `job_runs` primary key, so the digest, recurring rules, reminders and the watchdog run once per slot even across restarts or several processes. If the table is missing, jobs still run (unguarded).
- **Startup checks:** a missing required setting exits with a clear message.
- **Graceful shutdown on SIGTERM/SIGINT:** stop cron, finish in-flight requests, flush the error buffer.
- **Security headers** (`nosniff`, referrer policy, permissions policy), no `X-Powered-By`, and **CORS off by default** (`CORS_ORIGINS` to allow).
- **Composite index** `transactions(line_user_id, transaction_date DESC)` for the main read path.
- **Delete my account (PDPA):** `DELETE /api/users/:u` with `{ confirm: "DELETE" }` erases every table and the receipt thumbnails; Settings → Danger Zone → Delete My Account (two confirmations).
- **Group-ledger consent** (migration 018): group shares reach personal ledgers only for app users who haven't opted out.
- Earlier the same day: **API authentication** (LINE tokens), **rate limits** on paid AI endpoints, the security-review fixes. See `FEATURES.md`.

## To do now (owner)

1. Run migration `017_ops_watchdog.sql`, then `NOTIFY pgrst, 'reload schema';`.
2. Stop the hand-started backend and ngrok, then run `deploy/macos/install.sh <your-static-domain>`.
3. Set up a free external uptime monitor (e.g. UptimeRobot) on `https://<domain>/health` with email alerts. The ops agent can't alert you if the whole Mac or tunnel is down.
4. Optional: add `ANTHROPIC_API_KEY` to `backend/.env` and run `npm install @anthropic-ai/sdk` in `backend/` for AI diagnoses in alerts.

## Planned

**Before real growth (hundreds of users):**
- **Supabase Pro** (no pausing, daily backups; consider point-in-time recovery).
- **A LINE Official Account plan** sized to push volume (digest, reminders, alerts).
- **OpenAI monthly spend limit** and billing alerts.

**Moving off the Mac:**
- **Render, Singapore** (the earlier recommendation): Docker web service, auto-deploy from GitHub, the host's subdomain first, then the owner's domain.
- Set `AUTH_TEST_BYPASS=false` there.
- Update the LINE webhook, the LIFF endpoint and the Google redirect URL.

**More than one server instance:**
- Move in-memory state to Postgres (or Redis): the bot's pending Confirm/Cancel (`pendingConfirmations.js`) and the rate-limit buckets (`rateLimit.js`).
- Caches can stay per instance: the token cache, the group cache, `seen` members.
- The cron jobs are already safe via `job_runs`.

**Operations:**
- Ops dashboard: done 2026-12-03 (Account › Owner › Ops dashboard).
- Optional: more than one `OWNER_LINE_USER_ID` (comma-separated) so a co-developer also gets production alerts and the dashboard.
- A **full AI ops agent** (owner: future): Claude investigates each new error type (logs and code) and proposes fixes, behind human approval.
- Log rotation for `~/Library/Logs/expense-tracker/`, and an orphaned-thumbnail sweep.

**Privacy and legal:**
- **Finalize the legal pages** (drafts exist in English and Thai: `liff-app/privacy.html`, `privacy-th.html`, `terms.html`, `terms-th.html`). Fill in the [bracketed] items (operator name, address, contact email, bot name, Supabase region, effective date, backup retention), have them reviewed under Thai law, remove the draft notices, then set the privacy policy URL in the LINE Developers Console (LIFF app and Official Account).
- Data export for users (PDPA access right): done 2026-12-03 (Settings › Privacy & data › Download my data).
- Before launch: the official PromptPay artwork and the Thai QR Payment brand guidelines (clear space, minimum size) to replace the third-party `liff-app/img/promptpay-logo.svg`.

**Model routing (built 2026-12-04; defaults approved by the owner)**
- `services/aiCall.js` stays the only entry point. `services/aiRoutes.js` maps each task to an ordered list of `provider:model`; `services/aiProviders.js` holds the providers (OpenAI, Typhoon; add one there). A timeout, 5xx/429, network error or a reply that isn't the JSON asked for moves to the next entry; code validation (validAmount, validDate, cleanText) is unchanged.
- Overrides without a deploy: `AI_ROUTE_<TASK>=provider:model[,fallback]` (tasks: VISION, TEXT_PARSE, CATEGORIZE, STATEMENT_CATEGORIES, FORWARD, VOICE, REMINDER_PARSE, PERSONA); `AI_PROVIDER_<NAME>=off` turns one provider off (`AI=off` still turns off all).
- Every attempt is an `ai_usage` row with its provider and model (migration 037, applied 2026-12-04); the ops dashboard shows cost per task per model.
- Provider rule: no DeepSeek or Qwen hosted APIs (data stored in China); their open models only when hosted outside China with no data retention. **Typhoon chat (typhoon-v2.5-30b-a3b-instruct) is built on Qwen3 30B-A3B and its free hosted API collects usage data, so it stays off user text** (owner agreed 2026-12-04). Typhoon ASR stays first for voice.

Evaluation (`node scripts/ai-route-eval.js --runs 2`, synthetic fixtures, 2026-12-04; cost per 1,000 calls at list price):

| Task | gpt-4o-mini (before) | Chosen default | Others measured |
|---|---|---|---|
| Text entry parse (5 phrasings the local parser can't read) | 10/10, $0.032 | **gpt-5-nano** 10/10, $0.021 | gpt-5.4-nano 10/10 $0.060; gpt-4.1-mini 10/10 $0.092; Typhoon 10/10 (not eligible) |
| Categorize (8 descriptions) | 16/16, $0.015 | **gpt-4o-mini** (unchanged) | gpt-5-nano 14/16; gpt-5.4-nano 13/16; gpt-4.1-mini 16/16 $0.042 |
| Statement categories (2 batches of 4) | 4/4, $0.068 | **gpt-5-nano** 4/4, $0.029 | gpt-5.4-nano 4/4 $0.096; gpt-4.1-mini 4/4 $0.181 |
| Reminder parse (5 phrasings the local parser can't read) | 10/10, $0.100 | **gpt-4o-mini** (unchanged) | gpt-5-nano 4/10; gpt-5.4-nano 10/10 $0.156; gpt-4.1-mini 10/10 $0.267 |
| Forwarded chats (2 chats) | 4/4, $0.093 | **gpt-5-nano** 4/4, $0.058 | gpt-5.4-nano 4/4 $0.171; gpt-4.1-mini 4/4 $0.230; Typhoon timed out |
| Vision: slip, 50 ทวิ, not-a-slip | 6/6, $2.23 | **gpt-4.1-mini** 6/6, $0.65 | gpt-5-nano 2/6; gpt-5.4-nano 4/6 |
| Voice (Thai m4a, 3 runs) | — | **Typhoon ASR** 3/3, free beta | gpt-4o-mini-transcribe 3/3, $0.10 (fallback) |

gpt-4.1-nano is retired (404). The chosen models keep gpt-4o-mini as their fallback. Rerun the script before changing a default, and when OpenAI or Typhoon change models.

**Next after this round (owner decision 2026-12-04, not built yet): bot persona**
- The user picks a bot persona when they start (the first chat with Muek or the app's first run), and can change it later in Account › Settings.
- To decide when we build it: the persona list and each one's voice (all still follow `services/voice.js` rules: no ครับ/ค่ะ, no emoji), where the choice is stored (a `users` column), and how it reaches the bot replies, cards and the optional AI small-talk reply (`PERSONA_AI`).

**Next big item (owner 2026-12-05): two-way Google Calendar.** Today the app reads Google Calendar (read-only scope) and shows events on the Tasks timeline. Plan:
1. Ask for the `https://www.googleapis.com/auth/calendar.events` scope (write) in the Google OAuth consent screen, next to the current read-only one; existing users re-consent the first time they turn on "Also add to Google Calendar".
2. Google's verification review for that sensitive scope: a public privacy policy URL on a verified domain, the app's home page on that domain, a demo video of the consent and the feature, and the scope justification. **Depends on moving prod to a real domain** (the backlog item below): the ngrok domain can't be verified.
3. Event creation in Tasks gets "Also add to Google Calendar": creates the event in the user's primary calendar and stores `reminders.google_event_id` (migration). Edits and deletes in Muek update or delete the Google event; changes made in Google (title, time, deletion) come back on the next read (sync token or `updatedMin` polling) and update the Muek item.
4. Reading existing events stays as it is today.
5. Privacy pages (both languages): Muek writes events to your Google Calendar when you choose to, and what it stores (the event id); the token stays encrypted (`GCAL_TOKEN_KEY`).

**Backlog, high priority (owner 2026-12-04): move prod off the laptop.** The Mac sleeping (lid closed on battery) is the biggest uptime risk now that testers use the app: prod goes offline and the 03:00 backup is skipped. Options (prices are rough list prices from memory, to confirm before choosing; pick a Singapore region, next to the users and close to the Supabase project):

| Option | Rough cost | Effort | Notes |
|---|---|---|---|
| Render (Starter web service) | about $7/month | Low: deploy from GitHub, HTTPS and domain included | Always on (not the free tier, which sleeps). Cron runs in-process as now. |
| Railway (Hobby) | about $5/month plus usage | Low: GitHub deploy, HTTPS included | Usage billing; set a spending limit. |
| Fly.io (shared-cpu, 512 MB) | about $5-10/month | Medium: Dockerfile and `fly.toml` | Volumes for local backups; fine-grained regions. |
| Small VPS (DigitalOcean, Vultr, Linode or Hetzner in Singapore) | about $5-7/month | Highest: OS updates, TLS (Caddy), process manager, firewall | Cheapest for always-on; we own the patching. |

Work the move needs whichever we pick: replace macOS `afconvert` (m4a to WAV for Typhoon) with `ffmpeg`; replace the LaunchAgents (backend, tunnel, keep-awake, logrotate) with the platform's process and logs; keep `DISABLE_CRON` off on exactly one instance; move `BACKUP_DIR` to a persistent volume or object storage (and keep the owner's local copy); swap the ngrok domain for the platform's HTTPS domain and update the LINE webhook, the LIFF endpoint and `PUBLIC_BASE_URL`; secrets in the platform's env; update the privacy pages (where the server runs and who hosts it). Suggested first step: Render or Railway in Singapore, since both are the least work and cost about the same as a VPS.

**Backlog (owner, 2026-12-03; not scheduled):**
- **Subscriptions via Opn Payments (Omise):** monthly by card with the Schedule API (renewal days 1-28), annual by card or one-off PromptPay. Retries for failed cards and a "Manage plan" page built by us. Blocked on registering a company and choosing pricing. PromptPay QR for bills stays as it is (generated locally, no gateway).
- **Bank details with logos:** a bank picker with logos in Payment details; on pay pages "[logo] KBank ••2222 · Copy" next to the QR. "Save QR" needs a fallback for LINE's iPhone browser (long-press to save, or share the QR to yourself). Use the banks' official logo files.
- Strict JSON-schema AI outputs (`json_schema` instead of `json_object`).
- The paid persona eval suite (`tests/openai/persona.test.js`).
- **Tasks lists, stars and manual order** (board TasksC): to-do lists, starring and drag-to-order need new reminder columns (list, starred, position) and a list API.
- **Holding sparklines and price alerts** (board InvestC): a small price line per holding (needs stored daily prices or a cached Yahoo series) and alerts when a price crosses a level (needs a price-watch job and a LINE push type).
- On hold: joint tax filing comparison; more statement banks (SCB, KTB, credit cards; needs sample PDFs).

# Muek -- Development Guide

**Muek** (หมึก, formerly Expense Tracker) is a Thai personal-finance app. Only user-facing text uses the name: the repo, folders, tables, env vars, buckets, LaunchAgent labels and the iOS bundle id `com.expensetracker.app` keep their old identifiers. **Backend:** Node.js/Express on Supabase (Postgres). **Clients:** a LINE MINI App (LIFF, `liff-app/`, the main client), a LINE Bot (chat, voice, receipt photos, group bill collection), and an older SwiftUI iOS app. LINE Login is the only identity; `line_user_id` is the primary key everywhere.

Detailed per-feature notes (design decisions, edge cases, how each was verified) live in **`docs/FEATURES.md`**. How production runs and what's planned: **`docs/PRODUCTION.md`**. Read the relevant section there before changing a feature. This file covers what every session needs.

## Run it

```bash
cd backend
npm install
cp .env.example .env   # fill in credentials
npm start              # port 3000; also serves the LIFF app at /liff and runs the cron jobs
```

**Shipping:** production serves pinned copies of the **committed** `liff-app/` (`LIFF_DIR=~/expense-tracker-release/current`) and, since 2026-12-05, of `backend/` (the LaunchAgent runs `~/expense-tracker-release/current-backend/index.js`, which links the repo's `node_modules` and `.env`), so editing files or switching branches in the working tree never changes prod. `npm run release -- <ref>` (e.g. `main`) exports both at that commit; a backend change then needs a prod restart (owner's OK). After a change is committed and QA'd: `cd backend && npm run release` (atomic symlink swap, no restart; `npm run release -- status` shows what's live and what's unreleased; `-- rollback` points back at the previous release; the last 5 are kept). Test servers don't set `LIFF_DIR`, so they serve the working tree. Backend changes still need a prod restart.

**Environment (`backend/.env`):**
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: the backend is trusted and bypasses RLS, so **every query must scope by `line_user_id`** itself. Never ship this key to a client.
- `OPENAI_API_KEY` (with billing): receipt OCR, text/voice expense parsing, auto-categorization, statement categories, voice fallback.
- `LINE_MESSAGING_CHANNEL_SECRET` + `LINE_MESSAGING_CHANNEL_ACCESS_TOKEN` (bot), `LINE_LOGIN_*` (iOS login), `LIFF_ID`.
- `PUBLIC_BASE_URL`: the public HTTPS origin (the tunnel). LINE Flex cards load their icons and the Muek octopus from `$PUBLIC_BASE_URL/liff/img/`; without it the cards render without icons.
- AI cost controls (`services/aiCall.js`): `AI=off` is the kill switch (photo/voice replies fall back to "type it instead"), `AI_USER_DAILY_TOKENS` (default 150000) caps one user's day, `AI_USAGE=off` stops the usage counter, `PERSONA_AI=on` turns on the optional AI reply for small talk (off by default), `LINE_MONTHLY_QUOTA` (default 300) for the push projection.
- Optional: `TYPHOON_API_KEY` (Thai speech-to-text, else OpenAI); `GOOGLE_OAUTH_*` (verified export email and read-only Google Calendar, else 501; `GCAL_TOKEN_KEY` optionally keys the calendar-token encryption); `APPS_SCRIPT_EMAIL_WEBHOOK_URL` + `APPS_SCRIPT_SHARED_SECRET` (CSV email relay, see `docs/APPS_SCRIPT_EMAIL_RELAY.md`, else 501).
- Backups: `BACKUP_DIR` (default `~/Backups/expense-tracker`, never inside the repo), `BACKUP_KEEP` (default 14), `BACKUP=off`.
- `DISABLE_CRON=1` for any extra server instance (below). It also skips the ops agent there.
- `OWNER_LINE_USER_ID` (who gets production alerts on LINE); optional `ANTHROPIC_API_KEY` (adds a Claude diagnosis to alerts; needs `@anthropic-ai/sdk`); `OPS_AGENT=off`; `CORS_ORIGINS`.
- `DEV_LIFF_STUB=1` (**local QA only**, never in production): `/liff/?devuser=test_x` swaps the LINE SDK for a stub (`services/devLiffStub.js`) so a plain browser opens the app as that `test_` user; only on direct loopback and only for `test_` ids, otherwise 404 / the untouched page. See `docs/QA.md`.
- `AUTH_TEST_BYPASS=false` removes the local `test_` bypass, e.g. behind a proxy that doesn't add `X-Forwarded-For`.
- `AUTH_REQUIRED=false` disables API authentication (default on; see Conventions). `EXPORT_LINK_SECRET` is optional; by default it's derived from the service role key.

**LINE setup:** the LIFF app's scopes must include **openid**, or `liff.getIDToken()` returns null and every API call gets 401. Then a public HTTPS tunnel (e.g. `ngrok http 3000`). Register the webhook as `https://<tunnel>/api/line/webhook` and the LIFF endpoint as `https://<tunnel>/liff/`. The LINE Login and Messaging API channels must be linked, so app logins and webhook events share one `line_user_id`. Group chats need "Allow bot to join group chats" turned on. The two-tab rich menu (Money | Tasks) is deployed with `node scripts/richmenu.js deploy|status|remove` (Messaging API, never at server start): see **`docs/RICH_MENU.md`**.

**After a migration**, PostgREST may 500 with `Could not find the table ... in the schema cache` for about a minute. Run `NOTIFY pgrst, 'reload schema';` in the SQL Editor to clear it immediately.

## Tests

```bash
cd backend
npm start                 # in another terminal; suites go through the real HTTP API
npm test                  # api + liff suites, free (~6 min)
npm test -- statement     # only suites whose path contains "statement"
npm test -- -v            # full output
npm run test:openai       # tests/openai/: real OpenAI calls (a few cents)
npm run qa:smoke          # ~25 s deploy smoke test (liff/qa_smoke)
```

Exploratory QA through the Playwright MCP, with seeded synthetic data (`npm run qa:seed`, `qa:serve`, `qa:reset`) and the local `DEV_LIFF_STUB` login: see **`docs/QA.md`**.

- **Auth in tests.** Requests for `test_…` users made directly on this machine (loopback, no `X-Forwarded-For`) skip the LINE token check, so suites must use `test_` ids for any HTTP call. Random `U<hex>` ids are fine only for in-process webhook tests.
- **Real database.** Suites run against the Supabase project in `.env`. Create only `test_`-prefixed or random `U<hex>` users, delete everything you create, and never call a job's all-users entry point unscoped (`processDueRecurringTransactions`, `sendDailyDigest`, `sendActivityReminder` and `sendPayWindowReminders` take `{ lineUserId }`).
- **Leftovers:** a suite stopped part-way skips its cleanup, and its `test_` users stay in the real database (their reminders even try to push). `tests/run.js` runs `scripts/test-cleanup.js` at the start (`test_` users 60+ minutes old) and at the end or on Ctrl-C/kill (ones created during the run); `npm run test:cleanup` erases every `test_` user and the groups whose members were all `test_` (`--dry-run`, `--min-age`, `--since`, `--prefix`; `TEST_CLEANUP=off` skips it in the runner; the runner always keeps `test_qa` and its `test_qa_*` helpers (group members, the first-week `test_qa_new`), via `--keep test_qa`). `liff/voice_entry` and `liff/listening_sheet` (fake microphone) time out on a busy machine: the runner retries a failure of either once after the rest of the run, and only the retry counts. Two test runs at once erase each other's new users at their end-of-run cleanup: run suites one run at a time. It uses the same erase as account deletion (`services/accountErase.js`). Random `U<hex>` ids look like real ones and are never cleaned.
- **Testing changed backend code:** run a second instance with `DISABLE_CRON=1 PORT=3100 node index.js` and `TEST_BASE_URL=http://localhost:3100 npm test`. `DISABLE_CRON=1` is mandatory: two processes running the jobs means users get every LINE push twice.
- **Layout:**
  - `tests/api/`: REST, pure-math and webhook-with-stubs suites.
  - `tests/liff/`: headless Chrome via `playwright-core` (`channel: 'chrome'`). They route `static.line-scdn.net` to a stub `liff` object, which is how LIFF code is tested without a phone.
  - `tests/openai/`: paid, opt-in suites.
  - `tests/fixtures/`: synthetic data only (receipt, Thai voice m4a, KBank/BBL statement builders that also write real PDFs, group seed).
  - `tests/.output/`: screenshots (gitignored).
  - `tests/lib.js`: `BASE`, `BACKEND`, `FIXTURES`, `OUTPUT`.
- **Suite contract:** a plain Node script that prints `PASS:` / `FAIL:` lines and exits non-zero on failure. A suite with zero PASS lines counts as failed.
- **Headless gotchas:** `getUserMedia` hangs in headless Chrome on macOS, so `liff/voice_entry` fakes the mic with a WebAudio stream. Elements inside a hidden sheet count as hidden: wait for the sheet before asserting. Assert from the API's own figures where the calendar matters (e.g. dividends projected "this year").
- **Not included on purpose:** a real-email export test, the old full OCR harness (covered by `openai/line_webhook`), password-protected statement PDFs (needs a library to generate).

## Conventions and gotchas

- **Asia/Bangkok calendar everywhere.** Every day, week, month and billing-cycle boundary is Bangkok midnight, never UTC. The backend uses `services/bangkokDay.js` (`bangkokParts`, `bangkokMidnight`, `getBangkokDayRangeISO`, `getBangkokYmd`); `liff-app/app.js` mirrors it. Bangkok has no DST, so +7h is exact. Form dates are stamped `T12:00:00Z` (19:00 Bangkok, same date). Transaction-list day headers and the streak use the phone's local time.
- **API authentication** (`services/lineAuth.js`):
  - Every router registers `router.param('line_user_id', requireOwnUser)`, and `POST /api/users` uses `requireBodyUser`. The request must carry `Authorization: Bearer <token>` for that user: a LIFF **ID token** (verified with LINE against the LIFF_ID prefix channel or `LINE_LOGIN_CHANNEL_ID`) or a LINE Login **access token**. Verified tokens are cached until they expire.
  - Outcomes: 401 `auth_invalid` for a missing or invalid token, 403 `forbidden` for someone else's id, 503 if LINE can't be reached.
  - Public by design: `/health`, the LINE webhook (it has its own signature check), LINE/Google login and callbacks, `/bills/public/*` and `/b/:bill_id`.
  - CSV download is a navigation and can't send headers, so the app first `POST`s `/transactions/:u/export-link`, which returns the query HMAC-signed for 2 minutes. The tax summary uses the same scheme (`/tax/:u/:year/export-link`) and only accepts links signed with `kind=tax`.
  - The LIFF app sends `liff.getIDToken()` from `apiRequest()`. A 401 `auth_invalid` triggers one silent `liff.login()`, guarded against loops.
  - The iOS app stores the LINE access token from `/line/callback` in the Keychain (`KeychainStore.swift`) and sends it on every request. On a 401 it logs out to the login screen.
- **Housekeeping** (`services/housekeeping.js`, from the watchdog on prod): disk alert below `DISK_ALERT_GB` (10), scratch files older than `SCRATCH_KEEP_DAYS` (3) deleted hourly (everything in `tests/.output`; only .png/.jpg/.jpeg/.webp under Claude Code's temp folder, never other files or folders; `voice-*` temp dirs), and a backup catch-up when the Mac slept through 03:00 (`jobs/nightlyBackup.js` `backupNow`: a failed or stuck attempt, no result after an hour, retries in `day#2`/`day#3`, at most 3 a day).
- **Ops agent** (`services/opsAgent.js`, migration 017): `console.error` is wrapped, so every logged error is recorded in `error_events` without changes at call sites. A 5-minute watchdog alerts the owner on LINE about big problems (6-hour cooldown per problem) and quietly handles small ones. Run scheduled jobs through `opsAgent.runOnce(job, slot, fn)` (the `job_runs` primary key makes each slot run once). Log failures with `console.error` so they're captured, and prefix a job's errors with `job:` to mark them critical.
- **Startup and shutdown:** required settings are checked at boot (exit with a clear message). SIGTERM/SIGINT stops cron, finishes in-flight requests and flushes the error buffer. Security headers are on, and CORS is off unless `CORS_ORIGINS` is set.
- **Rate limits** (`services/rateLimit.js`, in memory, per user, per 10 minutes) on everything that spends money: receipt OCR, bill item scans, 50 ทวิ scans and bot photos (30), bulk slip reads (120) and imports (20), voice parse plus bot voice (30), bot free text including reminder parsing in 1:1 and groups (60), statement preview (30). Also capped because they cost quota or call third parties: reminder creation (60; each becomes LINE pushes, and at most 500 open reminders per user), note creation (120), tax suggestions (30, Yahoo), calendar events (60, Google), CSV preview/import (60/20), tax documents (60). Over the limit, REST returns 429 `rate_limited` with `Retry-After`, and the bot replies asking the user to wait. Add a limit to any new paid endpoint.
- **CSV exports** prefix text starting with `= + - @` (or a tab/CR) with `'`, which stops formula injection from statement merchant names or group members' descriptions.
- **OAuth `state`** that round-trips a user id must be signed (`lineAuth.signState`/`verifyState`, 10 min), as the Google export-email link is. A bare id lets someone attach their Google email to another account.
- **IDs and errors.** Every router with an id param registers `router.param(name, requireUuidParam(label))` (`services/uuid.js`), so a malformed id gets `400 "Invalid <label> id"`. Update handlers map PostgREST `PGRST116` to `404 "<X> not found"`. Deletes of an unknown id succeed silently.
- **Route order.** Literal paths are registered before `/:id` wildcards: `/transactions/:u/all`, `/bills/public/*`, `/portfolio/:u/lots|performance|dividends|goal`.
- **Body size.** `express.json({ limit: '10mb' })` for base64 photos and audio. The LINE webhook route is mounted *before* `express.json()` because signature verification needs the raw body.
- **Shared paths.** All transaction inserts go through `services/transactionCreate.js` (category validation, budget alerts, account attribution). Bot and REST OCR share `services/receiptExtraction.js`.
- **Budget alerts route by channel, never both.** `channel: 'liff'` returns `budget_alert` / `event_budget_alerts` in the response (shown as an in-app banner); any other channel pushes via LINE (gated by `notifications_enabled`).
- **Account balances** change through the atomic `adjust_account_balance()` function (migration 027; falls back to a read-modify-write until it's applied) in `services/accountBalance.js`: best-effort, after the insert. Statement imports never adjust balances.
- **Save path speed:** `createTransaction` runs its validation reads together (the category read also feeds the budget check; event budgets load alongside) and everything after the insert in parallel: 3 sequential round trips per save. Each Supabase call costs ~300 ms from here, so keep new work on this path parallel.
- **Thumbnails.** `transactions.thumbnail_url` stores a private Storage *path*, signed fresh (1 h) on every read. It must be `<own line_user_id>/<ms>-<8 hex>.jpg` (`isOwnThumbnailPath`).
- **Outbound calls** (OpenAI, LINE, Yahoo, CoinGecko, Typhoon) always have a 10-45 s timeout and degrade to a logged failure.
- **LINE groups.** Events with `source.type` `group`/`room` go to `controllers/lineGroupHandler.js`, never the 1:1 flows. In groups the bot answers only exact commands, or expenses starting with `+` or @mentioning it. No quick replies in groups (everyone sees them): actions are card buttons or LIFF links; tags (textV2) only for people who owe, only on a new bill and the digest.
- **Bot voice and cards** (MUEK_VOICE_AND_GUARDRAILS.md, board LineAssetsV2/LineGroup): every string the bot writes comes from `services/voice.js` (`say(key, lang, vars)`, Thai and English, no ครับ/ค่ะ, no emoji, examples in quotes; `tests/api/voice.test.js` checks every key). Reply language is the setting `users.reply_language` = `en` | `th` | `auto` (owner decision 2026-12-05: new users default to `en`, existing users became `auto`); `auto` follows the language of the last 1:1 message (`users.detected_language`, `services/userLanguage.js`); set in Account › Bot language or by the "language"/"ภาษา" chat card. Cards: `services/lineCards.js` (recipe: white bubble, 40px tile, context line on top, grey `#5C5F64`, 3 quick replies at most, altText always), `services/chatCards.js` (1:1), `services/groupBillFlex.js` (groups). 1:1 entries are **saved at once** with the Saved card (Undo · Change category · Edit; `services/transactionUndo.js` reverses balances); unsure category -> "Which category?"; over ฿20,000 or a date 7+ days away -> ask first; unreadable photo/voice -> "Couldn't read it". Chat entries' budget alerts ride on the Saved card (`channel: 'line_chat'`), never a second push.
- **Guardrails** (`services/guardrails.js`): checked before any parser: OTP/PIN never echoed or stored, crisis -> hotline 1323, investment/gambling/legal advice declined, small talk answered with an example. Every extraction prompt carries `DATA_NOT_INSTRUCTIONS`; model JSON is validated in code (`validAmount` ≤ ฿1,000,000, `validDate` ±1 year, `cleanText`); the model never picks ids, people or accounts.
- **AI calls** go through `services/aiCall.js` only (`chat`/`transcribe`): usage counts to `ai_usage` (migration 030, counts only; provider and model per attempt, 037), kill switch, per-user ceiling, `maxTokens` required. **Model routing:** `services/aiRoutes.js` maps each task (vision, text_parse, categorize, statement_categories, forward, voice, reminder_parse, persona) to an ordered `provider:model` list with fallback on timeout/5xx/429/invalid JSON, and on a 404/400 about the model (retired, unsupported parameter) unless it's the last entry; one overall deadline per call across all fallbacks (`AI_DEADLINE_MS`, 25 s; each attempt gets what's left), past it `AiDeadlineError`, which the bot answers like an unreadable message; `services/aiProviders.js` holds the providers (OpenAI, Typhoon). Override with `AI_ROUTE_<TASK>=provider:model[,fallback]`, turn one off with `AI_PROVIDER_<NAME>=off`. No DeepSeek/Qwen hosted APIs; Typhoon chat (Qwen3-based, retains usage data) stays off user text. Rerun `node scripts/ai-route-eval.js` before changing a default; results in docs/PRODUCTION.md. Code before model: `textExpenseParser.localParse` handles "กาแฟ 60" / "60 coffee" / income words with no model call; categories come from the user's own history, then keywords, then a cached model answer; images are shrunk to 1024 px and read with `detail: "low"` first.
- **Push discipline** (`services/pushPolicy.js`): quiet hours 22:00-07:00 for unrequested pushes, at most 2 unrequested pushes a day per user (day summary, nudge, monthly report, budget pushes, tips), the 20:00 nudge stops after 3 ignored and resumes after an entry; requested pushes that land in quiet hours go silent (`pushMessages(to, msgs, { silent: true })`). Answer anything the user sent with the reply token. Pushes are counted (`services/pushCounter.js`).
- **LIFF app rules** (`liff-app/`: plain HTML/JS/CSS, no build step; feature files (paykit.js loads first and is also required by the backend: PromptPay payload, Thai banks, QR card, Save QR and Copy; then tasks.js, tax.js, insights.js, money.js, wealth.js, slips.js, actions.js, home.js, allocate.js, tasksviews.js, tasksadd.js, financial.js, groupbill.js, people.js, ops.js, states.js) load after app.js and share its globals, so check new top-level names and element ids don't collide: `tests/api/liff_html.test.js` fails on duplicate ids and on a top-level name declared in two scripts):
  - **The design spec is `docs/design/final/`** (owner 2026-12-03): `MuekApp.dc.html` / `MuekAppDark.dc.html` are the whole app, clickable; where they and the handoff text differ, the boards win. Owner overrides to the boards: no Clay theme (Appearance = mode only), 44px taps, dividends "before tax", Quick add's "More details", the monthly report's previous-month arrow, switches Ember when on. Compare against them before changing any screen (rendering them needs the design runtime `support.js`, not in the repo).
  - No emoji anywhere in `liff-app/`; all labels in English.
  - Colors, spacing and radii only through the CSS tokens on `:root`, with dark mode under `prefers-color-scheme` plus `[data-theme]`. **One palette, "Fusion"** (MUEK_REDESIGN_HANDOFF.md 2.2, owner decision 2026-12-01): 5 neutrals with light/dark values (Ground `--background`, Surface `--card`, Beige `--muted`/`--head`, Text `--foreground`/`--primary`, Muted `--muted-foreground`) and 3 brand colours (Ember `--brand`, `--brand-text`; Income `--income`; Down `--destructive`). Ember is the one accent (main action, done, progress bars); green only for money in and Paid; red only for over budget and errors. No serif: titles use `--font-title` (Inter Tight; `--font-serif` is an alias). Mode lives in `localStorage.theme` (Match phone / Light / Dark), set by the `<head>` script before first paint.
  - Redesign structure: every page starts with a sticky header band (`.page-head`, `--head`, overline `.page-kicker` + title) whose icon buttons sit in a 48px `.head-capsule`; Financial and Wealth switch views with the header's `.view-switch` (`data-switch-to`); hero numbers sit on the band; grouped lists are inset cards (radius 16, no borders); the eye (`[data-hide-amounts]`) masks every ฿ amount in the page text (`maskAmountsIn`, saved as `localStorage.hideAmounts`). Home's quick-add dock (`#home-dock`, the round + is `#fab-add`) shows only on Home (`body[data-tab]`).
  - v6 two-layer rule: anything that looks tappable does something, and a tap on +, Scan, Split, a budget row or an entry opens a sheet of choices first (`liff-app/actions.js`, `openActionSheet`). Leave out an option whose target doesn't exist.
  - Appearance is the mode only (Match phone / Light / Dark): the boards' Clay/Ember theme cards are not built (owner 2026-12-04: one palette); an old `localStorage.palette` is cleared at startup. Category tints `--c-*` via `categoryTile()`. Amounts use `formatBaht()` (U+2212 minus); expenses are not red (red = over budget or an error). Confirmations go through `showToast({ title, description, kind, undo })`, not banners.
  - Inputs at least 16px (stops iOS zoom); tap targets at least `--tap-min` (44px).
  - Reads go through `cachedGet()` (two loaders asking for one path at once share the request); any non-GET `apiRequest()` clears the cache and anything in flight (`keepCache: true` opts out, only for the startup user refresh). `apiRequest` errors start with `[status]`; `showError`/`showModalError` strip it, use `plainError()` anywhere else.
  - Startup: a returning user (`localStorage.knownUser`) doesn't wait for `POST /users`; Home starts every read it needs (incl. portfolio, tax, alerts) in one round and doesn't wait for shared bills. Keep new Home reads in that first round.
  - Async renders use a sequence-number stale guard (`txnLoadSeq`, `perfLoadSeq`, ...).
  - Chart.js 4.4.1 and pdf.js 3.11.174 load from cdnjs on first use (`loadChartJs`/`chartReady`, `loadPdfJs`), never at startup. Pages must still work ("Chart unavailable", "Couldn't load the PDF reader") when a CDN is blocked.
  - **Bump the `?v=` tag in `index.html` whenever any `.js` or `.css` in `liff-app/` changes**, then commit and `npm run release` to ship it. Versioned files are served `Cache-Control: immutable` for a year (and everything is gzipped), so an unchanged tag means phones keep the old file. `tests/api/liff_html.test.js` checks the tags match; `tests/api/perf_headers.test.js` checks compression and caching.
  - Modals stack at z-index 20, the confirm modal at 30, the toast at 40, the FAB at 15, the nav at 10.
  - Navigation: 5 nav items (Home, Tasks, Financial, Wealth, Account); every panel keeps its `tab-*` id and `switchTab(name)` takes `home|tasks|transactions|budgets|networth|tax|settings|more|groups`, plus `financial` (last of History/Budgets, `localStorage.moneyView`), `wealth` (last of Invest/Tax, `localStorage.wealthView`), `account` (= `more`) and the old `money` (= financial). LIFF suites open panels with `openTab(page, name)` from `tests/lib.js`.
- **Legal pages must stay true.** `liff-app/privacy.html` (+ `privacy-th.html`) states what is collected, who it goes to and how long it's kept: error reports 90 days, alerts 180 days, job records 30 days, server logs 30 days (`deploy/macos/logrotate.sh`). When a change sends data somewhere new, stores something new or changes retention, update both languages. Never log message text, transcripts or receipt contents.
- **Privacy.** Never commit real user data, including from statements the owner shares for testing: names, account numbers, last-4 digits, counterparties. Keep extracted data in the session scratchpad and use the synthetic fixtures in tests. Run a grep sweep before committing.

## Architecture

```
backend/
  index.js              Express entry: routes, /liff static, cron jobs (unless DISABLE_CRON)
  config/supabase.js
  routes/               one file per resource (+ router.param id checks)
  controllers/          user, category, transaction, line (login), lineWebhook, lineGroupHandler,
                        ocr, recurring, account, bill, portfolio, budgetEvent, google,
                        statement, group, voice, reminder (+ notes), calendar, lineReminderHandler, tax, slip
  services/             shared logic; pure modules have no DB and have their own tests:
                        billSplit, lotMath, performanceMath, dividendMath, goalMath,
                        groupSplitMath, groupBillMath, groupBillFlex, promptpay, statementParser, payWindow, bangkokDay,
                        reminderMath, slipQr, tax/taxMath, tax/taxSuggest, tax/taxPlan, tax/taxHalfYear, tax/rulesCheck (+ tax/rules/2568, 2569: rules as data)
  jobs/                 dailyDigest (21:00), recurringTransactions (00:05),
                        activityReminders (20:00 nudge card only), payWindowReminders (09:00), groupBillReminders (19:00), all Bangkok time;
                        reminderDispatch (every minute), morningBriefing (07:30, opt-in), monthlyReport (08:00 daily,
                        sends on each user's cycle start day), nightlyBackup (03:00, BACKUP=off), aiUsage (06:00: AI cost per feature, 2x alert, push quota projection, 30-day cleanup), onboardingTips (19:00, at most 3 in the first week), taxRulesCheck (10 Jan, 1 Mar: tells the owner
                        when tax rules need the yearly refresh, docs/TAX_RULES_REFRESH.md)
  supabase/migrations/  001-037 (run in order in the Supabase SQL Editor; 028-031 degrade gracefully until applied)
  tests/                see Tests
liff-app/               index.html, app.js, style.css, tasks.js (Tasks tab), tax.js (Tax tab), insights.js (repeat payments, monthly report), money.js (CSV import, savings goals, subscriptions), slips.js (bulk slip import); bill.html/bill.js/bill.css = public shared-bill Pay page;
                        privacy(-th).html, terms(-th).html + legal.css = public legal pages (drafts)
ios-app/                SwiftUI app (LINE Login, dashboard, receipt scan), largely untouched since Phase 2
docs/                   FEATURES.md (detailed notes), PRODUCTION.md (ops), PRD, specs, Apps Script relay
deploy/macos/           LaunchAgents for self-hosting (backend, ngrok tunnel, keep-awake): install.sh <domain>
```

**Endpoints** (all under `/api`, `:u` = `line_user_id`):
- **Users:** `POST /users`, `GET /users/:u` (also `is_owner`), `POST /users/:u/data-export-link` -> a 2-minute signed `GET /users/:u/data-export` ("Download my data": a zip of CSVs, one per table, the user's rows only, no secrets or storage paths; 10/10 min), `DELETE /users/:u` (with `{ confirm: "DELETE" }`: erases all data and thumbnails, for PDPA), `PATCH /users/:u/preferences` (incl. `morning_briefing`; `notify_off`: the types turned off, from `budget`, `bills`, `digest`, `report`, `nudges`, checked by every push through `services/notifyPrefs.js`; 503 before 036), `PUT /users/:u/billing-cycle`, `PUT /users/:u/emergency-fund`, `PUT /users/:u/theme` (`{ theme: 'light'|'dark' }`: links that theme's LINE rich menu to the user; 30/10 min; `test_` users skipped, 502 if LINE fails).
- **Categories:** `GET|POST /categories/:u`, `PUT|DELETE /categories/:u/:category_id` (PUT takes `alert_at_80`: "Alert me at 80%", 503 before 034).
- **Transactions:** `GET|POST /transactions/:u`.
  - GET filters: `type`, `category_id`, `start_date`, `end_date`, `q` (description search), `account_id` (comma-separated, either side of a transfer).
  - POST: `category_id` is optional for an expense with a description (auto-categorized); `channel: 'liff'` returns alerts in the response.
  - Also `GET|PUT|DELETE /transactions/:u/:transaction_id` and `DELETE /transactions/:u/all`.
  - `POST /transactions/:u/import-csv/preview` (writes nothing) and `POST /transactions/:u/import-csv` (`{ csv, mapping?, createCategories? }`; slip_hash `csv:<hash>` makes re-imports no-ops; no balance changes or alerts).
  - `GET /transactions/:u/export` (CSV with a UTF-8 BOM; Account column last) and `POST /transactions/:u/export/email`, with the same filters as the list.
- **Recurring:** `GET /recurring/:u/suggestions` (repeat payments found in transactions), `POST /recurring/:u/suggestions/:key/accept` (`mode: 'log'` = recurring rule, `'remind'` = monthly reminder, `'track'` = track-only rule: listed under Subscriptions, never auto-logged), `/dismiss` and `/restore` (Undo: shows the suggestion again); `GET /recurring/:u/overview` (subscriptions and bills: monthly/yearly totals, price rises, next due per item, due in 7 days, left this billing cycle); `GET|POST /recurring/:u`, `PUT|DELETE /recurring/:u/:recurring_id` (PUT also takes `next_run_date`, `track_only`; the category must be the user's), `PATCH /recurring/:u/:recurring_id/paid` (`paid:true` goes through `services/bills.markBillPaid`: stamps the period, logs the expense when `log_on_paid`, returns `transaction_id`, finishes the linked bill reminder; `paid:false` with that `transaction_id` is Undo). **Bills** (`services/bills.js`, migration 039): POST/PUT also take `due_date` (YYYY-MM-DD: monthly, track-only, pay window = that day; category auto: Bills, Utilities, Housing, Accommodation, else first), `log_on_paid`, `from_account_id` (own account or null), `list_name`, and `alert` (`{ minutes, importance }`, default 09:00 on the day = -540, Important; `null` removes) which creates/updates the linked `kind='bill'` reminder; the reminder's Done and the chat card's Mark paid also go through `markBillPaid`; the 09:00 pay-window job skips its "due" push for rules with an open bill reminder.
- **Accounts:** `GET|POST /accounts/:u`, `PUT|DELETE /accounts/:u/:account_id` (cards: `credit_limit`, `due_day` 1-31, null clears; 503 before 036). Transfers are `POST /transactions/:u` with `type: 'transfer'`.
- **Bills:** `GET|POST /bills/:u`, `GET|DELETE /bills/:u/:bill_id`, `PATCH /bills/:u/:bill_id/participants/:participant_id`, `POST /bills/:u/scan-items`; public `GET /bills/public/:bill_id` (`?p=<participant_id>`: only that payer's share, `promptpay_last4`, `qr_payload`; without it names and paid state only), `GET /bills/public/:bill_id/og.png` (link-preview image), `PATCH /bills/public/:bill_id/participants/:participant_id`; outside `/api`, `GET /b/:bill_id(?p=)` (Open Graph page that forwards to the Pay page `bill.html?id=&p=`).
- **Portfolio:**
  - Holdings: `GET|POST /portfolio/:u`, `PUT|DELETE /portfolio/:u/:holding_id`, `POST /portfolio/:u/:holding_id/refresh-price`, `POST /portfolio/:u/refresh-all`.
  - Lots: `GET /portfolio/:u/lots`, `GET|POST /portfolio/:u/:holding_id/lots`, `PUT|DELETE /portfolio/:u/lots/:lot_id`.
  - Views: `GET /portfolio/:u/performance?range=`, `GET /portfolio/:u/dividends?mode=`, `GET|PUT|DELETE /portfolio/:u/goal`.
- **Event budgets:** `GET|POST /budget-events/:u?month=YYYY-MM-01`, `PUT|DELETE /budget-events/:u/:event_id`.
- **Statements:** `POST /statements/:u/parse` (writes nothing), `POST /statements/:u/import`, `POST /statements/:u/undo`.
- **Groups:** `GET /groups/:u`, `GET /groups/:u/:group_id` (also `members`, `top_host`), `GET /groups/:u/bills/:bill_id`, `POST /groups/:u/bills/:bill_id/slip`, `POST /groups/:u/bills/:bill_id/shares/:member_id/confirm|reject`, `POST /groups/:u/bills/:bill_id/cancel`. Bills are created in the chat or from the app: `GET /groups/:u/postable` (groups where both the user and the bot are active, with members and ids, for the picker), `POST /groups/:u/:group_id/bills` (`{ description, amount, split: 'equal'|'amounts', participant_ids?, amounts?, include_me?, due_date? }`; posts the bill card + tag line to the group; 20/10 min), `POST /groups/:u/bills/:bill_id/remind` (host only, tags who still owes, once per bill per 6 h; 30/10 min). Payment details: `PUT /users/:u/payment-details` (PromptPay ID-number checksum and account length per bank, same rules as `liff-app/paykit.js`). Full payment details only reach payers: the group-bill pay sheet and `GET /bills/public/:id?p=` (`pay_to`, and the QR) until that share is paid or the bill is settled (then last 4 only); the list without `p` never carries them.
- **Reminders:** `GET|POST /reminders/:u` (GET `from`/`to`, at most 62 days: open reminders, ones done in the window, occurrences with repeats expanded), `PUT|DELETE /reminders/:u/:reminder_id` (creator only), `POST /reminders/:u/:reminder_id/done|snooze|stop|reopen`.
- **Notes:** `GET|POST /notes/:u` (GET `from`/`to` as YYYY-MM-DD), `PUT|DELETE /notes/:u/:note_id`.
- **Calendar:** `GET /calendar/:u/status`, `GET /calendar/:u/login-url`, `GET /calendar/:u/events?from&to`, `DELETE /calendar/:u` (callback shares `/google/callback`).
- **Tax:** `GET /tax/:u/:year` (the year's rules for the app, profile, claims, incomes and the computed result; years 2568, 2569), `PUT /tax/:u/:year/profile`, `PUT /tax/:u/:year/claims` (merged; null removes), `POST /tax/:u/:year/incomes`, `PUT|DELETE /tax/:u/:year/incomes/:income_id`. Every write returns the whole state with a fresh result. Suggestions: `GET /tax/:u/:year/suggestions`, `POST /tax/:u/:year/suggestions/:suggestion_id/accept|dismiss|restore`. Filing reminders: `POST|DELETE /tax/:u/:year/reminders` (creates real reminders). Documents: `POST /tax/:u/:year/documents` (attach a photo to `incomeId` or `claimKey`), `POST /tax/:u/:year/documents/scan-50tawi` (OpenAI Vision, OCR rate limit; 422 if not a 50 ทวิ), `PUT|DELETE /tax/:u/:year/documents/:document_id`; incomes accept `documentId`. Summary export: `POST /tax/:u/:year/export-link` -> a signed `GET /tax/:u/:year/export?format=html|csv` (printable page / CSV, opened in the phone's browser). Half-year return: `PUT /tax/:u/:year/half-year` (`amounts` Jan-Jun per income, `prepaid` PND 94 tax, credited on PND 90); the state includes `halfYear`. GET and every write also return `plan` (planner) and `guide` (filing guide).
- **Allocate:** `GET|POST /allocations/:u`, `GET|DELETE /allocations/:u/:allocation_id` (DELETE = Undo: reverses every transfer and balance), `GET|POST /allocations/:u/templates`, `DELETE /allocations/:u/templates/:template_id`. 503 `migration_needed` before 028.
- **People (IOUs):** `GET|POST /ious/:u` (`{ person_name, direction: 'they_owe_me'|'i_owe_them', amount, note?, due_date?, remind? }`), `PUT|DELETE /ious/:u/:iou_id`, `POST /ious/:u/:iou_id/remind|settle|reopen` (settle takes an optional `image_base64` slip, private payment-slips bucket). 503 `migration_needed` before 035.
- **Ops:** `GET /ops/:u/dashboard` (OWNER_LINE_USER_ID only, else 403): errors, alerts, jobs, AI cost per day/feature and LINE pushes from `ai_usage`, users.
- **Search:** `GET /search/:u?q=` (entries, tasks and notes, bills, investments; ≤20 per group; 60 per 10 min).
- **Savings goals:** `GET|POST /goals/:u`, `PUT|DELETE /goals/:u/:goal_id` (`remind_day` 1-28 or null), `POST /goals/:u/:goal_id/add` (`{ amount }`, manual goals).
- **Reports:** `GET /reports/:u/monthly?offset=-1` (one billing cycle: totals, savings rate, categories vs budget, changes, largest expenses).
- **Voice:** `POST /voice/:u/transcribe` (speech to text only, `{ transcript, provider }`, same rate bucket as parse; the app shows "Heard: ..." then calls parse-text); `POST /voice/:u/parse` (writes nothing); `POST /voice/:u/parse-text` (Home quick add: a typed line read like a chat message, `kind` entry | reminder | none; writes nothing).
- **OCR:** `POST /ocr/scan/:u` (`qr` optional; returns `slip_key` for the save's `slip_hash`).
- **Slips (bulk import):** `POST /slips/:u/read` (`{ image_base64, image_sha256, qr }`, writes nothing), `POST /slips/:u/import` (`{ rows }`, ≤ 50, balances move, alerts combined), `POST /slips/:u/undo` (`{ rows }`: the import's `imported`).
- **Google:** `GET /google/login-url/:u`, `GET /google/callback` (verifies the export email only; not a login).
- **LINE:** `GET /line/login-url`, `GET /line/callback`, `POST /line/webhook`.
- **Status:** `GET /` and `GET /health`.

**Migrations:**

| # | Adds |
|---|---|
| 001-004 | users, categories, transactions, preset categories |
| 005 | preferences (`notifications_enabled`, `thumbnails_enabled`) |
| 006 | Phase 3 columns |
| 007 | `recurring_transactions` |
| 008 | `users.email` |
| 009 | accounts, transfers, `from/to_account_id`, pay windows |
| 010 | shared bills |
| 011 | `asset_holdings`, emergency fund |
| 012 | `budget_events` |
| 013 | Google email verification |
| 014 | `recurring_transactions.paid_period` |
| 015 | `asset_lots`, `investment_goals` |
| 016 | LINE group split tracker: `line_groups`, `line_group_members`, `group_expenses`, `group_expense_shares` |
| 017 | Ops: `error_events`, `job_runs`, `ops_alerts`; index `transactions(line_user_id, transaction_date DESC)` |
| 018 | `users.group_ledger_copies` (consent for group shares in personal ledgers) |
| 019 | Group bills: `group_expenses.status/closed_at`, share `paid_at/paid_method/slip_*`, `users.promptpay_id/bank_*`, private `payment-slips` bucket |
| 020 | `reminders`, `notes`, `users.gcal_*` (encrypted Google Calendar token) |
| 021 | `tax_profiles` (profile + claims JSON per user per year), `tax_incomes` |
| 022 | `tax_documents`, private `tax-documents` bucket |
| 023 | `users.morning_briefing` (opt-in 07:30 briefing) |
| 024 | `users.recurring_dismissed` (repeat-payment suggestions handled or dismissed) |
| 025 | `savings_goals` (target, date, linked account or manual amount, monthly reminder) |
| 026 | `recurring_transactions.track_only` ("Track as a subscription only": listed, never auto-logged) |
| 027 | `adjust_account_balance(uuid, numeric)`: atomic balance change, service role only |
| 028 | `allocations` (+ `transactions.allocation_id`), `allocation_templates`: Allocate as one record, saved splits |
| 029 | `users.hide_on_open`, `setup_dismissed`, `reply_language`, `nudge_ignored`, `tips_sent`, `push_day`, `push_count` |
| 030 | `ai_usage`: AI calls and pushes as counts (30 days, `jobs/aiUsage.js`) |
| 031 | `group_expenses.due_date`, `last_reminded_at` (group bills from the app; optional) |
| 032 | `asset_holdings.asset_type` also allows `other` (Invest › Add a new asset) |
| 034 | `categories.alert_at_80` (per-category 80% heads-up; optional) |
| 035 | `ious` (People: money owed outside group bills; optional) |
| 036 | `users.notify_off` (per-type notification switches), `accounts.credit_limit` / `due_day` (Edit account); optional, the app says so and saves the rest |
| 037 | `ai_usage.provider` (model routing: which provider served each call; optional, the provider rides on the model name before it) |
| 038 | Bot language: `users.detected_language`; `users.reply_language` becomes the setting `en`/`th`/`auto` (existing users `auto`, new users `en`). Optional: before it the setting answers 503 and the bot follows the detected language |
| 033 | `line_group_members.picture_url` (LINE profile pictures for the bill-card avatar stack; optional, code falls back to an in-memory cache) |

## Features (details in `docs/FEATURES.md`)

- **Core:**
  - Transactions, categories with daily/weekly/monthly/yearly budgets, and billing cycles.
  - Auto-categorization: keywords first, then `gpt-4o-mini`, falling back to "Others".
  - CSV export, plus an email export through an Apps Script relay, to a Google-verified address when one is set.
- **Receipt OCR:** OpenAI Vision, from the iOS app, the LIFF app and the bot. A `slip_hash` (UNIQUE) stops the same receipt being recorded twice. A ~320px thumbnail goes to a private bucket.
- **LINE Bot (1:1):**
  - Rich menu (`config/richmenu.js`, `controllers/lineMenuHandler.js`): Money and Tasks tabs switched by aliases; cells open LIFF deep links (`?action=add|voice|slips`, `?tab=tasks&action=add|note`, `?tab=groups`) or send postbacks `menu=scan|summary|today` (reply token only, text rate limit).
  - Free text ("coffee 120"), receipt photos and Thai voice messages each produce a Confirm/Cancel Flex card. Pending confirmations live in memory for 10 minutes.
  - "summary"/"สรุป" replies with the current cycle's totals.
  - Voice is transcribed by Typhoon ASR when `TYPHOON_API_KEY` is set (it rejects m4a/mp4, so those are converted to 16 kHz WAV with macOS `afconvert` first; webm, or a host without afconvert, skips Typhoon), else OpenAI `gpt-4o-mini-transcribe`, then parsed like text. The card's first row shows what was heard.
- **LINE group bills** (KhunThong-style, per bill; owner decision 2026-11-19): `+ข้าว 600` starts a bill split equally among joined members (or `+taxi 300 @Ann`), posted as a Flex card plus a textV2 @mention of those who owe. Pay/See who paid open the LIFF app (`?groupbill=<id>`, `?group=<id>`): PromptPay QR (`services/promptpay.js`) or bank details, then a slip the owner confirms or rejects (or marks paid / cancels). The group gets "X paid" lines, a fully-paid card, a cancelled card, `bills` (reminder digest, also pushed 19:00 daily for bills 20h+ old or due by tomorrow, due ones first with "Due today" / "Overdue n days"; `GROUP_REMINDERS=off`), `rank` (fastest payers this month) and `undo` (cancel your last open bill). Pushes count against the OA message quota. Opening the app from a bill link (`via: 'group_bill'`) doesn't count as using the app. A share is copied into a member's personal ledger only if they use the app themselves and haven't turned it off (`users.group_ledger_copies` TRUE: set by `upsertUser` from the LIFF/iOS/1:1-bot paths, never from a group, and never overriding an explicit FALSE; Settings toggle). Group-only members are tracked on the group's bills only. The LIFF Groups card on Home shows what you owe / are owed; the Groups page (`tab-groups`: More › LINE groups, Home "See all", `?tab=groups`) totals every group, and the group sheet lists members (owes you / you owe, unpaid, this month's fastest payers, top host).
- **Reminders, to-dos, notes** (Abdul-style; owner decision 2026-11-20): set by chat ("พรุ่งนี้ 9 โมง เตือนประชุม", typed or spoken -> Confirm card; "note ..." / "จด ..." saves a note), in the LIFF Tasks tab, or in a group ("เตือน ... @Ann"). Repeats daily/weekdays/weekly/monthly; to-dos have no time. Pushes come from a minute job with Done / Snooze 15 min / Stop quick replies; Important and Must-not-miss reminders follow up (+30/+90 min; +15/+45/+90/+180) until Done. Optional read-only Google Calendar events on the timeline. Reminder pushes ignore the notifications toggle and count against the OA quota. Morning briefing (`services/briefing.js`, migration 023): opt-in in Settings, 07:30 push of today's reminders, calendar events, overdue items and to-dos (only on days with something; respects the notifications toggle); "today" / "วันนี้" in chat gives it as a free reply.
- **Tax** (Thai personal income tax, years 2568 and 2569; see `docs/TAX_RESEARCH.md` section 8+): rules as data in `services/tax/rules/` (each with `verified`/`source`), a pure calculator `services/tax/taxMath.js`, and the LIFF Tax tab (year switch, pay/refund hero with the filing deadline, profile, income lines with flat or actual expenses and dividend credit, a deduction checklist with each item's limit, the step-by-step breakdown, warnings for unverified rules, and "Found in your data": suggestions from transactions (including one-year measures like Easy E-Receipt spotted by date window), portfolio lots and dividends with their effect on your tax, added or dismissed by the user; a "Lower your tax" planner ranking the deductions still open by tax saved per baht; a filing guide with form, deadline, documents checklist, steps, figures to enter and LINE reminders; documents attached to incomes and deductions, and "Scan a 50 ทวิ" that fills the income sheet; a PND 94 half-year card for 40(5)-(8) income). Rules are refreshed yearly per `docs/TAX_RULES_REFRESH.md`. An estimate, not filing: nothing is sent to the RD.
- **Forward to Muek** (`services/forwardExtract.js`, `controllers/lineForwardHandler.js`): a forwarded/pasted chat (several "Name: text" lines or LINE's chat-history export) or a chat screenshot (the receipt read answers `kind: chat`; its thumbnail is deleted at once) gets one "Found in this message" card with up to 3 items (expense, payback, dated to-do) and Save / Remind me / Ignore. Clear payback phrases are read in code; the rest goes to the model (`forward`, `forward_image`), validated (a person only if their name is in the chat). The message is never stored; items wait 10 minutes in memory. Paybacks go to **People** (`services/iouStore.js`, migration 035; Home > LINE groups and the Groups page, settle by slip or by hand).
- **Repeat payments and monthly report** (`services/recurringDetect.js`, `services/monthlyReport.js`): the Budgets tab lists monthly repeats not set up yet (same payee in 3+ of the last 6 months, mostly consecutive, similar day and amount, still active) to log automatically or remind monthly; Home shows last billing period's report card and sheet; the report is pushed on each user's cycle start day (respects notifications; 3+ entries) and "report" / "รายงาน" in chat replies with it.
- **CSV import, savings goals, subscriptions** (`services/csvImport.js`, `savingsGoals.js`, `subscriptions.js`; LIFF `money.js`): History → Import CSV (Money Lover / Wallet / bank / spreadsheet exports, column mapping, preview, dedupe); Wealth → Savings goals (progress from an account balance or by hand, "put aside ฿X a month" with an optional monthly reminder); Budgets → Subscriptions & bills (what is due next, in 7 days and left this billing cycle, Mark paid inline; active expense rules as monthly/yearly totals, price rises from the latest payment; also a Home "Next bill" row, a summary line in chat and bills due today in the briefing).
- **Bulk slip import** (`services/slipImport.js`, `slipQr.js`; LIFF `slips.js`): up to 50 bank e-slips from the album, read one per request (dedupe by the slip's verification QR or image hash before any OpenAI call), a review list (needs a look / ready / skipped), one import that moves balances like manual entries and returns one combined budget alert, Undo. The single scan shares the same key. Keys include the user id because `slip_hash` is unique across users.
- **Backups:** `services/backup.js` dumps every table and the private buckets nightly to `BACKUP_DIR` (0700/0600, last 14 kept); `scripts/restore.js` upserts parents first, dry run by default, `--user` for one person.
- **Notifications:** budget-crossing alerts and event-budget alerts at 80% and 100% (cards; on the Saved card for chat entries), a 21:00 day-summary card, a 20:00 one-tap nudge card, pay-window due/overdue cards (Mark paid · Remind tomorrow), "logged for you" cards for recurring rules. All respect `notifications_enabled` and the push discipline above.
- **LIFF app** (v5 refresh, `LIFF_UXUI_REFRESH_SPEC.md`):
  - Nav: Home / Tasks / History / Money (Budgets | Wealth switch) / More (Tax, recurring, groups, bills, export/import, Settings, bot help). The floating Add button (Home, History, Tasks, Tax; hidden on Money, More, Settings) adds an entry, a reminder or note on Tasks, an income on Tax.
  - Home: "Spent this cycle" hero against budgets, Scan/Speak/Split tiles, streak row, LINE groups, Budgets to watch, Tax and Investments rows, Monthly pulse, last 3 entries; a "Get set up" checklist in the first week. (No Insights card: dropped by the owner.)
  - Add entry: Expense/Income/Transfer, category chips (Auto first), account, AI tool chips and a "How I read this" trace after a scan or voice fill, save toast with Undo.
  - History: filter chips (type, accounts, category), period card with totals, Export / Import sheet, error state with Try again.
  - Statement import: task rows while working, an approval card per uncertain row, a done summary, import toast with Undo.
  - Dark/light themes; English labels.
- **Accounts and transfers:** bank, credit card, e-wallet and cash accounts. Balances update on account-attributed transactions and transfers.
- **Recurring rules:** auto-logged on `next_run_date`. Monthly rules can have a pay window (with Mark Paid) that drives due/overdue reminders.
- **Shared bills:** equal, custom and itemized (OCR) splits, settled with an unauthenticated share link (`bill.html?id=`) or Share to LINE.
- **Event budgets:** a one-off monthly limit layered on a category.
- **Investments:**
  - Holdings with buy/sell lots matched FIFO, realized gains and win rate, THB totals via live USD→THB, and day's gain.
  - Live prices: Yahoo for stocks/ETFs, CoinGecko for crypto; mutual funds and gold are entered manually.
  - A performance chart against the S&P 500 and SET (TWR).
  - Dividends received, a 12-month projection, and yields.
  - A goal tracker using an effective-annual-rate projection (owner decision). The emergency fund points at an existing account.
- **Bank statement import** (Transactions → Import Statement):
  - pdf.js opens the PDF and its password on the phone; only positioned text goes to the server. Supported: **KBank** savings/current (parsed by column positions) and **Bangkok Bank** savings (parsed by line text).
  - Signs come from the running balance, cross-checked against the statement's own totals.
  - The preview flags own transfers, bank transfers, possible duplicates of manual entries, and rows already imported.
  - Own-account transfers import as Transfer entries, and the two banks' sides merge into one ("Bangkok Bank •••1111 → KBank •••2222").
  - Categories come from **learned** (what your own past imported row with the same description and type has now), then keyword rules, then `gpt-4o-mini` in parallel batches of 20.
  - Re-imports are no-ops (`slip_hash` = `stmt:` row key). Undo reverses an import, including separating merged transfers. The last 5 imports are listed on the phone.

## iOS app

```bash
cd ios-app/ExpenseTracker/ExpenseTracker2
xcodebuild -project ExpenseTracker2.xcodeproj -scheme ExpenseTracker2 -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 17 Pro' build
xcrun simctl install "iPhone 17 Pro" ~/Library/Developer/Xcode/DerivedData/ExpenseTracker2-*/Build/Products/Debug-iphonesimulator/ExpenseTracker2.app
xcrun simctl launch "iPhone 17 Pro" com.expensetracker.app
xcrun simctl openurl "iPhone 17 Pro" "com.expensetracker.app://line/callback?code=test_code&state=test_state"
```

- Bundle ID `com.expensetracker.app`; URL scheme `com.expensetracker.app://line/callback`.
- The backend URL is `http://localhost:3000/api`; use the Mac's IP address on a physical device.
- The LINE Login channel ID is `2011983707`.
- **API auth:** `LINEAuthService` saves the `access_token` the backend's `/line/callback` returns to the Keychain. `APIService` sends it as `Authorization: Bearer`, and a 401 logs out. Sessions saved before this change have no token, so the user logs in once more.

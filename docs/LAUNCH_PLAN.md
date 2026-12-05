# Muek launch plan

Owner launch notes, 5 Dec 2026. This is the plan. Nothing in it is built yet unless a step says so.

## Stages

| Stage | Who | What has to be true |
|---|---|---|
| Alpha | 100 invited testers | Invest and Tax off for everyone except the owner and chosen testers (feature flags). Ops messages in Discord. AI budgets per user tier. The OA plan covers the push volume. |
| Beta | Wider invite | The LIFF app runs smoothly; the monitoring agent (`services/opsAgent.js`) watches it and reports to Discord. Staging exists, so changes are tried before prod. |
| Official | Public | Hosted online on a real domain (the move from the Mac, around January), with the informative showcase website live at opening. |

The first publish goes out **without Invest and Tax**. Their code stays and keeps working for the owner and chosen testers; it is hidden from everyone else.

## Step 1. Feature flags

- **Flag list on the server**, one place (`config/features.js`): each flag has a name and a default from the environment (`FEATURE_INVESTMENTS=off`, `FEATURE_TAX=off`; anything not listed is on).
- **Per-user override** in `users.features` (jsonb, e.g. `{ "investments": true }`; migration 040, optional-degrading like 028-039: before it, only the env defaults apply). The owner (`OWNER_LINE_USER_ID`) always gets every flag on.
- **To the app at startup:** `GET /users/:u` returns `features: { investments: false, tax: false, ... }`.
- **LIFF hides** a feature that is off everywhere it appears: nav rows and the Wealth view switch, Home rows (Investments, Tax), the summary capsule, search groups, deep links (`?tab=tax`, `?tab=networth`), the Account rows. A deep link to an off feature opens Home.
- **API:** routes of an off feature answer `403 { error: "feature_off" }` (one middleware on `/api/portfolio` and `/api/tax`, after auth). Search leaves out their groups.
- **Bot and cron skip them:** the briefing, monthly report, summary card and any card or chat reply that mentions holdings or tax; the tax rules check stays (owner-only).
- **Rich menu:** no Invest or Tax cells today; checked again when the phase e menu is built.
- **Launch default:** investments and tax off. Turned on for a tester with a one-line script (`node scripts/feature.js <line_user_id> investments on`) or, later, a row in the ops dashboard.

## Step 2. Discord status

- Ops alerts and a daily status go to a Discord webhook (`DISCORD_WEBHOOK_URL`). LINE push to the owner stays as the fallback, used only when Discord is not set or the webhook call fails.
- The change is in one place: `opsAgent.defaultNotify`. The 6-hour cooldown (`ops_alerts`, per key) and the `job:` criticality rules sit before `notify`, so they are unchanged; a test checks both still hold with the Discord notifier.
- Daily status (new, 08:30 Bangkok, from the existing 06:00 `aiUsage` figures plus `job_runs` and `error_events`): users active yesterday, entries, AI cost per feature, pushes and the month's quota projection, jobs failed, top errors.
- Owner alerts stop using LINE pushes (they count against the OA quota today).
- **Privacy:** alert text already uses normalized ids and never message text; Discord becomes a new recipient of error reports, so both privacy pages say so.

## Step 3. AI vs no-AI map, user tiers, degrade order

- **Map:** every feature marked free (code only) or AI (OpenAI or Typhoon), kept as a table in this file and in `services/aiRoutes.js` comments (the draft table is in the build plan below).
- **Tiers** from each user's daily `ai_usage` over the last 7 days: light, standard, heavy. Each tier has a daily token budget. The tier thresholds and budgets live in config (`config/aiBudget.js`, overridable by env) so they can be tuned after two weeks of alpha data.
- **At the limit, degrade in this order:** local parse first (`textExpenseParser.localParse`, `reminderParser` local rules, category from history and keywords), then a cheaper model, then "type it instead". Never a hard error.
- The existing `AI_USER_DAILY_TOKENS` ceiling and `AI=off` kill switch stay as the outer limits.

## Flagged, not built yet

### LINE OA push quota
`LINE_MONTHLY_QUOTA` is 300. 100 testers at up to 2 unrequested pushes a day is up to about 6,000 a month, before reminders (which ignore the push cap) and group bill pushes. **Which OA plan is Muek on?** The free plan's 300 a month will run out in the first days of alpha. Options: a paid OA plan sized from the alpha projection, fewer default pushes for testers (day summary opt-in), or both. Replies with the reply token stay free.

### Staging environment
A second Supabase project, a second LINE Messaging channel, LINE Login channel and LIFF app, and its own tunnel, so changes are tried end to end before prod. Seeded from a **scrubbed** snapshot of the nightly backup: names, descriptions, notes, account numbers, PromptPay ids, slips and thumbnails replaced or dropped, ids remapped. The scrub script is reviewed before its first run, and its output never leaves the machine.

### Welcome and setup page
Language, persona and goals at first open. Build it together with Round 2 phase d (the assistant profile), which stores the same fields. Any extra data collected needs a consent line on the page and an update to both privacy pages.

### Later
Hosting move and domain (January; see the cloud-move table in `docs/PRODUCTION.md`), the showcase website, and two-way Google Calendar (separate track).

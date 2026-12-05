# Muek Round 2: design handoff

Status: approved by the owner on 2026-12-05.
Spec: `docs/design/round2/Round2.dc.html` (light) and `Round2Dark.dc.html` (dark), 14 numbered screens. Where this text and the boards differ, the boards win (same rule as `docs/design/final/`). Rendering them needs the design runtime `support.js`, which is not in the repo.

Ground rules (unchanged from CLAUDE.md): Fusion palette and tokens only, no emoji, English labels in the LIFF app, 44px taps, 16px inputs, bump `?v=` in `index.html`, never push or release without the owner's OK. Every phase: /feature, then tests, then screenshots, then ask before release.

Owner decisions already made: no small talk; no next-day calorie target; no location field; no Clay theme; persona is picked at the start and adjustable in Settings; bot replies follow the user's language.

## Phase a. Tasks (boards 1 to 6)

One add sheet for the + button and for a tap on an empty calendar slot. A scrolling type switch on top: Event, Reminder, To-do, Bill, Note.

- Sheet heights step by type: tall for Event and Bill, medium for Reminder, short for To-do and Note (boards 3 to 6 show the exact tops).
- Tap an empty slot (week view, e.g. Thu 15:00): open the sheet with a one-day placeholder block at that time.
- Calendar shows a type icon on every block: calendar = event, bell = reminder, tick = to-do, baht = bill, G = Google event. Bills and to-dos sit in the all-day strip with title and amount.
- Month view is one continuous scroll (December runs into January). The Today button shows only when today is off screen.
- Event fields: title, All day, start, end, repeat, alert, "Also add to Google Calendar" (switch, off until Google write access exists, see below), list, notes. No location.
- Reminder: date and time, repeat, Priority = Normal / Important / Urgent (Important and Urgent follow up; keep the existing +30/+90 and +15/+45/+90/+180 chains), list.
- To-do: title, optional day, list, notes.
- Bill: title, amount (regular weight in the sheet), due date, repeat, pay-from account, alert (default 09:00 on the day, Important), "Log the expense when I tap Paid". Shows on the calendar and in Financial > Subscriptions and bills; reuse the recurring rules and pay-window machinery, do not build a second bill store.
- Amounts inside sheets are regular weight; page heroes stay bold.
- Migration (next number, optional-degrading like 028 to 036): `reminders.kind` (event | reminder | todo | bill | note), `reminders.end_at`, `reminders.all_day`, `reminders.priority` if not already present. The app must say so and keep working until it is applied.

## Phase b. Entries (boards 7, 8, 13)

- Item lines on an entry: name, size S/M/L (round buttons), optional amount. Add by typing, voice or photo. The add-item sheet opens at the same height as the entry sheet.
- Category colours: each category gets its own tile colour (light and dark pairs as in the boards), default per category, editable in Budgets.
- "Split with people": adds friends (People/IOUs) or a LINE group bill. An entry that came from a group bill shows the group and the user's share.
- History with no budget set: the summary bar still shows, with "Set a budget".
- Swipe left on an entry to reveal Delete; deleting shows the toast with Undo (reuse `services/transactionUndo.js` semantics).
- Migration: `transaction_items` (id, transaction_id, line_user_id, name, size, amount nullable, calories nullable, sort), plus `categories.tile_color` if not stored yet. Every query scoped by `line_user_id`.

## Phase c. Calories (boards 9, 10)

- Only for Food and Drinks entries. Settings toggle "Show calories", **off by default**. No targets, no advice.
- Estimate per item: local Thai dish table first (synthetic, in the repo), then one cached model call through `services/aiCall.js` (new route task `calories`, `maxTokens` required, `DATA_NOT_INSTRUCTIONS`, validated in code). Show estimates as estimates ("about").
- History: a week card ("this week") that opens the Calories summary. Day headers show calories on the left and the amount on the right.
- Summary: week or month, daily bars, most logged items, Food vs Drinks.
- Update `privacy.html` and `privacy-th.html` (what is stored: item names and calorie estimates; what is sent to the model). Never log item text.

## Phase d. Account and assistant (boards 11, 12)

- Account page gets a Muek assistant section: Persona, Reply language (English / ไทย / Follow my message, default per CLAUDE.md), About you.
- Preferences: Appearance (mode only), Hide amounts on open, Show calories, Week starts on, Default account, Quiet hours (feeds `services/pushPolicy.js`), Notifications.
- About you: Call me, Polite ending in Thai replies (None / ครับ / ค่ะ), Life stage (Student / Working / Family / Retired), Payday, "Muek remembers" list (each line removable), "Clear everything".
- Stored as a per-user profile the assistant reads. The user can view, edit and clear it. Only things the user typed or tapped are stored; never infer.
- **Owner override to the bot voice rule:** `services/voice.js` bans ครับ/ค่ะ. The polite ending is an opt-in per user (default None) that appends the chosen ending to Thai replies only. Update `voice.js` and its test to allow it only when the user chose one.
- Migration: `users.assistant_profile` (jsonb) and the preference columns needed (`week_start`, `quiet_start`, `quiet_end`, `default_account_id`, `show_calories`, `persona`). Update both privacy pages and the account-delete and data-export paths so the profile is erased and exported.
- Note the persona picker at first launch is a separate backlog item; Settings comes first.

## Phase e. Rich menu, Money tab (board 14)

- Summary moves to top left, Scan receipt to top right. Speak replaces History and opens the LIFF straight into listening (`?action=voice`, mic on).
- Follows the theme work from the earlier message (one image per theme, linked per user). Keep the tab aliases working.
- Update `docs/RICH_MENU.md`.

## Two-way Google Calendar (separate track, see PRODUCTION.md)

Board 3 shows the "Also add to Google Calendar" switch. Build it behind the Google setup in the owner's checklist; until write access exists the switch is hidden, not disabled. Scope `calendar.events`; store `google_event_id` on the item; edits and deletes sync both ways; keep reading existing events as now. Testing mode (up to 100 test users, sign-in expires every 7 days) is enough to build and test on the tunnel URL.

## Definition of done per phase

1. Screens match the boards in light and dark (screenshots attached, compared side by side).
2. New tests pass (`npm test -- <name>`), `liff_html.test.js` passes, `?v=` bumped.
3. Privacy pages updated in both languages if anything new is stored or sent.
4. Owner reviews, then `npm run release`. Backend changes need a prod restart, which only the owner approves.

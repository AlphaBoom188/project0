# LINE cards: what each one shows and where its data comes from

Every card the bot sends, numbered as in the card gallery (`cd backend && node scripts/card-gallery.js [--lang en]`, which pushes all of them with made-up data to `OWNER_LINE_USER_ID`; its buttons do nothing). All wording comes from `services/voice.js` (`say(key, lang)`, Thai and English): edit the copy there, not in the card files. Thai text nodes get U+200B between words (`thaiBreaks()` in `lineCards.js`, applied by `text()`; never in altText, postbacks or quick-reply labels) so LINE doesn't break mid-word. Layout pieces (white bubble, 40px tile, context line, bar, quick replies) are in `services/lineCards.js`.

**Builders:** 1:1 cards `services/chatCards.js`; reminders `services/reminderNotify.js`; the reminder check card `services/lineMessagingClient.js` (`buildConfirmationFlex`); group cards `services/groupBillFlex.js`.

## 1:1 chat replies (answer something the user sent; reply token, free)

| # | Card | Sent when | Data it shows (source) |
|---|---|---|---|
| 1 | Saved | Any entry saved from a typed message | The new `transactions` row: description, amount, category (`categories.name`), account (`accounts.account_name` + last 4); time. Budget line: the category's `budget_amount`/`budget_period` and what's spent this period (`budgetAlert.categoryBudgetStatus`). Quick replies: Undo, Change category, Edit (opens the LIFF entry). |
| 2 | Saved, near the budget (voice) | Same, from a voice message, 80%+ of the budget | As 1, plus "Heard: …" (the transcript, never stored). Quick replies switch to Undo, Open budgets. |
| 3 | Saved, over the budget (receipt photo) | Same, from a receipt photo | As 1, with "From a receipt · 17:08" as the context line (no "Saved") and the receipt photo as the hero (private `receipt-thumbnails` bucket, signed 1 h). |
| 4 | Which category? | The parser isn't sure of the category | Description and amount read from the message; the 2 guesses are the user's most used expense categories in the last 90 days (`transactions.category_id`). Nothing saved until a tap (pending in memory, 10 min). |
| 5 | Check before saving (big amount) | Amount over ฿20,000 | Description, amount, category guess. Save / Cancel. |
| 6 | Check before saving (date far away) | Date 7+ days from today (often an old receipt) | As 5, plus the date read from the message or receipt. |
| 7 | Couldn't read it (photo) | No total found, the read failed, or the AI took longer than 25 s | Fixed copy. Quick replies: Try again (camera), Type instead. |
| 8 | Couldn't read it (voice) | No transcript, transcription failed, or over 25 s | Fixed copy. |
| 9 | Found in this message | A forwarded chat or chat screenshot | Up to 3 items read from the message (`services/forwardExtract.js`), each with a small type label (Payback, Expense, To-do): paybacks (person, amount, direction), expenses, dated to-dos. Save writes `transactions` / `ious` / `reminders`; nothing is kept if ignored. |
| 10 | Welcome | The user adds the bot (follow) | The user's LINE display name (LINE profile); the Muek octopus image (`liff-app/img/muek-icon-640.png`). |
| 11 | Summary | "สรุป" / "summary" | This billing cycle (`users.billing_cycle_start_day`): spent and income (`transactions`), total of budgets (`categories.budget_amount`), left to spend, the next bill (`recurring_transactions` overview). |
| 23 | Reminder: check before setting | A reminder typed or spoken in chat | What and when, read from the message (`services/reminderParser.js`, local rules first, then the model). Nothing saved until "Set reminder". |

## Pushes (unrequested; quiet hours 22:00-07:00, at most 2 a day, count against the LINE quota)

| # | Card | Sent when (job) | Data it shows (source) |
|---|---|---|---|
| 12 | Day summary | 21:00, `jobs/dailyDigest.js`, users with notifications on and Daily digest on | Today's spend and its top 3 categories (`transactions`), left this cycle (budgets minus spent). |
| 13 | Nudge | 20:00, `jobs/activityReminders.js`, no entry today; Gentle nudges on; stops after 3 ignored | The user's 2 most frequent recent entries as one-tap quick replies (`transactions`). |
| 14 | Logged for you | 00:05, `jobs/recurringTransactions.js`, a recurring rule came due | The new `transactions` row from the rule (`recurring_transactions`: description, amount, category, account). Undo, Edit, Stop repeating. |
| 15 | Bill due | 09:00, `jobs/payWindowReminders.js`, a rule's pay window opens; Bill reminders on | `recurring_transactions`: description, amount; context "Due today", the pay window (`pay_start_day`-`pay_end_day`) as a muted row in the body. Mark paid sets `paid_period`. |
| 16 | Bill overdue | Same job, window passed and not marked paid | As 15, plus days overdue. |
| 17 | Category budget alert | An entry made outside the chat and the app (statement import, iOS, recurring) crosses 80% or 100%; Budget alerts on | `categories`: name, `budget_amount`, spent this period; 80% only if `alert_at_80`. (Chat entries show this on the Saved card instead; app entries show an in-app banner.) |
| 18 | Event budget alert | Same, for an event budget | `budget_events`: name, limit, spent this month. |
| 19 | Savings goal reminder | **Not sent today.** The card exists, but goal reminders currently go out as a normal reminder (card 22) created from `savings_goals.remind_day`. | Would show: goal name, monthly amount, saved / target (`savings_goals`). |
| 20 | Morning briefing | 07:30, `jobs/morningBriefing.js`, opt-in (`users.morning_briefing`) and only on days with something | Up to 3 of today's items as rows (time · title, or "All day"), then "+n more"; count rows for bills due today, open overdue items and to-dos only while there is room. The header count equals the items the card refers to (`reminders`, `recurring_transactions`, Google Calendar, read-only). |
| 21 | Monthly report | 08:00 on the user's cycle start day, `jobs/monthlyReport.js`, 3+ entries; Monthly report on | Last cycle (`services/monthlyReport.js`): saved (income minus spending), savings rate, 3 categories against budget (over budget first), one line each: "Over by ฿400" in red, or "฿1,457 of ฿5,000" smaller. Open report opens the LIFF report. |
| 22 | Reminder | The minute job, `jobs/reminderDispatch.js`, at `remind_at` (repeats, Important follow-ups) | `reminders`: title, details, importance, repeat, time. Done, Snooze 15 min, Stop. Sent even with notifications off. |

## LINE group cards (`services/groupBillNotify.js`, `controllers/lineGroupHandler.js`)

| # | Card | Sent when | Data it shows (source) |
|---|---|---|---|
| 24 | New bill | "+ข้าว 600" in a group, or a bill created in the app | `group_expenses` (description, amount, due date) and `group_expense_shares` (each member's share, paid or not), names and pictures from `line_group_members`. Pay my share and See the bill open the LIFF bill sheet. |
| 25 | Someone paid (text) | A share is confirmed (slip confirmed or marked paid) | Payer name, amount, bill title, paid count of the others ("ครบ 1 จาก 2 คน"). |
| 26 | Fully paid | The last share is paid | Payers in paying order (`paid_at`), what comes back to the owner (the others' shares; the host's own share is not counted: ฿600 over 3 people = ฿400), days it took. |
| 27 | Bill cancelled | The owner cancels or types "undo" | Bill, who cancelled, and who gets money back from the host, one line each ("Ann pays Bo back ฿200", 3 at most) for the shares already paid. |
| 28 | Reminder digest | "bills" in the group, and 19:00 daily for bills 20 h+ old or due by tomorrow (`jobs/groupBillReminders.js`) | Open bills with owner, how many still owe, amount to go, "Due today" (Ember) / "Overdue n days" (red) (`group_expenses.due_date`). |
| 29 | Fastest payers | "rank" in the group | This month's 1st/2nd/3rd payers per bill (from `paid_at` order, 3/2/1 points) shown as three small count chips on one line, the top host. |
| 30 | Welcome (group) | The bot joins a group | Fixed copy; how to start a bill. |
| 31 | Slip sent | A member uploads a slip (sent to the bill owner) | Payer, amount, bill; the slip itself stays in the private `payment-slips` bucket. |
| 32 | Slip rejected | The owner rejects a slip (sent to the payer) | Bill title; asks for the slip again. |

# Muek LIFF redesign: build brief

For Claude Code in `AlphaBoom188/project0`. Read `CLAUDE.md` and `docs/FEATURES.md` first; every rule there still applies.

**Design source:** https://claude.ai/artifact/QYtFC57AWrQRTFnFtFeUW6 ("Muek · final design" canvas: only the final boards, with a cover board that indexes them). The working canvas with every earlier iteration is https://claude.ai/artifact/Cfm1Zyc7ZBvqy87Fi15avB, for history only.

| Board | What it is |
|---|---|
| `Main.dc.html` | Cover: board index, scores, palette, open decisions |
| `MuekApp.dc.html` / `MuekAppDark.dc.html` | The whole app, clickable, light and dark. **This is the spec.** |
| `MuekStates.dc.html` (+ Dark) | Loading, empty, error, offline patterns |
| `ThumbZones.dc.html` (+ Dark) | Where controls sit and why (thumb reach rules) |
| `LineAssetsV2.dc.html` | **Build this:** rich menu v2, 1:1 Flex cards (save first, Undo, quick replies), review scores (base 6.6 → v2 9.0) |
| `LineGroup.dc.html` | **Build this:** every group-chat message, the 1:1 messages not designed before, bills outside the chat (LIFF pages), official account profile, link preview |

**Brand:** the Muek octopus is in the repo as `liff-app/img/muek-icon-640.png` and `muek-96.png` (original in `docs/brand/muek-original.jpg`). It's pixel art: scale with nearest-neighbour (`image-rendering: pixelated`). Use it for the official account icon, the bot avatar and the hero band of the two welcome cards; nowhere else.

All sample data in the boards is synthetic ("Nok", "Ploy", "Ann"). Don't copy names or numbers into code or tests.

---

## 1. Final design review

Scores out of 10, after the last round of fixes.

| Area | Score | Strongest | Still weak |
|---|---|---|---|
| Home | 8.5 | Left-to-spend hero in the band, 4 round actions, quick add with Expense/Income, setup checklist | Long page once every section is filled |
| Tasks | 8.0 | Schedule/Week/Month, + menu for task types, repeats and levels | Header and + differ slightly from the money tabs (calendar needs) |
| Financial | 8.5 | History by account, entry page, Allocate, Budgets, summary bar | History/Budgets switch is top-right (left as is, owner decision) |
| Wealth · Invest | 8.5 | Buy/sell/dividend sheet, new assets, holding page | Holding page is dense |
| Wealth · Tax | 8.5 | Plan, deductions, filing checklist bar | Plan page is long |
| Account and sub-pages | 8.5 | Accounts, billing cycle, payment details, notifications, import/export | Appearance is design only |
| Group bills | 8.5 | Bill status per person, confirm/reject slips, PromptPay pay flow, share page | Real slip OCR and LINE posting are backend work |
| States and reach | 8.5 | Skeletons, empty, error, offline; bottom-third rule | Needs checking on real devices |
| **Overall** | **8.5** | One visual system in light and dark, consistent sheets and pages | Long scroll pages; top-right switches |

Changed in the last pass: sub-pages hide amounts when the eye is off; Home's group totals follow what happens on the bill pages; the Budgets "See all" link no longer shows a wrong total; long subtitles shortened; list margins fixed.

---

## 2. What to build

### 2.1 Navigation (5 tabs)

`Home · Tasks · Financial · Wealth · Account`, replacing `Home, Tasks, History, Money, More`.

- **Financial** = History | Budgets (icon switch top-right; header overline "Financial", title "History"/"Budgets").
- **Wealth** = Invest | Tax (overline "Wealth", title "Invest"/"Tax"). Tax moves out of More.
- **Account** = profile, money setup, connected, preferences (replaces More and Settings).
- Keep every existing `tab-*` panel id working. Update `switchTab(name)` and `openTab(page, name)` in `tests/lib.js`; keep `localStorage.moneyView` semantics for the sub-switch.
- Sub-pages (group bills, imports, settings, money management, entry page) open **full screen above the nav** with Back top-left and the main button full width at the bottom.

### 2.2 Visual system ("Fusion": Google structure, Apple surfaces)

**Progress bars are Ember** everywhere (budget, report categories, bills); over budget is Down red. **One palette** (table below). It covers the app, the LINE cards, the rich menu and every page; no Pill, no Clay. Tokens on `:root` (use CSS tokens only); Flex cards and the rich menu use the light values as fixed hex:

**8 colours in all: 5 neutrals (each with a light and a dark value) and 3 brand colours.** Several tokens share one colour on purpose.

| Colour | Light | Dark | Tokens that use it |
|---|---|---|---|
| Ground | #F5F5F5 | #303236 | `--bg` |
| Surface | #FFFFFF | #3A3C41 | `--card`; dark `--head`; light `--btn` (buttons on the top band); LINE cards |
| Beige | #ECEBE5 | #52555A | light `--head`, `--pill` (chips, switches, tiles), `--line` (hairlines; dark uses Text at 12%); dark `--btn` |
| Text | #303236 | #F5F5F5 | `--fg`, `--primary` (main button), `--bar` |
| Muted | #5C5F64 | #C9C7BB | `--muted` |
| Ember | #E65416 | #E65416 | `--accent`: main action, done, progress bars. Text shade `--accent-text` #A33A0D / dark #FF7A45 for links |
| Income | #1F7A4A | #7FD1A3 | `--income`: money in, Paid |
| Down | #B42318 | #FF8A80 | `--down`: over budget, errors (never spending) |

Tints (`--accent-subtle`, Paid tag background, scrims) are Ember, Income or black at low strength, not extra colours.

Patterns:
- **Header band**: sticky, `--head`, 72px row (Home: 88px, with 4px between the date line and "Hi, name"), overline 13px muted + title 24px Inter Tight semibold (`--font-title`; no serif anywhere); icon buttons grouped in a pill "capsule" (48px).
- **Grouped lists**: inset cards, radius 16, no borders, inset hairline separators, 36px tiles.
- **Hero numbers**: 34–44px on the background, not in a card.
- **Summary bar** above the nav on Financial/Wealth (and the quick-add bar on Home): capsule, radius 30, shadow `0 1px 3px rgba(0,0,0,.08), 0 8px 24px rgba(0,0,0,.16)`, round + on the right. Tap expands a sheet.
- **Sheets** rise from the bottom with a grab handle; tapping the scrim closes them.
- Expenses are not red. Red = over budget or error. Amounts via `formatBaht()` (U+2212 minus).
- No emoji, English labels, inputs ≥16px, targets ≥44px (`--tap-min`).

### 2.3 Home

Top to bottom:
1. **Header**: LINE profile picture (`liff.getProfile().pictureUrl`, initial as fallback; tap → Account), date overline, "Hi, {name}", capsule with Search, Hide amounts (eye), Alerts (badge count).
2. **Hero in the band**: "Left to spend · {cycle dates}", big amount, "{spent} spent of {budget} · about {per day} a day", progress bar. Tap → Budgets.
3. **Four round actions on the band edge** (60px): Expense (accent, filled), Income, Split bill, Scan.
4. **Get set up · n of 5** (first week; hideable): LINE sign-in, accounts, billing cycle, budgets, LINE reminders. Next step + Start; "See all steps".
5. **Today**: overdue and today's reminders/to-dos from Tasks, tick to complete (Undo toast). "Open Tasks".
6. **Bills due** (7 days), **Budgets to watch** (≥90%), **LINE groups** (owed / you owe per group → group page).
7. **Your money**: Net worth card (→ Invest), Tax refund card (→ Tax), **Monthly report** card (→ report sheet: totals, savings rate, categories vs budget, biggest expenses, what changed).
8. **Quick-add bar** (dock position): "Try 'coffee 60'", mic, round +. Sheet has an Expense | Income switch, a text box, examples, and "How I read this" rows (type, amount, category, date, account) before Save. Income parses "Ann 500", "refund 1200", "sold a shirt 350". Text starting with "remind" becomes a reminder.
9. **Search everything** sheet: entries, tasks, bills, investments, tax items, grouped with counts; tap opens the right tab.
10. **Alerts** sheet.

Removed on purpose: Recent list, Scan/Speak tiles row (Scan is now a round action; Speak is in the quick-add bar), Insights card.

### 2.4 Tasks (v4)

- Header: overline "Tasks", title "{Month} ▾" (month picker), burger drawer, capsule (view menu, search), switch (calendar | list).
- Views: **Schedule, Week, Month** only (Day and 3-day removed). Tapping a date in Month opens Schedule at that date.
- Week view: all-day chips wrap to 2 lines; grid opens near the current time; one-row legend card with ×.
- **+ menu** (round 56px FAB, items stack upward): Reminder (primary), To-do, Bill to pay (09:00, monthly, Important, amount shown), Note.
- Quick add toolbar icons are grey (one accent rule). Repeats (11 options), levels (Normal, Important, Must not miss), early reminder, details page — as in the board.

### 2.5 Financial

- **History**: header (eye, search, switch), account tabs (All, KBank, TrueMoney, Cash, SCB card; fade at the right edge), hero balance with "In ฿x · out ฿y this cycle", type chips, day groups.
- **Salary card**: "Salary ฿x came in · Split it across accounts and goals · Allocate · ×" after an income that looks like salary.
- **Entry page** (tap any row): editable amount, title, note, category chips, account chips, "Split with a LINE group", "Repeat every month", Delete; **Save changes** full width at the bottom (disabled until something changes); Undo toast.
- **Allocate** (Financial + → Allocate, or the salary card):
  - From account chips; amount to split (quick fills: salary, "All of ฿x").
  - Saved splits ("Payday split", plus "My split" once saved).
  - Destinations: accounts, savings goals, credit card payment; ฿ Amount | % Share (switching converts values); tap a row's balance to put the rest there.
  - Sticky footer: "฿x of ฿y allocated", bar, "฿z stays in {account}" or a red error (over the amount, or over the account balance); button "Move ฿x to n places".
  - Saved as **one record**: History shows one "Allocated · KBank → n places" row; its page lists the parts and "Undo this allocation".
- **+ menu**: Expense, Income, Transfer, Allocate, Scan, Speak, Import or export.
- **Budgets**: hero "Spent this cycle", categories with bars (accent ≥90%, `--down` when over), Edit limit → budget page; "Subscriptions and bills · See all" → subscriptions page. Summary bar shows **Next bill**.
- Header eye hides every ฿ amount on the tab and in sub-pages.

### 2.6 Wealth

- **Invest**: holdings computed FIFO from lots; holding page with Buy/Sell/Dividend at the bottom (down-arrow icon for buys, up-arrow for sells); add sheet (ticker search, **Add a new asset**: name, optional code, type Mutual fund / Thai stock / US stock / Crypto / Gold / Other; price = latest buy price); no S&P compare line.
- **Tax**: Plan, Income, Deductions, File tabs as built; summary bar = **Documents n of 5 ready** (sheet = filing checklist), + = Add income.
- **Summary bar (Invest)**: Net worth; expanded sheet = cash and bank, cards, savings goals (+ "New goal").

### 2.7 Account and sub-pages

Rows: Accounts and cards, Billing cycle, Payment details, Import or export, LINE groups, Google Calendar, Export email, Appearance, **Hide amounts on open** (switch), Notifications, Help, Privacy.

| Page | Key behaviour |
|---|---|
| Accounts and cards | Grouped by type with balances; add/edit form (type chips, name, last 4, balance or amount owed; card: limit, due day; "Emergency fund lives here"); Remove |
| Billing cycle | Day grid 1–28; live preview "This cycle: d Mon – d Mon"; Save enabled only when changed |
| Payment details | PromptPay (Phone/ID), backup bank account; preview shows last 4 digits only |
| Appearance | Clay/Ember cards; Light, Dark, Match phone (stored in `localStorage`) |
| Notifications | Budget alerts, bill reminders, daily digest, morning briefing, monthly report, gentle nudges; note that user-set reminders always arrive |
| Import or export | Statement PDF, CSV, slips from photos; download CSV, email CSV |

### 2.8 Imports

- **Statement**: locked PDF card + password field (PDF opens on the phone via pdf.js; only rows go to the server) → steps done list → summary (ready, need a look, transfers merged, already in Muek) → one card per uncertain row with category chips or "Skip this row"; the button reads "Check n more rows" until all are resolved, then "Import n entries" → done screen with Undo import and See in History.
- **CSV**: column mapping with chips per column (Date, Description, Amount, Category, Account, Ignore); blocks until Date and Amount are mapped; preview; "Create new categories" switch; duplicate note.
- **Slips**: Need a look (choose the amount when blurry), Ready, Skipped (same verification code).

### 2.9 LINE group bills (in the app)

- **Groups**: Owed to you / You owe cards; one row per group.
- **Group**: members, open bills, settled bills, fastest payer.
- **Bill**: total, each share, settled progress; per person Paid / Slip to check / Not paid; owner can Confirm paid, Reject slip, Remind, Share link, Cancel; bottom button = "Pay ฿x to {name}" if you owe, else "Remind who hasn't paid".
- **Pay**: PromptPay QR (`services/promptpay.js`), Save QR, Show bank account → "I've paid · add the slip" → slip preview with amount check → "Slip sent". Status becomes Slip to check until the owner confirms.
- **Share link** preview of the public bill page (no login).

### 2.10 Screen states (board `MuekStates`)

- Loading: grey skeleton blocks in the final layout, no spinners.
- Empty: what goes here + the first step (Add an entry / Import a bank statement).
- Error: keep the last good numbers, say how old they are, one action (Try again).
- Offline: bar at the top; adding still works and shows "Waiting to sync"; features that need the network say so when tapped.

### 2.11 Thumb reach rules (board `ThumbZones`)

Daily actions in the bottom third; the main button is full width at the bottom; rare or risky things at the top or end of a page; sheets from the bottom; Back also by edge swipe; targets ≥44px. No left-hand mode (owner decision).

### 2.12 Muek inside LINE (board `LineAssetsV2`; `LineAssets` shows the base it improves on)

**Rich menu v2** (tab order Tasks | Financial; same palette as the app: white `#FFFFFF` surface, Beige `#ECEBE5` icon tiles, Ember-text `#A33A0D` icons, Text `#303236` for the main action and Open Muek block; tabs in the same sans as the labels). New artwork for `backend/assets/richmenu/money.png` and `tasks.png`, 2500 × 1686, under 1 MB.

- Top strip (282 px, so it's a 44px tap target on a 390px phone): **Tasks · Financial** (alias switch; Tasks first, matching the app's nav order and names; Financial stays the menu that opens by default; the alias id can stay `money`) · **Open Muek** (LIFF Home) on a dark Text `#303236` block with white text and icon (the active-tab underline is also ink `#303236`). Open Muek lives here so it isn't a cell on both tabs.
- Below: a 3 × 2 grid of equal cells (833 × 702). The main action keeps the quiet dark Text tile (no big dark cell) and sits **bottom-right**, where the right thumb lands, with a small hint line.
- **Financial:** Scan receipt *Receipt or slip* (postback `menu=scan`) · Summary *This cycle* (postback `menu=summary`) · Group bills *Who owes whom* (LIFF Groups) / Bills due *Next 7 days* (LIFF Budgets › Subscriptions) · History *Recent entries* (LIFF Financial) · **Add expense** *Or type it in chat* (LIFF quick add).
- **Tasks:** Today *Due and planned* (postback `menu=today`) · To-dos *Still open* · Calendar *This week* / Note *Saved to Tasks* · Search *Tasks and notes* · **Add reminder** *Or type it in chat*.
- **Sizes for phone legibility** (the menu shows at about 16% scale): cell titles 88 px semibold (≈14 px on screen), subtitles 60 px regular (≈10 px), tab labels 80 px, icon tiles 190 px. Subtitle grey `#5C5F64`.
- Subtitle rule: 2–4 words, sentence case, no punctuation, saying what's inside or the shortcut; never repeat the title.
- **Cut:** Speak (LINE's own mic sends voice notes the bot already reads), Import slips (occasional; Account › Import), the duplicate Open app cells. Update `config/richmenu.js` areas, `docs/RICH_MENU.md` and `tests/api/richmenu_config.test.js`.

**Flex cards v2: save first, ask only when unsure.** Same recipe as the menu: white bubble, 40px icon tile (beige `#ECEBE5` with Ember-text icon; **Ember `#E65416` with a white check when something is complete: saved, paid, done**) + small context line + semibold title, at most three rows on `#ECEBE5` hairlines, one dark Text pill button at most; small grey text (context lines, row labels, subtitles) uses **`#5C5F64`** (6.4:1 on white; the old `#87867F` was 3.6:1 and failed AA); colours only from the app's palette: Ember `#E65416` for completed tiles, progress and near-limit bars; income green `#1F7A4A` only on the Paid tag (on `#D9EDE1`); red `#B42318` only for over budget; big numbers, including money saved, stay ink `#303236`. The near-limit state changes only the Saved card's budget line (Ember bar, "฿x left" in clay, "93% of ฿450 this cycle"), no tinted box; system font only. **Three weights only:** bold for the big number, semibold for titles, buttons, tags and highlighted values (clay/red), regular for everything else (context lines, row labels and values, quick replies); rich menu tabs and cell titles semibold, hints regular. **Dates and times always sit in the small context line at the top** ("Saved · Sat 28", "Reminder · 15:00", "Office party · Fri 27 Nov", "25 Oct – 24 Nov"), never in the body rows. Secondary actions go in **quick replies** (they sit just above the menu, inside thumb reach), not in buttons.

1. **Saved** (clear messages, receipts and voice): saved at once; the card doesn't repeat what the user typed (context line is just "Saved · 08:42"; voice notes are the exception and show what was heard); it shows title + amount, category · account and the category's budget bar ("฿1,240 of ฿4,500"). Quick replies: Undo · Change category · Edit. Replaces the Save/Cancel confirm step and the 10-minute pending state for confident parses.
2. **Not sure** (low-confidence category or amount): "Which category?" with the 2 best guesses and "Other…" as quick replies (3 at most); nothing is saved until one is tapped.
3. **Saved, near the limit:** when the entry crosses 80% or 100%, only the Saved card's budget line changes (Ember bar, "฿31 left" in Ember text `#A33A0D`, "93% of ฿450 this cycle") with Undo · Open budgets quick replies. The separate budget push is kept only for entries made outside the chat.
4. **Receipt:** compact saved card with the thumbnail.
5. **Couldn't read it** (photo or voice the bot can't read): Not-saved context line with time, title "Couldn't read that photo", one sentence saying why and the way out, with a typed example. Quick replies: Try again · Type it instead. Nothing is saved.
6. **Reminder:** title and time only; Done · Snooze 15 min · Stop as quick replies.
7. **Group bill** (built for big groups and any split: equal, by amount or by item): title shows the bill total ("Dinner · ฿3,600"), never "฿x each"; each row shows that person's own share; progress bar (n of m paid, ฿ to go); up to 3 people who still owe, then "and n more still owe"; everyone who paid as one overlapping avatar stack (up to 5 LINE profile pictures from the group member profile API, initials as fallback, then "+n") with one label ("8 paid"); "Pay my share [PromptPay logo]" dark Text button (the card is the same for everyone in the group; the LIFF page opens with the tapper's own amount), "See the bill" link. The card height stays the same for 4 people or 40.
8. **Someone paid:** plain text ("Ploy paid ฿150 for Dinner · 3 of 4 paid"), not a card.
9. **Morning briefing:** three rows; quick replies Open today · Add reminder.
10. **Monthly report:** saved amount, the three categories that matter with bars (over in red), one button.

Every card has an `altText` (on the board). Rework `services/groupBillFlex.js` and the 1:1 confirm, alert, reminder, briefing and report builders; keep message text out of logs. Undo must reverse the save and any balance change (`transactionCreate` / `accountBalance`).

### 2.12b Muek in group chats, and the messages still missing (board `LineGroup`)

Same recipe as 2.12 (palette, icon tile, context line, 3 weights, `#5C5F64` grey, altText on every card).

**Quick replies: 3 at most, everywhere** ("Which category?" = 2 best guesses + "Other…"). **Buttons in LINE cards use regular weight**; bold is for the big number and titles only.

**Copy rule: one short line.** Every message says what happened in a few words; details live on the bill or page. No explanations the user has to read every time.

**Group rules.** Groups have no rich menu, so the welcome card is the menu. **No quick replies in groups** (every member sees them and anyone can tap); actions are buttons on the card or LIFF links. Tag (textV2 mention) only the people who owe, and only on a new bill and the 19:00 digest; payments, rank and cancels tag no one. Never show slips, bank details or anything outside this group.

**Group messages** (`controllers/lineGroupHandler.js`, `services/groupBillFlex.js`, `groupBillNotify.js`, `lineReminderHandler.js`):
1. **Joined a group** (`join` event and "help"): hero band in beige `#C0B49C` with the Muek octopus (`liff-app/img/muek-icon-640.png`, pixelated scaling), "Muek is here", one line "Paid for everyone? Send “+ข้าว 600”", link "How it works" (opens the command list in LIFF). Replaces the long HELP text.
2. **New bill:** "Office party · Fri 27 Nov · Mint paid", "Dinner · ฿3,600"; "12 people · split equally / ฿300 each" (unequal: "split by amount" / "by item", no each-amount); "Nobody has paid yet / ฿3,300 to go" with Ember bar; Pay my share [PromptPay logo]; See the bill. Then one textV2 message tagging up to 3 people "and n more: your share of Dinner is in the card above". As people pay, the progress version from 2.12 is what "bills" and the card link show.
3. **Fully paid:** Ember check tile, "12 of 12 paid / ฿3,600 back to Mint", full bar, avatar stack "Paid in 2 days". No tags.
4. **Cancelled** (also "undo" on a bill with payers): x tile, "by Mint" in the context line, one sentence on what happens to anyone who paid.
5. **Still open** (19:00 push and "bills"): one card listing every open bill as "Dinner · Mint — 4 owe · ฿1,200", link "Pay or see who owes", then one tag message for only those who still owe.
6. **Fastest payers** ("rank"): ranked by how many times each person was 1st, 2nd or 3rd to pay a bill this month (3/2/1 points), shown as a ribbon medal for their rank (1st Ember `#E65416`, 2nd Ember text `#A33A0D`, 3rd beige `#ECEBE5` with an Ember-text number; no emoji) and three small medal counts ("1 ×5 · 2 ×2 · 3 ×1"). No payment times. Top 3 only, never the slowest; footer "Places from 9 bills · top host: Mint".
7. **Group reminder:** set = one plain line ("Set for Tue 1 Dec, 09:00 · Team meeting · I'll remind Ann and Beam here"); at the time = the reminder card, then the tag message.
8. **Small replies** (plain text with the fix): no amount ("Add an amount, like “+ข้าว 600”…"), nobody joined yet, undo with no payers ("Taxi ฿300 cancelled. Nobody owes for it now.").
9. **Host, 1:1, slip sent:** card with the slip thumbnail slot, "Ploy sent a slip · ฿300", "Check the slip" button (was a text with a raw URL). Fallback stays one tag in the group.
10. **Payer, 1:1, slip not confirmed:** alert tile, "Slip not confirmed" (no names), one short line on why, "Send the slip again".

**1:1 messages not designed until now** (all currently plain or emoji text):
- **Welcome** (`follow`): same octopus hero band, "Hi Nok, I'm Muek", one line "Type what you spent, like “coffee 60”", Open Muek button, quick reply "coffee 60".
- **Day summary 21:00** (`jobs/dailyDigest.js`): "You spent ฿540", up to 3 category rows, "฿x left to spend this cycle"; quick reply Open history.
- **Nudge, 20:00 only** (`activityReminders.js`; drop the 12:00 run): card "Add today's spending?" sent only when nothing is logged; quick replies are the user's 2 most frequent entries ("Coffee ฿60", "Lunch ฿80") plus "Nothing today", so logging is one tap.
- **Bill due / overdue 09:00** (`payWindowReminders.js`): calendar tile, "Due today · window 1–5 Dec" or "Overdue 2 days" context, bill and amount; quick replies Mark paid · Remind tomorrow (Mark paid = `PATCH /recurring/:u/:id/paid`).
- **Logged for you 00:05** (`recurringTransactions.js`): Ember check card "Netflix ฿419", category · account · monthly; quick replies Undo · Edit (opens the rule: new price or plan from this month on) · Stop repeating. Drop the 🔁 emoji text.
- **Event budget push** (`eventBudgetAlert.js`, entries outside the chat): "Krabi trip · 80% used", "฿6,400 of ฿8,000 / ฿1,600 left", Ember bar; quick reply Open budgets.
- **"summary" reply:** "฿8,240 spent" with Income / Budgets / Left to spend rows; quick reply Open Financial.
- **Savings goal reminder:** "Put aside ฿2,000 for Japan", progress bar; quick replies Added it (`POST /goals/:u/:id/add` for manual goals) · Skip this month.
- **Tax filing reminder:** "Time to file your return", estimated refund or tax to pay, documents line; quick reply Open filing guide.

**Outside the chat** (LIFF pages drawn with the app's tokens: grey page, round back button with centred title, white grouped rows, section labels, full-width dark button; ideas from KhunThong, not its look):
- **Add Muek to a group** (Groups page when Muek is in none of the user's groups): 3 short steps (open the group and tap the menu · Invite · send "+ข้าว 600"), "I've added Muek" refreshes.
- **New bill**: one form, switch In a group / In a chat; total, split equally with a − / + people stepper (other splits as today), "I'm not in this bill" toggle, Paid to (PromptPay ••last 4 from payment details), Pay by (default 7 days). Main button: "Choose a group" or "Choose who to send to".
- **Which group?**: groups where both the user and Muek are members (`line_group_members`), search, "Group not here? Invite Muek to LINE group". The bot then posts the normal bill card in that group. Needs `POST /groups/:u/:group_id/bills`.
- **Check before sending** (in a chat): preview of the exact card plus an optional note, then `liff.shareTargetPicker`.
- **What friends get** (sent as the user): "From Nok · by Mon 7 Dec", "Lunch · ฿300" (their own share), the note in quotes, "Pay ฿300 [PromptPay logo]".
- **Pay page** (public bill link), same layout as the in-app pay page: title "Pay Nok" / "Lunch", big ฿300, "By Mon 7 Dec · PromptPay ••5678", white QR card with the logo slot and "Scan in any Thai bank app", Save QR to photos · Copy number, "I've paid · add the slip". Shows only the payer's own share, never the other people (tighten `GET /bills/public/:id` accordingly).
- **Official account icon**: the Muek octopus, saved as `liff-app/img/muek-icon-640.png` (640 × 640, original in `docs/brand/`); scale with nearest-neighbour so the pixels stay sharp. **Cover** (1080 × 878): beige `#C0B49C` with a small octopus, no text. **link preview** (og:title "Lunch · ฿1,200", og:image 1200 × 630 with title and total only).
- Not taken from KhunThong: mascot and emoji art, teal/lime, red for what people owe, "ค้าบ~" tone, phone screenshots as instructions, the separate back-arrow button.

### 2.13 PromptPay logo

Don't redraw or recolour the PromptPay mark. The boards show dashed slots where the **official logo file** goes: above the QR on the pay page (about 120 × 40) and next to "Pay with" on the group bill card (about 56 × 20). Get the file from the official Thai QR Payment / PromptPay brand material or the bank's merchant kit, follow its clear-space and minimum-size rules, and keep it on white with the QR. Store it as `liff-app/img/promptpay.svg` (or PNG) and in a public URL for Flex.

---

## 3. Backend changes the design needs

Follow the existing conventions: scope every query by `line_user_id`, `requireOwnUser`, `requireUuidParam`, rate limits on anything paid, Bangkok calendar, PGRST116 → 404.

| Need | Proposal |
|---|---|
| Allocate as one record | Migration **027**: `allocations` (id, line_user_id, from_account_id, total, mode, created_at) + `allocation_id` on `transactions`. `POST /allocations/:u` creates the transfers in one call via `transactionCreate`; `DELETE /allocations/:u/:id` reverses them and the balances. Goal destinations add to manual `savings_goals`. |
| Saved splits | `allocation_templates` (name, mode, rows JSON) or a JSON column on users; `GET/POST/DELETE /allocations/:u/templates`. |
| Edit an entry | Already `PUT /transactions/:u/:id`; make sure balance moves are corrected when amount or account changes. |
| Hide amounts on open, setup progress | Migration **028**: `users.hide_on_open boolean`, `users.setup_dismissed boolean`; extend `PATCH /users/:u/preferences`. Setup steps are derived (accounts exist, cycle set, budgets set, notifications on). |
| Search everything | `GET /search/:u?q=` across transactions (description), reminders/notes, recurring rules, holdings, tax suggestions; ≤20 per group; rate limit 60/10 min. |
| Quick-add income parsing | Extend the text parser to detect income ("Ann 500", "refund", "sold"); `POST /voice/:u/parse`-style preview endpoint for typed text, writes nothing. |
| Group bills in the app | Existing `/groups/:u/...` endpoints cover detail, slip, confirm/reject, cancel; add `POST /groups/:u/bills/:bill_id/remind` (posts the reminder with @mentions; counts against the OA quota; rate limit). |
| Billing cycle, payment details, accounts, recurring, goals, budgets | Existing endpoints (`PUT /users/:u/billing-cycle`, `PUT /users/:u/payment-details`, `/accounts`, `/recurring`, `/goals`, `/categories`). |

**Privacy pages:** if allocation templates or setup flags are stored, update `liff-app/privacy.html` and `privacy-th.html` (what is stored and for how long), as `CLAUDE.md` requires.

---

## 4. Suggested PR order

1. Tokens, header band, grouped lists, summary bar, sheets, sub-page shell; new 5-tab nav with old panels mapped (no feature changes).
2. Financial: History, entry page, Budgets, + menu, eye.
3. Wealth: Invest (new asset), Tax summary bar; Account and its sub-pages.
4. Home (option C), quick add with income, search, setup, report card.
5. Tasks v4 changes (3 views, + menu, header).
6. Allocate (migration 027) and saved splits.
7. Imports UI, group bills UI, subscriptions/goal/budget pages.
7b. Rich menu v2 and Flex cards v2 (`LineAssetsV2`), PromptPay logo asset.
7d. Voice, persona and guardrails: `MUEK_VOICE_AND_GUARDRAILS.md` (copy module in Thai and English, push limits, extraction guardrails, eval suite, AI token and LINE quota savings). Do it before or with 7b/7c so new cards ship with the final copy.
7c. Group chat messages and the remaining 1:1 messages (`LineGroup`); official account icon and cover once the Muek mark exists.
8. Screen states everywhere; thumb-reach pass on real phones.

Each PR: bump every changed `?v=` tag in `index.html`; keep `tests/api/liff_html.test.js` green (no duplicate ids or top-level names); add or update a `tests/liff/` suite; run `npm test` against a second instance (`DISABLE_CRON=1 PORT=3100`).

## 5. Acceptance checks

- [ ] Light and dark match the boards; one accent colour; no emoji.
- [ ] Every daily action is reachable in the bottom third on a 6.1" phone.
- [ ] Eye hides every ฿ amount on the tab and in sub-pages; "Hide amounts on open" works after a reload.
- [ ] Allocate: 200 → 150 + 30 leaves "฿20 stays"; over-allocation and over-balance are blocked; Undo reverses every transfer and balance.
- [ ] Entry edits correct account balances; Undo restores them.
- [ ] Statement import can't finish until every uncertain row is resolved; re-import adds nothing.
- [ ] Group bill: confirm/reject updates the bill, Home's group row and the group chat.
- [ ] Loading, empty, error and offline states exist for Home, History, Invest and Tasks.
- [ ] Inputs ≥16px, targets ≥44px, focus visible, screen-reader labels on icon buttons and switches.
- [ ] Rich menu v2 artwork and areas match `LineAssetsV2`; clear chat entries save at once with Undo; unsure ones ask with quick replies; every card has an altText; small grey text is `#5C5F64` (AA); unreadable photos get the "Couldn't read it" card; the official PromptPay logo is used (never redrawn).
- [ ] Group messages match `LineGroup`: no quick replies in groups, tags only for who owes (new bill, 19:00 digest), welcome card on join and "help"; no 1:1 push is plain emoji text any more.
- [ ] `MUEK_VOICE_AND_GUARDRAILS.md` acceptance list passes.

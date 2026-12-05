# LINE rich menu: setup

Rich menu v2 (board LineAssetsV2, 2026-12-01): two tabs, **Tasks | Financial**, under the bot chat, with **Open Muek** on a dark block at the right of the tab strip. It's defined in `backend/config/richmenu.js`; the images `backend/assets/richmenu/money-<theme>.png` (Financial) and `tasks-<theme>.png` are drawn by `node scripts/richmenu-art.js` from the same config (rerun it after changing a title or hint). Alias ids stay `money` and `tasks`; Financial opens by default. It's deployed through the Messaging API by `backend/scripts/richmenu.js`, never at server start.

## Deploy (one command)

```bash
cd backend
node scripts/richmenu.js deploy   # creates both menus, uploads images, aliases money/tasks, Money = default, deletes older ones
node scripts/richmenu.js status   # check: 2 menus, 2 aliases, [default] on money
node scripts/richmenu.js remove   # take it all down
node scripts/richmenu.js urls     # print every cell's link (no network)
```

It needs `LINE_MESSAGING_CHANNEL_ACCESS_TOKEN` and `LIFF_ID` in `backend/.env`, which are already there. Deploy is safe to run again: it creates fresh menus, points the aliases at them, then deletes the old `expense-tracker-*` menus. Afterwards, exactly two menus and two aliases exist.

**No server restart is needed for the menu itself.** The postback replies (Scan, Summary, Today) and the new deep links do need the new code live, so restart the backend after merging, before or right after deploying.

## Owner checklist (LINE consoles)

1. **LINE Official Account Manager › Rich menus:** if a menu made there is set to display, turn it off or delete it, so only the API menu shows. (An API default normally wins over an OA Manager one, but two menus are confusing to manage.)
2. **LINE Developers › Messaging API channel:** nothing to change. The webhook is already on, and postbacks arrive on the same `/api/line/webhook`.
3. **LIFF app:** no change. The cells open `https://liff.line.me/<LIFF_ID>?...`, the same endpoint.
4. **On the phone:** open the 1:1 chat with the bot, close and reopen it, then tap **Menu** at the bottom. Rich menus can take a minute to appear, and reopening the chat refreshes them.

## The cells (`node scripts/richmenu.js urls` prints them with your LIFF ID)

Strip (282 px, 44 px on a phone): Tasks (alias `tasks`) · Financial (alias `money`) · Open Muek (`https://liff.line.me/<LIFF_ID>`). Below: a 3 × 2 grid of equal cells; the main action sits bottom-right.

| Menu | Cell | Hint | Action |
|---|---|---|---|
| Financial | Scan receipt | Receipt or slip | postback `menu=scan` |
| Financial | Summary | This cycle | postback `menu=summary` (the summary card) |
| Financial | Group bills | Who owes whom | `?tab=groups` |
| Financial | Bills due | Next 7 days | `?tab=budgets&open=subscriptions` |
| Financial | History | Recent entries | `?tab=transactions` |
| Financial | **Add expense** | Or type it in chat | `?action=add` |
| Tasks | Today | Due and planned | postback `menu=today` |
| Tasks | To-dos | Still open | `?tab=tasks&open=todos` |
| Tasks | Calendar | This week | `?tab=tasks&view=week` |
| Tasks | Note | Saved to Tasks | `?tab=tasks&action=note` |
| Tasks | Search | Tasks and notes | `?tab=tasks&open=search` |
| Tasks | **Add reminder** | Or type it in chat | `?tab=tasks&action=add` |

Cut on purpose: Speak (LINE's own mic sends voice notes, which the bot reads), Import slips (Account › Import), the duplicate Open app cells.

## Done means

- [ ] `deploy` run twice → `status` shows exactly 2 menus and 2 aliases.
- [ ] On a phone: tabs switch instantly, all 12 cells work, and Scan opens LINE's camera from the quick reply.
- [ ] Summary and Today reply instantly (reply token only).

## Changing the artwork

Images can't be swapped on an existing menu, which is why deploy always creates new ones. Replace the PNGs (2500×1686, under 1 MB; `tests/api/richmenu_config` checks both) and run `deploy` again. If cells move, change `COLS`/`ROWS` or the cell order in `config/richmenu.js` too.

## Themes (owner 2026-12-05): the menu follows the app's Appearance

- `THEMES` in `backend/config/richmenu.js` holds one palette entry per theme (the app's Fusion tokens: surface, beige tiles, text, muted, Ember text, the Open Muek block, the main tile, the active-tab underline). Today: `light` (as before) and `dark`.
- Every theme gets both menus and its own aliases: `money-light`, `tasks-light`, `money-dark`, `tasks-dark`. The Tasks/Financial strip cells switch to the **same theme's** aliases, so tabs never flip the theme. Images: `backend/assets/richmenu/<money|tasks>-<theme>.png`, drawn by `node scripts/richmenu-art.js`.
- `deploy` creates all four menus, aliases them, sets **light Financial** as the default for everyone, then deletes older `expense-tracker-*` menus and stale aliases (including the pre-theme `money` / `tasks`). Run it twice: `status` still shows 4 menus and 4 aliases.
- **Per user:** changing Appearance in the app calls `PUT /api/users/:u/theme { theme: 'light'|'dark' }` (fire-and-forget; "Match phone" sends the phone's current scheme). The backend looks up the theme's Financial menu through its alias (cached 1 h, `services/richMenuTheme.js`) and links it with `POST /v2/bot/user/{id}/richmenu/{menuId}`. `test_` users skip LINE (`{ linked: false, reason: 'test user' }`); a LINE 4xx (blocked bot, alias not deployed yet) is a `console.warn` and `200 { linked: false, reason }`; only a 5xx, timeout or network failure is a logged 502 (the app ignores both); 30 per 10 min. Users who never change Appearance keep the default (light). A link made earlier points at a deleted menu after a redeploy, and LINE then falls back to the default, so the next Appearance change relinks. The app also renews the link on every start when the resolved theme differs from the last one sent or the last send is over 24 h old (`localStorage.menuThemeSent` / `menuThemeSentAt`), and when the phone's scheme flips under "Match phone": after a redeploy users are relinked the next time they open the app (within a day).
- **Add a theme:** add a palette entry to `THEMES`, run `node scripts/richmenu-art.js`, then deploy. The API accepts it automatically; the app must send its name.
- Owner steps: restart the backend (new endpoint), `npm run release` for the app, then `node scripts/richmenu.js deploy`.

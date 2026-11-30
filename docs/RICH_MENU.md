# LINE rich menu: setup

Rich menu v2 (board LineAssetsV2, 2026-12-01): two tabs, **Tasks | Financial**, under the bot chat, with **Open Muek** on a dark block at the right of the tab strip. It's defined in `backend/config/richmenu.js`; the images `backend/assets/richmenu/money.png` (Financial) and `tasks.png` are drawn by `node scripts/richmenu-art.js` from the same config (rerun it after changing a title or hint). Alias ids stay `money` and `tasks`; Financial opens by default. It's deployed through the Messaging API by `backend/scripts/richmenu.js`, never at server start.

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

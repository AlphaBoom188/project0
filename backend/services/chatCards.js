// The 1:1 chat cards (board LineAssetsV2 + LineGroup "1:1 messages"), built
// from services/lineCards.js with copy from services/voice.js. Each builder
// returns one LINE message object (with quick replies where the board has
// them). Pure: no database, no network; tests/api/chat_cards.test.js.
const { C, text, muted, bar, row, bubble, withQuick, budgetLine, liffUrl, iconUrl } = require('./lineCards');
const { say, baht } = require('./voice');

const bkk = (d = new Date()) => new Date(new Date(d).getTime() + 7 * 3600000);
const hhmm = (d) => bkk(d).toISOString().slice(11, 16);
const DAYS = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], th: ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] };
const MONTHS = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] };
function dayLabel(d, lang) {
  const b = bkk(d);
  const l = lang === 'en' ? 'en' : 'th';
  return `${DAYS[l][b.getUTCDay()]} ${b.getUTCDate()} ${MONTHS[l][b.getUTCMonth()]}`;
}
// "1–5 Dec" / "28 Nov – 3 Dec" from two YYYY-MM-DD dates.
function shortRange(a, b, lang) {
  const l = lang === 'en' ? 'en' : 'th';
  const [ya, ma, da] = a.split('-').map(Number);
  const [, mb, db] = b.split('-').map(Number);
  return ma === mb ? `${da}–${db} ${MONTHS[l][mb - 1]}` : `${da} ${MONTHS[l][ma - 1]} – ${db} ${MONTHS[l][mb - 1]}`;
}
const isToday = (d) => bkk(d).toISOString().slice(0, 10) === bkk().toISOString().slice(0, 10);
// "08:42" today, else "Sat 28 Nov" (dates and times only in the context line).
const when = (d, lang) => (isToday(d) ? hhmm(d) : dayLabel(d, lang));

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const acct = (a) => (a ? `${a.account_name}${a.last4 ? ` ••${a.last4}` : ''}` : null);

// Budget line data from categoryBudgetStatus + this entry.
function budgetBody(status, lang) {
  if (!status) return [];
  const pct = status.budget > 0 ? (status.spent / status.budget) * 100 : 0;
  const over = status.spent > status.budget;
  const near = !over && pct >= 80;
  const line = near || over ? say('saved.near', lang, { pct: Math.round(pct), budget: baht(status.budget) }) : say('saved.budget', lang, { spent: baht(status.spent), budget: baht(status.budget) });
  const highlight = over ? say('saved.over', lang, { over: baht(status.spent - status.budget) }) : say('saved.left', lang, { left: baht(status.budget - status.spent) });
  return { body: budgetLine({ line, pct, near, over, highlight }), near, over };
}

// 1. Saved (also receipts and voice). t = the created transaction row (with
// categories / from_account when selected); status = categoryBudgetStatus.
function savedCard({ t, lang, status = null, heard = null, receipt = false, heroUrl = null }) {
  const title = cap(t.description) || t.categories?.name || (t.type === 'income' ? 'Income' : 'Expense');
  const amount = t.type === 'income' ? `+${baht(t.amount)}` : baht(t.amount);
  const sub = [t.categories?.name, acct(t.from_account || t.to_account)].filter(Boolean).join(' · ');
  const context = say(receipt ? 'saved.context.receipt' : 'saved.context', lang, { time: when(t.transaction_date || t.created_at || new Date(), lang) });
  const b = budgetBody(status, lang);
  const body = [];
  if (heard) body.push(muted(say('saved.heard', lang, { heard: heard.slice(0, 120) }), { margin: 'md' }));
  if (b.body) body.push(...b.body);
  const msg = bubble({ icon: 'check', done: true, context, title, amount, sub, body, heroUrl, alt: say('saved.alt', lang, { title, amount }) });
  const edit = liffUrl(`entry=${t.id}`);
  const quick = b.near || b.over
    ? [{ label: say('qr.undo', lang), data: `act=undo&id=${t.id}` }, { label: say('qr.open_budgets', lang), uri: liffUrl('tab=budgets') }]
    : [{ label: say('qr.undo', lang), data: `act=undo&id=${t.id}` }, t.type === 'expense' && { label: say('qr.change_category', lang), data: `act=chcat&id=${t.id}` }, edit && { label: say('qr.edit', lang), uri: edit }];
  return withQuick(msg, quick.filter((q) => q && (q.data || q.uri)));
}

// 2. Not sure: which category? (2 best guesses + Other…, nothing saved yet).
function whichCategoryCard({ token, lang, entry, guesses }) {
  const title = cap(entry.description) || 'Expense';
  const msg = bubble({
    icon: 'pie', context: say('notsaved.context', lang, { time: hhmm(new Date()) }), title: say('ask.category', lang),
    sub: `${title} · ${baht(entry.amount)}`, alt: `${say('ask.category', lang)} ${title} ${baht(entry.amount)}`,
  });
  const other = liffUrl(`action=add&amount=${encodeURIComponent(entry.amount)}&desc=${encodeURIComponent(entry.description || '')}`);
  return withQuick(msg, [
    ...guesses.slice(0, 2).map((g) => ({ label: g.name, data: `act=pick&token=${token}&c=${g.id}`, display: g.name })),
    other ? { label: say('qr.other', lang), uri: other } : { label: say('qr.other', lang), data: `act=pick&token=${token}&c=other` },
  ]);
}

// Ask before saving (over ฿20,000, a date far from today).
function confirmCard({ token, lang, entry, reason, categoryName }) {
  const title = cap(entry.description) || 'Expense';
  const msg = bubble({
    icon: 'alert', context: say('notsaved.context', lang, { time: hhmm(new Date()) }), title: say('ask.confirm', lang),
    sub: say(reason === 'date' ? 'ask.confirm.date' : 'ask.confirm.big', lang),
    body: [row(title, baht(entry.amount), { weight: 'bold' }), categoryName && row(lang === 'en' ? 'Category' : 'หมวด', categoryName, { labelFlex: 2, valueFlex: 4 }), entry.transactionDate && !isToday(entry.transactionDate) && row(lang === 'en' ? 'Date' : 'วันที่', dayLabel(entry.transactionDate, lang), { labelFlex: 2, valueFlex: 4 })].filter(Boolean),
    alt: `${say('ask.confirm', lang)} ${title} ${baht(entry.amount)}`,
  });
  return withQuick(msg, [{ label: say('qr.save', lang), data: `action=confirm&token=${token}` }, { label: say('qr.cancel', lang), data: `action=cancel&token=${token}` }]);
}

// 5. Couldn't read it (photo or voice): why, the way out, nothing saved.
function couldntReadCard({ lang, kind = 'photo' }) {
  const title = say(kind === 'voice' ? 'err.voice.title' : 'err.photo.title', lang);
  const msg = bubble({ icon: 'alert', context: say('notsaved.context', lang, { time: hhmm(new Date()) }), title, sub: say(kind === 'voice' ? 'err.voice' : 'err.photo', lang), alt: `${title}. ${say('qr.try_again', lang)}` });
  return withQuick(msg, [kind === 'photo' ? { label: say('qr.try_again', lang), camera: true } : null, { label: say('qr.type_instead', lang), data: 'act=typehint', display: say('qr.type_instead', lang) }].filter(Boolean));
}

// Forward to Muek: "Found in this message", one row per item (3 at most),
// Save · Remind me · Ignore. Nothing is saved until a tap.
function foundCard({ token, lang, items, image = false }) {
  // Each row carries a small type label above it (Payback, Expense, To-do).
  const typed = (kind, r) => ({ type: 'box', layout: 'vertical', margin: 'md', contents: [muted(say(`fwd.type.${kind}`, lang), { size: 'xxs', wrap: false }), { ...r, margin: 'none' }] });
  const rows = items.slice(0, 3).map((i) => {
    if (i.kind === 'payback') return typed('payback', row(say(i.direction === 'they_owe_me' ? 'fwd.they_owe' : 'fwd.i_owe', lang, { name: i.person }), baht(i.amount), { weight: 'bold', noBreakLabel: true }));
    if (i.kind === 'expense') return typed('expense', row(cap(i.title) || say('fwd.spent', lang), baht(i.amount), { weight: 'bold' }));
    return typed('todo', row(cap(i.title) || say('fwd.todo', lang), i.date ? dayLabel(`${i.date}T05:00:00Z`, lang) : say('fwd.todo', lang)));
  });
  const title = say('fwd.title', lang);
  const alt = `${title}: ${items.map((i) => (i.kind === 'payback' ? `${say(i.direction === 'they_owe_me' ? 'fwd.they_owe' : 'fwd.i_owe', lang, { name: i.person })} ${baht(i.amount)}` : `${cap(i.title) || ''} ${i.amount ? baht(i.amount) : ''}`.trim())).join(', ')}`;
  const msg = bubble({ icon: 'file', context: say(image ? 'fwd.context.image' : 'fwd.context', lang), title, sub: say('fwd.sub', lang), body: rows, alt });
  const remindable = items.some((i) => i.kind !== 'expense');
  return withQuick(msg, [
    { label: say('qr.save', lang), data: `act=fwdsave&token=${token}`, display: say('qr.save', lang) },
    remindable && { label: say('qr.remind', lang), data: `act=fwdremind&token=${token}`, display: say('qr.remind', lang) },
    { label: say('qr.ignore', lang), data: `act=fwdignore&token=${token}`, display: say('qr.ignore', lang) },
  ].filter(Boolean));
}

// Welcome (follow): octopus hero band, one line, Open Muek, a quick reply example.
function welcomeCard({ lang, name }) {
  const base = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const hero = base ? {
    type: 'box', layout: 'vertical', backgroundColor: '#C0B49C', paddingAll: '20px', alignItems: 'center',
    contents: [{ type: 'image', url: `${base}/liff/img/muek-icon-640.png`, size: '96px', aspectRatio: '1:1', aspectMode: 'fit' }],
  } : undefined;
  const title = name ? say('welcome.title', lang, { name }) : say('welcome.title.noname', lang);
  const open = liffUrl();
  const msg = bubble({
    icon: 'check', context: 'Muek', title, noBreakTitle: !!name, sub: say('welcome.line', lang), hero, alt: title,
    button: open ? { type: 'button', style: 'primary', color: C.text, height: 'sm', action: { type: 'uri', label: say('welcome.open', lang), uri: open } } : undefined,
  });
  // The tile isn't needed on the welcome: the octopus is the face.
  msg.contents.body.contents[0].contents.shift();
  return withQuick(msg, [{ label: say('welcome.example', lang), text: say('welcome.example', lang) }]);
}

// "summary" reply: ฿x spent, Income / Budgets / Left to spend, bills line.
function summaryCard({ lang, range, spent, income, budget, bills }) {
  const left = budget ? budget - spent : null;
  const body = [
    row(say('summary.income', lang), `+${baht(income)}`, { color: C.income }),
    row(say('summary.budgets', lang), budget ? baht(budget) : say('summary.none', lang)),
    left !== null && row(say('summary.left', lang), left < 0 ? `−${baht(-left)}` : baht(left), { color: left < 0 ? C.down : C.text, weight: left < 0 ? 'bold' : 'regular' }),
    budget ? bar((spent / budget) * 100, { over: spent > budget }) : null,
    bills ? muted(bills, { margin: 'md' }) : null,
  ].filter(Boolean);
  const msg = bubble({ icon: 'chart', context: say('summary.context', lang, { range }), title: say('summary.title', lang, { spent: baht(spent) }), body, alt: say('summary.title', lang, { spent: baht(spent) }) });
  const open = liffUrl('tab=transactions');
  return withQuick(msg, open ? [{ label: say('summary.open', lang), uri: open }] : []);
}

// Day summary 21:00: "You spent ฿540", up to 3 category rows, left this cycle.
function digestCard({ lang, name, spent, categories, leftThisCycle }) {
  const body = categories.slice(0, 3).map((c) => row(c.name, baht(c.amount)));
  if (leftThisCycle !== null && leftThisCycle !== undefined) body.push(muted(say('digest.left', lang, { left: baht(Math.max(0, leftThisCycle)) }), { margin: 'md' }));
  const msg = bubble({ icon: 'sun', context: say('digest.context', lang, { date: dayLabel(new Date(), lang) }), title: say('digest.title', lang, { spent: baht(spent) }), body, alt: say('digest.title', lang, { spent: baht(spent) }) });
  const open = liffUrl('tab=transactions');
  return withQuick(msg, open ? [{ label: say('digest.open', lang), uri: open }] : []);
}

// Nudge 20:00: one-tap entries (the user's 2 most frequent) + Nothing today.
function nudgeCard({ lang, frequent }) {
  const msg = bubble({ icon: 'wallet', context: dayLabel(new Date(), lang), title: say('nudge.title', lang), sub: say('nudge.line', lang), alt: say('nudge.title', lang) });
  return withQuick(msg, [
    ...frequent.slice(0, 2).map((f) => ({ label: `${cap(f.description)} ${baht(f.amount)}`.slice(0, 20), text: `${f.description} ${f.amount}` })),
    { label: say('nudge.nothing', lang), data: 'act=nothing', display: say('nudge.nothing', lang) },
  ]);
}

// Logged for you 00:05 (recurring rule): Ember check, Undo · Edit · Stop repeating.
function loggedCard({ lang, t, rule }) {
  const title = cap(t.description) || t.categories?.name || 'Expense';
  const amount = t.type === 'income' ? `+${baht(t.amount)}` : baht(t.amount);
  const sub = [t.categories?.name, acct(t.from_account || t.to_account), say('logged.monthly', lang)].filter(Boolean).join(' · ');
  const msg = bubble({ icon: 'repeat', done: true, context: say('logged.context', lang, { time: hhmm(new Date()) }), title, amount, sub, alt: `${title} ${amount}` });
  const edit = liffUrl(`tab=budgets&rule=${rule.id}`);
  return withQuick(msg, [
    { label: say('qr.undo', lang), data: `act=undo&id=${t.id}` },
    edit && { label: say('qr.edit', lang), uri: edit },
    { label: say('qr.stop_repeating', lang), data: `act=stoprule&id=${rule.id}` },
  ].filter(Boolean));
}

// Bill due / overdue 09:00 (pay windows): Mark paid · Remind tomorrow.
function billDueCard({ lang, rule, kind, windowLabel, daysOverdue }) {
  const context = kind === 'overdue' ? (daysOverdue === 1 ? say('billdue.overdue1', lang) : say('billdue.overdue', lang, { days: daysOverdue })) : say('billdue.today', lang);
  const title = cap(rule.description) || 'Bill';
  const body = kind !== 'overdue' && windowLabel ? [muted(say('billdue.window', lang, { window: windowLabel }), { margin: 'md', size: 'sm' })] : [];
  const msg = bubble({ icon: 'calendar', context, title, amount: baht(rule.amount), body, alt: `${context}: ${title} ${baht(rule.amount)}` });
  return withQuick(msg, [{ label: say('qr.mark_paid', lang), data: `act=paid&id=${rule.id}` }, { label: say('qr.remind_tomorrow', lang), data: 'act=later', display: say('qr.remind_tomorrow', lang) }]);
}

// Event budget push (entries outside the chat): name · 80% used, bar.
function eventBudgetCard({ lang, name, spent, budget, level }) {
  const pct = budget > 0 ? Math.round((spent / budget) * 100) : 100;
  const over = level === 'over' || spent >= budget;
  const title = over ? say('event.used', lang, { name }) : say('event.title', lang, { name, pct });
  const highlight = over ? say('saved.over', lang, { over: baht(Math.max(0, spent - budget)) }) : say('saved.left', lang, { left: baht(budget - spent) });
  const msg = bubble({ icon: 'target', context: dayLabel(new Date(), lang), title, body: budgetLine({ line: say('saved.budget', lang, { spent: baht(spent), budget: baht(budget) }), pct, near: !over, over, highlight }), alt: title });
  const open = liffUrl('tab=budgets');
  return withQuick(msg, open ? [{ label: say('qr.open_budgets', lang), uri: open }] : []);
}

// Category budget push (entries outside the chat).
function budgetPushCard({ lang, category, spent, budget }) {
  const pct = budget > 0 ? Math.round((spent / budget) * 100) : 100;
  const over = spent > budget;
  const title = say('budget.title', lang, { category, pct });
  const highlight = over ? say('saved.over', lang, { over: baht(spent - budget) }) : say('saved.left', lang, { left: baht(budget - spent) });
  const msg = bubble({ icon: 'target', context: dayLabel(new Date(), lang), title, body: budgetLine({ line: say('saved.budget', lang, { spent: baht(spent), budget: baht(budget) }), pct, near: !over, over, highlight }), alt: title });
  const open = liffUrl('tab=budgets');
  return withQuick(msg, open ? [{ label: say('qr.open_budgets', lang), uri: open }] : []);
}

// Savings goal reminder: progress bar; Added it (manual goals) · Skip this month.
function goalCard({ lang, goal, monthly, saved, target }) {
  const title = say('goal.title', lang, { amount: baht(monthly), name: goal.name });
  const pct = target > 0 ? (saved / target) * 100 : 0;
  const msg = bubble({ icon: 'target', context: dayLabel(new Date(), lang), title, body: [muted(say('goal.progress', lang, { saved: baht(saved), target: baht(target) }), { margin: 'md', size: 'sm' }), bar(pct)], alt: title });
  return withQuick(msg, [goal.account_id ? null : { label: say('qr.added_it', lang), data: `act=goaladd&id=${goal.id}&a=${monthly}` }, { label: say('qr.skip_month', lang), data: 'act=goalskip', display: say('qr.skip_month', lang) }].filter(Boolean));
}

// Morning briefing 07:30: up to 3 of today's items (time · title, or "All
// day"), then "+n more"; bills due, still open and to-dos get a count row
// only while space remains (4 rows). The header count is exactly the items
// the card refers to: listed or counted in "+n more", plus the count rows shown.
const BRIEF_ROWS = 4;
function briefingCard({ lang, parts }) {
  const { timed = [], allDay = [], overdue = [], todos = [], bills = [] } = parts;
  const today = [...allDay.map((t) => ({ label: say('brief.allday', lang), title: t })), ...[...timed].sort((a, b) => new Date(a.at) - new Date(b.at)).map((t) => ({ label: hhmm(t.at), title: t.title }))];
  const rows = today.slice(0, 3).map((t) => text(`${t.label} · ${t.title}`, { wrap: false, margin: 'md' }));
  if (today.length > 3) rows.push(muted(say('brief.card.more', lang, { n: today.length - 3 }), { margin: 'md', size: 'sm' }));
  let count = today.length;
  for (const [key, list] of [['brief.card.bills', bills], ['brief.open', overdue], ['brief.card.todos', todos]]) {
    if (list.length && rows.length < BRIEF_ROWS) {
      rows.push(row(say(key, lang), String(list.length), { nowrap: true }));
      count += list.length;
    }
  }
  const title = say('brief.card.title', lang, { n: count });
  const hello = say('brief.card.hello', lang, { date: dayLabel(new Date(), lang) });
  const msg = bubble({ icon: 'sun', context: hello, title, body: rows, alt: `${say('brief.hello', lang, { date: '' }).replace(/[.\s]+$/, '')}: ${title}` });
  const open = liffUrl('tab=tasks');
  return withQuick(msg, [open && { label: say('qr.open_today', lang), uri: open }, open && { label: say('qr.add_reminder', lang), uri: liffUrl('tab=tasks&action=add') }].filter(Boolean));
}

// Monthly report: what was saved, the three categories that matter (over
// budget first, then the biggest) with bars (over in red), one button.
function reportCard({ lang, report }) {
  const cats = [...(report.categories || [])].sort((a, b) => ((b.pct || 0) > 100) - ((a.pct || 0) > 100) || b.spent - a.spent).slice(0, 3);
  const body = [];
  for (const c of cats) {
    const over = c.budget && c.spent > c.budget;
    const value = over ? say('report.card.over', lang, { over: baht(c.spent - c.budget) }) : c.budget ? say('report.card.of', lang, { spent: baht(c.spent), budget: baht(c.budget) }) : baht(c.spent);
    body.push(row(c.name, value, { nowrap: true, labelFlex: 3, valueFlex: 3, labelWrap: true, color: over ? C.down : C.text, weight: over ? 'bold' : 'regular', valueSize: c.budget && !over ? 'xs' : undefined }));
    if (c.budget) body.push(bar(c.pct || 0, { over: c.pct > 100 }));
  }
  const saved = report.net;
  const title = saved >= 0 ? (lang === 'en' ? `${baht(saved)} saved` : `เก็บได้ ${baht(saved)}`) : (lang === 'en' ? `${baht(-saved)} more out than in` : `ใช้เกินรายรับ ${baht(-saved)}`);
  const msg = bubble({ icon: 'chart', context: report.label, title, sub: report.savingsRate !== null && report.savingsRate !== undefined ? (lang === 'en' ? `Savings rate ${report.savingsRate}%` : `อัตราการออม ${report.savingsRate}%`) : null, body, alt: `${report.label}: ${title}` });
  const open = liffUrl('report=last');
  if (open) msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [{ type: 'button', style: 'primary', color: C.text, height: 'sm', action: { type: 'uri', label: lang === 'en' ? 'Open report' : 'เปิดรายงาน', uri: open } }] };
  return msg;
}

module.exports = { foundCard, briefingCard, reportCard, shortRange, savedCard, whichCategoryCard, confirmCard, couldntReadCard, welcomeCard, summaryCard, digestCard, nudgeCard, loggedCard, billDueCard, eventBudgetCard, budgetPushCard, goalCard, dayLabel, hhmm, when, iconUrl };

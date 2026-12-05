// LINE messages for group bills, v2 (board LineGroup; MUEK_REDESIGN_HANDOFF.md
// 2.12b). Same recipe as the 1:1 cards (services/lineCards.js): white bubble,
// 40px icon tile, small context line on top, semibold title, rows on beige
// hairlines, Ember progress, one dark button at most. Groups get NO quick
// replies (everyone would see them): actions are buttons or LIFF links. Tags
// (textV2 mentions) only for the people who owe, only on a new bill and the
// digest. Never slips, bank details or anything outside this group. Card
// height stays the same for 4 people or 40: at most 3 people who still owe
// are listed, then "and n more". Pure builders (no network).
// Language follows the bill's text (Thai script -> Thai), else English.
const { C, text, muted, bar, row, bubble } = require('./lineCards');
const { say, langOf, baht } = require('./voice');

const MAX_OWING = 3;
const ORDINAL = ['1st', '2nd', '3rd'];
const ordinal = (n) => ORDINAL[n - 1] || `${n}th`;

function liffUrl(params) {
  const id = process.env.LIFF_ID || '';
  return `https://liff.line.me/${id}?${new URLSearchParams(params).toString()}`;
}
const billUrl = (billId) => liffUrl({ groupbill: billId });
const groupUrl = (groupId) => liffUrl({ group: groupId });
const help = () => liffUrl({ tab: 'groups', open: 'help' });

const L = (lang, en, th) => (lang === 'en' ? en : th);
const darkButton = (label, uri) => ({ type: 'button', style: 'primary', color: C.text, height: 'sm', action: { type: 'uri', label: label.slice(0, 40), uri } });
const linkButton = (label, uri) => ({ type: 'button', style: 'link', color: C.emberText, height: 'sm', action: { type: 'uri', label: label.slice(0, 40), uri } });
const footer = (buttons) => ({ type: 'box', layout: 'vertical', spacing: 'xs', contents: buttons });

// "Paid" tag on income green, "Slip sent" in Ember text, "Not paid" muted.
function statusRow(name, amount, status, lang) {
  const tag = status === 'paid' ? { t: L(lang, 'Paid', 'จ่ายแล้ว'), color: C.income, bg: C.incomeBg } : status === 'slip' ? { t: L(lang, 'Slip sent', 'ส่งสลิปแล้ว'), color: C.emberText } : { t: L(lang, 'Not paid', 'ยังไม่จ่าย'), color: C.muted };
  return {
    type: 'box', layout: 'horizontal', margin: 'md', spacing: 'sm', alignItems: 'center',
    contents: [
      text(name, { flex: 5, wrap: false, noBreak: true }),
      text(baht(amount), { flex: 3, align: 'end' }),
      text(tag.t, { flex: 3, align: 'end', size: 'xs', color: tag.color, weight: 'bold' }),
    ],
  };
}

// Avatar stack (2.12 item 7): everyone who paid as ONE overlapping row of
// 28px circles, at most 5 pictures then a "+n" circle, one label beside it.
// Fixed height and at most 6 circles, so the card is the same for 4 or 40.
// Pictures only from LINE's HTTPS CDN; otherwise initials on beige.
const MAX_AVATARS = 5;
const AVATAR = 28;
const AVATAR_STEP = 20; // 8px overlap
const isLinePicture = (u) => typeof u === 'string' && u.length <= 1000 && /^https:\/\/(profile|sprofile|obs)\.line-scdn\.net\/[^\s"'<>\\]*$/.test(u);
const THAI_LEAD_VOWEL = /[\u0E40-\u0E44]/;
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = (w) => Array.from(w).find((ch) => !THAI_LEAD_VOWEL.test(ch)) || Array.from(w)[0];
  const latin = /^[A-Za-z]/.test(words[0]);
  return (latin && words[1] && /^[A-Za-z]/.test(words[1]) ? first(words[0]) + first(words[1]) : first(words[0])).toUpperCase();
}
function circle(i, contents) {
  return {
    type: 'box', layout: 'vertical', position: 'absolute', offsetTop: '0px', offsetStart: `${i * AVATAR_STEP}px`,
    width: `${AVATAR}px`, height: `${AVATAR}px`, cornerRadius: `${AVATAR / 2}px`, borderWidth: '2px', borderColor: C.surface,
    backgroundColor: C.beige, justifyContent: 'center', alignItems: 'center', contents,
  };
}
function avatarStack(people, label) {
  const shown = people.slice(0, MAX_AVATARS);
  const more = people.length - shown.length;
  const circles = shown.map((p, i) => circle(i, [isLinePicture(p.pictureUrl)
    ? { type: 'image', url: p.pictureUrl, size: 'full', aspectMode: 'cover', aspectRatio: '1:1' }
    : text(initials(p.name), { size: 'xxs', weight: 'bold', align: 'center', wrap: false, color: C.text, noBreak: true })]));
  if (more > 0) circles.push(circle(shown.length, [text(`+${more}`, { size: 'xxs', weight: 'bold', align: 'center', wrap: false, color: C.text })]));
  const width = AVATAR + (circles.length - 1) * AVATAR_STEP;
  return {
    type: 'box', layout: 'horizontal', margin: 'md', spacing: 'md', alignItems: 'center', height: `${AVATAR}px`,
    contents: [
      ...(circles.length ? [{ type: 'box', layout: 'vertical', width: `${width}px`, height: `${AVATAR}px`, flex: 0, contents: circles }] : []),
      muted(label, { size: 'sm', wrap: false, flex: 1 }),
    ],
  };
}

// "Pay by 5 Dec" for a bill created in the app with a due date (YYYY-MM-DD).
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function dueLine(ymd, lang) {
  const [, m, d] = String(ymd).split('-').map(Number);
  return L(lang, `Pay by ${d} ${MON_EN[m - 1]}`, `จ่ายภายใน ${d} ${MON_TH[m - 1]}`);
}

// The bill card (new bill, "bills" link, card link): total in the title,
// each row = that person's own share, progress, up to 3 who still owe.
// bill: { id, description, amount, created_at, split_type? }, ownerName,
// members: [{ name, share, isOwner, paid, slip, pictureUrl? }]
function billCard({ bill, ownerName, members, lang = langOf(bill.description) }) {
  const title = bill.description || L(lang, 'Shared bill', 'บิลรวม');
  const total = Number(bill.amount);
  const others = members.filter((m) => !m.isOwner);
  const paid = others.filter((m) => m.paid);
  const owing = others.filter((m) => !m.paid);
  const toGo = owing.reduce((s, m) => s + Number(m.share), 0);
  const shares = new Set(members.map((m) => Number(m.share)));
  const people = members.length;
  const split = shares.size === 1 ? L(lang, `${people} people · split equally · ${baht([...shares][0])} each`, `${people} คน · หารเท่ากัน · คนละ ${baht([...shares][0])}`) : L(lang, `${people} people · split by amount`, `${people} คน · หารตามยอด`);
  const progress = paid.length === 0 ? L(lang, 'Nobody has paid yet', 'ยังไม่มีใครจ่าย') : say('group.progress', lang, { paid: paid.length, total: others.length, name: ownerName });
  const body = [
    muted(split, { size: 'sm', margin: 'md' }),
    ...(bill.due_date ? [muted(dueLine(bill.due_date, lang), { size: 'sm', margin: 'sm' })] : []),
    { type: 'box', layout: 'horizontal', margin: 'lg', contents: [text(progress, { size: 'sm', weight: 'bold', flex: 4, noBreak: true }), text(L(lang, `${baht(toGo)} to go`, `เหลือ ${baht(toGo)}`), { size: 'sm', align: 'end', color: C.muted, flex: 2, wrap: false })] },
    bar(others.length ? (paid.length / others.length) * 100 : 100),
    ...owing.slice(0, MAX_OWING).map((m) => statusRow(m.name, m.share, m.slip ? 'slip' : 'unpaid', lang)),
  ];
  if (owing.length > MAX_OWING) body.push(muted(L(lang, `and ${owing.length - MAX_OWING} more still owe`, `และอีก ${owing.length - MAX_OWING} คนที่ยังไม่จ่าย`), { margin: 'md' }));
  if (paid.length) body.push(avatarStack(paid, L(lang, `${paid.length} paid`, `จ่ายแล้ว ${paid.length} คน`)));
  const msg = bubble({
    icon: 'users', context: L(lang, `${ownerName} paid`, `${ownerName} จ่ายไปก่อน`), title: `${title} · ${baht(total)}`, body, noBreakContext: true,
    button: undefined, alt: L(lang, `${title} ${baht(total)} · ${ownerName} paid`, `${title} ${baht(total)} · ${ownerName} จ่ายไปก่อน`),
  });
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', spacing: 'xs', contents: [darkButton(L(lang, 'Pay my share · PromptPay', 'จ่ายส่วนของฉัน · PromptPay'), billUrl(bill.id)), linkButton(L(lang, 'See the bill', 'ดูบิล'), billUrl(bill.id))] };
  return msg;
}

// "Ploy paid ฿150 for Dinner · 3 of 4 paid" (plain text, not a card).
// Thai: "Bo จ่ายค่าข้าว ฿200 แล้ว · ครบ 1 จาก 2 คน" (ค่า added before a Thai name).
function paidText({ payerName, amount, billTitle, paidCount, totalCount, lang = langOf(billTitle) }) {
  const thaiTitle = /^[\u0E00-\u0E7F]/.test(billTitle || '');
  const title = lang === 'th' ? (!billTitle ? 'บิล' : thaiTitle ? (billTitle.startsWith('ค่า') ? billTitle : `ค่า${billTitle}`) : ` ${billTitle}`) : (billTitle || 'the bill');
  return { type: 'text', text: say('group.paid', lang, { name: payerName, amount: baht(amount), title, paid: paidCount, total: totalCount }) };
}

// Fully paid: Ember check, "12 of 12 paid", "฿3,600 back to Mint", full bar,
// then the payers' avatar stack with "Paid in 2 days".
// payers: [{ name, share, position, pictureUrl? }] in paying order
function fullyPaidCard({ bill, payers, ownerName = '', days = null, lang = langOf(bill.description) }) {
  const title = bill.description || L(lang, 'Shared bill', 'บิลรวม');
  const n = payers.length;
  // What comes back to the host: the others' shares (the host's own share stays with them).
  const back = n ? payers.reduce((sum, p) => sum + Number(p.share || 0), 0) : Number(bill.amount);
  const body = [
    { type: 'box', layout: 'horizontal', margin: 'lg', contents: [text(L(lang, `${n} of ${n} paid`, `จ่ายครบ ${n} จาก ${n}`), { size: 'sm', weight: 'bold' }), text(L(lang, `${baht(back)} back to ${ownerName}`, `${baht(back)} กลับถึง ${ownerName}`), { size: 'sm', align: 'end', color: C.muted, noBreak: true })] },
    bar(100),
  ];
  const label = days !== null ? L(lang, `Paid in ${days} day${days === 1 ? '' : 's'}`, `จ่ายครบใน ${days} วัน`) : L(lang, `${n} paid`, `จ่ายแล้ว ${n} คน`);
  if (n) body.push(avatarStack(payers, label));
  else if (days !== null) body.push(muted(label, { margin: 'md' }));
  const msg = bubble({ icon: 'check', done: true, context: L(lang, 'Fully paid', 'จ่ายครบแล้ว'), title, body, alt: L(lang, `${title}: fully paid`, `${title}: จ่ายครบแล้ว`) });
  msg.contents.footer = footer([linkButton(L(lang, 'See the bill', 'ดูบิล'), billUrl(bill.id))]);
  msg.contents.footer.paddingAll = '12px';
  msg.contents.footer.paddingTop = '0px';
  return msg;
}

// Cancelled: x tile, "by Mint" in the context line. People who already paid
// get their share back from the host, one line each ("Ann pays Bo back ฿200"),
// 3 at most. refunds: [{ name, share }] (who paid), hostName: who collected.
function cancelledCard({ bill, byName, refunds = [], hostName = byName, paidCount = refunds.length, lang = langOf(bill.description) }) {
  const title = bill.description || L(lang, 'Shared bill', 'บิลรวม');
  const lines = refunds.slice(0, MAX_OWING).map((r) => text(say('group.cancel.pays', lang, { host: hostName, name: r.name, amount: baht(r.share) }), { margin: 'md', noBreak: true }));
  if (refunds.length > MAX_OWING) lines.push(muted(say('group.more', lang, { n: refunds.length - MAX_OWING }), { margin: 'md' }));
  const sub = !refunds.length && paidCount > 0
    ? L(lang, `Anyone who already paid can get it back from ${hostName}.`, `ใครที่จ่ายไปแล้ว รับเงินคืนจาก ${hostName} ได้เลย`)
    : !refunds.length ? L(lang, 'Nobody owes for it now.', 'ไม่มีใครต้องจ่ายแล้ว') : null;
  return bubble({ icon: 'x', noBreakContext: true, noBreakSub: true, context: L(lang, `Cancelled by ${byName}`, `ยกเลิกโดย ${byName}`), title: `${title} · ${baht(bill.amount)}`, sub, body: lines, alt: L(lang, `Collection cancelled: ${title}`, `ยกเลิกบิล: ${title}`) });
}

// Still open (19:00 push and "bills"): every open bill as one line, a link,
// then one tag message for only those who still owe.
// bills: [{ title, ownerName, owe, toGo }] (or legacy rows: [{ name, owed }])
function reminderCard({ groupId, openBills, rows = [], bills = null, lang = 'en' }) {
  const lines = bills
    ? bills.slice(0, 5).map((b) => {
      const line = { type: 'box', layout: 'horizontal', margin: 'md', contents: [text(`${b.title} · ${b.ownerName}`, { flex: 5, wrap: false, noBreak: true }), text(L(lang, `${b.owe} owe · ${baht(b.toGo)}`, `ค้าง ${b.owe} คน · ${baht(b.toGo)}`), { flex: 4, align: 'end', color: C.muted, size: 'xs' })] };
      // "Due today" / "Overdue 2 days" under the bill it belongs to.
      return b.due ? { type: 'box', layout: 'vertical', margin: 'md', contents: [{ ...line, margin: 'none' }, text(b.due, { size: 'xs', color: b.dueDays < 0 ? C.down : b.dueDays === 0 ? C.emberText : C.muted, weight: b.dueDays <= 0 ? 'bold' : 'regular' })] } : line;
    })
    : rows.slice(0, 5).map((r) => row(r.name, baht(r.owed), { noBreakLabel: true }));
  const more = (bills || rows).length - lines.length;
  if (more > 0) lines.push(muted(L(lang, `and ${more} more`, `และอีก ${more}`), { margin: 'md' }));
  const title = L(lang, `Still open: ${openBills} bill${openBills === 1 ? '' : 's'}`, `บิลที่ยังเปิดอยู่ ${openBills} รายการ`);
  const urgent = bills ? bills.find((b) => b.due && b.dueDays <= 0) : null;
  const alt = urgent ? `${urgent.due}: ${urgent.title}. ${title}` : L(lang, `Don't forget to pay: ${openBills} open bill${openBills === 1 ? '' : 's'}`, title);
  const msg = bubble({ icon: 'bell', context: L(lang, 'Group bills', 'บิลในกลุ่ม'), title, body: lines, alt });
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [linkButton(L(lang, 'Pay or see who owes', 'จ่าย หรือดูว่าใครค้าง'), groupUrl(groupId))] };
  return msg;
}

// Fastest payers ("rank"): 1st/2nd/3rd places this month (3/2/1 points),
// ribbon medals by rank, medal counts "1 ×5 · 2 ×2 · 3 ×1"; top 3 only,
// never the slowest; footer "Places from 9 bills · top host: Mint".
// rows: [{ name, first, second, third }] (already ranked), topHostName, bills
function leaderboardCard({ groupId, period, rows, topHostName, billCount = null, lang = 'en' }) {
  const medal = (i) => ({ type: 'box', layout: 'vertical', width: '28px', height: '28px', cornerRadius: '14px', flex: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: [C.ember, C.emberText, C.beige][i], contents: [text(String(i + 1), { size: 'xs', weight: 'bold', align: 'center', color: i === 2 ? C.emberText : '#FFFFFF' })] });
  // 1st / 2nd / 3rd counts as three small chips on one line, never wrapping.
  const chip = (place, count) => ({ type: 'box', layout: 'horizontal', flex: 0, paddingTop: '2px', paddingBottom: '2px', paddingStart: '6px', paddingEnd: '6px', cornerRadius: '8px', backgroundColor: place === 1 ? C.ember : C.beige, contents: [text(`${place}×${count}`, { size: 'xxs', weight: 'bold', wrap: false, flex: 0, color: place === 1 ? '#FFFFFF' : place === 2 ? C.emberText : C.muted })] });
  const chips = (r) => ({ type: 'box', layout: 'horizontal', flex: 0, spacing: 'xs', contents: [chip(1, r.first), chip(2, r.second), chip(3, r.third)] });
  const scored = rows.map((r) => ({ ...r, points: 3 * r.first + 2 * r.second + r.third })).sort((a, b) => b.points - a.points).slice(0, 3);
  const body = scored.length
    ? scored.map((r, i) => ({ type: 'box', layout: 'horizontal', margin: 'md', spacing: 'md', alignItems: 'center', contents: [medal(i), text(r.name, { flex: 1, weight: 'bold', wrap: false, noBreak: true }), chips(r)] }))
    : [muted(L(lang, 'No payments yet this month.', 'เดือนนี้ยังไม่มีใครจ่าย'), { margin: 'md', size: 'sm' })];
  const foot = [billCount !== null ? L(lang, `Places from ${billCount} bill${billCount === 1 ? '' : 's'}`, `จาก ${billCount} บิล`) : null, topHostName ? L(lang, `top host: ${topHostName}`, `จ่ายแทนบ่อยสุด: ${topHostName}`) : null].filter(Boolean).join(' · ');
  if (foot) body.push(muted(foot, { margin: 'lg', noBreak: true }));
  const msg = bubble({ icon: 'medal', context: period, title: L(lang, 'Fastest payers', 'จ่ายไวที่สุด'), body, alt: L(lang, `Fastest payers, ${period}`, `จ่ายไวที่สุด ${period}`) });
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [linkButton(L(lang, 'See the bills', 'ดูบิล'), groupUrl(groupId))] };
  return msg;
}

// Welcome card on join and "help": the octopus hero band, "Muek is here",
// one line, "How it works". The welcome card is the group's menu.
function welcomeCard({ groupId, lang = 'th' }) {
  const base = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const hero = base ? { type: 'box', layout: 'vertical', backgroundColor: '#C0B49C', paddingAll: '20px', alignItems: 'center', contents: [{ type: 'image', url: `${base}/liff/img/muek-icon-640.png`, size: '96px', aspectRatio: '1:1', aspectMode: 'fit' }] } : undefined;
  const msg = bubble({ icon: 'users', context: 'Muek', title: say('group.joined.title', lang), sub: say('group.joined.line', lang), hero, alt: `${say('group.joined.title', lang)}. ${say('group.joined.line', lang)}` });
  msg.contents.body.contents[0].contents.shift(); // the octopus is the face: no tile
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [linkButton(say('group.joined.how', lang), groupId ? groupUrl(groupId) : help())] };
  return msg;
}

// Host, 1:1: someone sent a slip -> "Check the slip".
function slipSentCard({ bill, payerName, amount, lang = langOf(bill.description) }) {
  const title = L(lang, `${payerName} sent a slip · ${baht(amount)}`, `${payerName} ส่งสลิป · ${baht(amount)}`);
  const msg = bubble({ icon: 'slip', context: bill.description || L(lang, 'Shared bill', 'บิลรวม'), title, noBreakTitle: true, alt: title });
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [darkButton(L(lang, 'Check the slip', 'ตรวจสลิป'), billUrl(bill.id))] };
  return msg;
}

// Payer, 1:1: slip not confirmed (no names), one line, "Send the slip again".
function slipRejectedCard({ bill, lang = langOf(bill.description) }) {
  const title = L(lang, 'Slip not confirmed', 'สลิปยังไม่ผ่าน');
  const msg = bubble({ icon: 'alert', context: bill.description || L(lang, 'Shared bill', 'บิลรวม'), title, sub: say('slip.rejected.line', lang), alt: title });
  msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [darkButton(L(lang, 'Send the slip again', 'ส่งสลิปอีกครั้ง'), billUrl(bill.id))] };
  return msg;
}

// Tag message (textV2 mentions): up to 3 people, then "and n more".
// ids: [line_user_id]. -> message or null when nobody to mention.
function mentionMessage(ids, suffix, { max = MAX_OWING, lang = 'en' } = {}) {
  const all = [...new Set(ids)];
  const list = all.slice(0, max);
  if (!list.length) return null;
  const substitution = {};
  list.forEach((id, i) => { substitution[`m${i}`] = { type: 'mention', mentionee: { type: 'user', userId: id } }; });
  const more = all.length > list.length ? ` ${say('group.more', lang, { n: all.length - list.length })}` : '';
  return { type: 'textV2', text: `${list.map((_, i) => `{m${i}}`).join(' ')}${more} ${suffix}`, substitution };
}

module.exports = {
  billCard, paidText, fullyPaidCard, cancelledCard, reminderCard, leaderboardCard, welcomeCard, slipSentCard, slipRejectedCard, mentionMessage,
  billUrl, groupUrl, ordinal, avatarStack, initials, isLinePicture, MAX_AVATARS, COLORS: C,
};

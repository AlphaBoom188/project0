// Builds and sends the group-bill messages (services/groupBillFlex.js).
// The webhook handler replies (free); LIFF actions and the daily reminder
// push (count against the Official Account's monthly message quota, per
// recipient), so pushes are kept to the moments that matter.
const supabase = require('../config/supabase');
const { pushMessages } = require('./lineMessagingClient');
const ledger = require('./groupLedger');
const flex = require('./groupBillFlex');
const { dueStatus, reminderDigest, leaderboard, paidPositions, unpaidShares } = require('./groupBillMath');
const { bangkokParts, bangkokMidnight, getBangkokYmd } = require('./bangkokDay');
const { say, langOf } = require('./voice');
const { memberPictures } = require('./memberPictures');

const nameOf = (names, id) => names.get(id) || `Member ${String(id).slice(-4)}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

async function pushToGroup(groupId, messages) {
  const { data: group } = await supabase.from('line_groups').select('is_active').eq('group_id', groupId).maybeSingle();
  if (!group || !group.is_active) return false; // bot was removed: nowhere to post
  try {
    await pushMessages(groupId, messages.filter(Boolean));
    return true;
  } catch (error) {
    console.warn(`[group] push to group failed: ${error.message}`);
    return false;
  }
}

// Pictures for the avatar stack: only the first few payers the card shows
// (a new bill usually has none, so no lookups). ~2 s at most, else initials.
function stackPictures(bill, ids) {
  return memberPictures(bill.group_id, ids.slice(0, flex.MAX_AVATARS)).catch(() => new Map());
}

// Bill card + a mention line asking those who owe to pay.
// pictures: Map(line_user_id -> LINE picture URL), optional.
function billMembers(bill, names, pictures = new Map()) {
  return bill.shares.map((s) => ({
    name: nameOf(names, s.line_user_id),
    share: s.share,
    isOwner: s.line_user_id === bill.payer_line_user_id,
    paid: !!s.paid_at,
    slip: !s.paid_at && s.slip_status === 'pending',
    pictureUrl: pictures.get(s.line_user_id) || null,
  })).sort((a, b) => Number(b.isOwner) - Number(a.isOwner));
}

async function billMessages(bill, names) {
  const lang = langOf(bill.description);
  const owing = unpaidShares(bill).map((s) => s.line_user_id);
  const title = bill.description || (lang === 'en' ? 'the bill' : 'บิลนี้');
  const payerIds = bill.shares.filter((s) => s.paid_at && s.line_user_id !== bill.payer_line_user_id).map((s) => s.line_user_id);
  const pictures = payerIds.length ? await stackPictures(bill, payerIds) : new Map();
  return [
    flex.billCard({ bill, ownerName: nameOf(names, bill.payer_line_user_id), members: billMembers(bill, names, pictures), lang }),
    flex.mentionMessage(owing, say('group.newbill.tag', lang, { tags: '', title }), { lang }),
  ].filter(Boolean);
}

// "Don't forget to pay" across the group's open bills. -> messages | null when nothing is owed
// Bills due tomorrow, today or overdue (migration 031) come first and say so.
async function digestMessages(groupId, { now = new Date() } = {}) {
  const bills = await ledger.listBills(groupId, { status: 'open' });
  const { openBills, rows } = reminderDigest(bills);
  if (!rows.length) return null;
  const open = bills.filter((b) => b.status === 'open' && unpaidShares(b).length);
  const [names, dues] = await Promise.all([ledger.memberNames(groupId), ledger.dueDatesFor(open.map((b) => b.id))]);
  const lang = open.some((b) => langOf(b.description) === 'th') ? 'th' : 'en';
  const today = getBangkokYmd(now);
  const list = open.map((b) => {
    const due = dueStatus(dues.get(b.id), today);
    return { title: b.description || (lang === 'en' ? 'Shared bill' : 'บิลรวม'), ownerName: nameOf(names, b.payer_line_user_id), owe: unpaidShares(b).length, toGo: unpaidShares(b).reduce((s, x) => s + Number(x.share), 0), due: due ? due[lang] : null, dueDays: due ? due.days : 99 };
  }).sort((a, b) => a.dueDays - b.dueDays); // stable: newest first within the same urgency
  return [
    flex.reminderCard({ groupId, openBills, bills: list, lang }),
    flex.mentionMessage(rows.map((r) => r.line_user_id), say('group.digest.tag', lang, { tags: '' }), { max: 20, lang }),
  ].filter(Boolean);
}

// Fastest payers this Bangkok month.
async function leaderboardMessage(groupId, now = new Date()) {
  const { year, month } = bangkokParts(now);
  const from = bangkokMidnight(year, month, 1).toISOString();
  const to = bangkokMidnight(year, month + 1, 1).toISOString();
  const bills = await ledger.listBills(groupId, { limit: 500 });
  const { rows, topHost } = leaderboard(bills, from, to);
  const names = await ledger.memberNames(groupId);
  const billCount = bills.filter((b) => b.status !== 'cancelled' && b.created_at >= from && b.created_at < to).length;
  return flex.leaderboardCard({
    groupId,
    period: `${MONTHS[month]} ${year}`,
    rows: rows.map((r) => ({ ...r, name: nameOf(names, r.line_user_id) })),
    topHostName: topHost ? nameOf(names, topHost.line_user_id) : null,
    billCount,
  });
}

// After the owner confirms a payment: "X paid" line, plus the fully-paid card
// when it was the last one.
async function notifyPaid(bill, memberId, method) {
  const names = await ledger.memberNames(bill.group_id);
  const share = bill.shares.find((s) => s.line_user_id === memberId);
  const positions = paidPositions(bill);
  const others = bill.shares.filter((s) => s.line_user_id !== bill.payer_line_user_id);
  const messages = [];
  if (bill.status === 'paid') {
    // The fully-paid card says it all: no separate "X paid" line, no tags.
    const order = [...positions.entries()].sort((a, b) => a[1] - b[1]);
    const pictures = await stackPictures(bill, order.map(([id]) => id));
    const payers = order.map(([id, position]) => ({
      name: nameOf(names, id), share: bill.shares.find((s) => s.line_user_id === id).share, position, pictureUrl: pictures.get(id) || null,
    }));
    const days = Math.max(0, Math.round((Date.now() - new Date(bill.created_at).getTime()) / 86400000));
    messages.push(flex.fullyPaidCard({ bill, payers, ownerName: nameOf(names, bill.payer_line_user_id), days }));
  } else {
    messages.push(flex.paidText({ payerName: nameOf(names, memberId), amount: share.share, billTitle: bill.description, paidCount: others.filter((s) => s.paid_at).length, totalCount: others.length }));
  }
  return pushToGroup(bill.group_id, messages);
}

// A slip arrived: tell the owner 1:1 (works if they've added the bot as a
// friend); otherwise ask in the group.
async function notifySlip(bill, payerId) {
  const names = await ledger.memberNames(bill.group_id);
  const share = bill.shares.find((s) => s.line_user_id === payerId);
  const title = bill.description || 'Shared bill';
  try {
    await pushMessages(bill.payer_line_user_id, [flex.slipSentCard({ bill, payerName: nameOf(names, payerId), amount: share.share })]);
    return 'owner';
  } catch (error) {
    console.warn(`[group] slip notice to owner failed (${error.message}); posting in the group`);
  }
  const mention = flex.mentionMessage([bill.payer_line_user_id], `${nameOf(names, payerId)} sent a payment slip for "${title}". Please check it in the app.`);
  return (await pushToGroup(bill.group_id, [mention])) ? 'group' : 'none';
}

async function notifyRejected(bill, memberId) {
  try {
    await pushMessages(memberId, [flex.slipRejectedCard({ bill })]);
  } catch (error) {
    console.warn(`[group] slip-rejected notice failed (${error.message})`);
  }
}

// Who gets their share back from the host when a bill is cancelled: the
// people who already paid ([{ name, share }], in paying order).
function refundsOf(bill, names) {
  return bill.shares.filter((s) => s.line_user_id !== bill.payer_line_user_id && s.paid_at)
    .sort((a, b) => new Date(a.paid_at) - new Date(b.paid_at))
    .map((s) => ({ name: nameOf(names, s.line_user_id), share: s.share }));
}

function cancelledMessage(bill, names, byId) {
  return flex.cancelledCard({ bill, byName: nameOf(names, byId), hostName: nameOf(names, bill.payer_line_user_id), refunds: refundsOf(bill, names) });
}

async function notifyCancelled(bill, byId) {
  const names = await ledger.memberNames(bill.group_id);
  return pushToGroup(bill.group_id, [cancelledMessage(bill, names, byId)]);
}

module.exports = { billMembers, billMessages, digestMessages, leaderboardMessage, notifyPaid, notifySlip, notifyRejected, notifyCancelled, cancelledMessage, refundsOf, pushToGroup, nameOf };
